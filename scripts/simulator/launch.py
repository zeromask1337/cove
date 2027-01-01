#!/usr/bin/python3
"""Launch either or both Cove webOS builds without switching Spaceman workspaces."""
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import plistlib
from shutil import which
import signal
import subprocess as sp
import sys
import time

from layout import arrange, place, REMOTE, TV

BASE = Path(__file__).resolve().parent
BUNDLE = 'com.electron.webostv22simulator'


def spaceman(*args):
    return sp.check_output(['spaceman', *args], text=True, timeout=6)


def rules():
    return json.loads(spaceman('rules', 'list', '--json'))['rules']


def debug():
    return json.loads(spaceman('ctl', 'debug'))


def windows(pid):
    state = debug()
    return [w['workspace'] for w in state['tiles'] + state['floating']
            if w['window']['app']['pid'] == pid]


def running(folder):
    # Check the application path as well as the PID, which macOS can reuse.
    for row in sp.check_output(['/bin/ps', '-axww', '-o', 'pid=,command='], text=True).splitlines():
        if '/Contents/MacOS/webOS_TV_22_Simulator ' + str(folder / 'Cove') + ' {}' in row:
            return int(row.split()[0])
    return None


@contextmanager
def temporary_rule(*arguments):
    # Hold launch.lock across both insertion and removal. Re-read the index
    # because the user can edit unrelated rules while LG is starting.
    added = json.loads(spaceman('rules', 'add', '--app', BUNDLE, *arguments, '--json'))['rule']
    try:
        yield
    finally:
        def identity(rule):
            return {k: v for k, v in rule.items() if k != 'index'}
        matches = [r for r in rules() if identity(r) == identity(added)]
        if len(matches) != 1:
            raise RuntimeError(f'Check Spaceman for an ambiguous temporary rule: {added}')
        spaceman('rules', 'remove', str(matches[0]['index']))


def pin(title):
    return temporary_rule('--title', title, '--pin')


@contextmanager
def driver():
    executable = which('cua-driver')
    if not executable:
        raise RuntimeError('Install cua-driver before launching the Cove workspaces')
    session = f'cove-layout-{os.getpid()}-{time.time_ns()}'

    def call(tool, **params):
        args = json.dumps(dict(session=session, **params))
        return json.loads(sp.check_output([executable, tool, args], text=True, timeout=5))

    try:
        yield call
    finally:
        call('end_session')


def recover_remote(pid, workspace, cua):
    # A late RCU can appear beyond the edge of a parked TV. Bring it into
    # Spaceman's observation area while the startup route is still in effect.
    panels = cua('list_windows', pid=pid)['windows']
    remote = next((w for w in panels if w['pid'] == pid and w['title'] == REMOTE), None)
    if not remote:
        return
    state = debug()
    tracked = [w for w in state['floating'] if w['window']['app']['pid'] == pid]
    if len(tracked) != 1 or tracked[0]['workspace'] != workspace:
        return
    tv = tracked[0].get('parked_original_frame')
    if not tv or not any(w['title'] == TV and w['window_id'] == tracked[0]['window']['window_id']
                         for w in panels):
        return
    _, frame = arrange(tv, remote['bounds'], [d['frame'] for d in state['displays']])
    if frame != remote['bounds']:
        cua('set_window_frame', pid=pid, window_id=remote['window_id'], **frame)


def source(folder, target):
    root = Path(target['root'])
    if (root / 'app/bridge.js').is_file() and (root / 'scripts/tv.cjs').is_file():
        branch = sp.run(['/usr/bin/git', '-C', root, 'branch', '--show-current'],
                        capture_output=True, text=True).stdout.strip()
        if branch == target['branch']:
            return root
    return folder / 'snapshot'


def start(name, target, cua):
    folder, workspace = BASE / name, target['workspace']
    root = source(folder, target)
    print(time.ctime(), name, root, 'workspace', workspace, flush=True)
    pidfile = folder / 'sim.pid'
    pidfile.unlink(missing_ok=True)
    with (folder / 'simulator.log').open('w') as log:
        guard = sp.Popen([BASE / 'focus', pidfile], stdout=sp.PIPE, stderr=log)
        if guard.stdout.readline() != b'ready\n':
            raise RuntimeError('Could not start the focus helper')
        node = sp.Popen(['node', BASE / 'serve.cjs', root], cwd=folder, stdin=sp.DEVNULL,
                        stdout=log, stderr=log, start_new_session=True)
        (folder / 'server.pid').write_text(str(node.pid))
        try:
            for _ in range(150):
                if node.poll() is not None:
                    raise RuntimeError(f'{name} failed to start, see {log.name}')
                if pidfile.exists() and pidfile.read_text().isdigit():
                    break
                time.sleep(.05)
            pid = int(pidfile.read_text())
            deadline = time.monotonic() + 30
            missing_since = None
            while time.monotonic() < deadline:
                if node.poll() is not None or guard.poll() is not None:
                    raise RuntimeError(f'{name} stopped during launch, see {log.name}')
                placed = windows(pid)
                if placed == [workspace]:
                    missing_since = missing_since or time.monotonic()
                    if time.monotonic() - missing_since > 1.8:
                        recover_remote(pid, workspace, cua)
                        missing_since = time.monotonic()
                if len(placed) >= 2 and set(placed) == {workspace}:
                    time.sleep(.65)
                    if windows(pid) == placed:
                        print(name, pid, 'TV and remote routed', placed, flush=True)
                        return pid
                time.sleep(.15)
            raise RuntimeError(f'{name} placement failed, observed {placed}')
        except BaseException:
            if node.poll() is None:
                node.terminate()
            raise
        finally:
            if guard and guard.poll() is None:
                guard.terminate()
                guard.wait(timeout=3)


def route(name, target, cua):
    pid = running(BASE / name)
    if pid:
        print(name, 'already running', pid, windows(pid), flush=True)
        return pid
    with temporary_rule('--workspace', str(target['workspace']), '--windows', 'all'):
        time.sleep(.8)
        return start(name, target, cua)


def launch(targets):
    if any(r.get('bundle_id') == BUNDLE for r in rules()):
        raise RuntimeError('Check existing simulator rules in Spaceman before launching')
    with driver() as cua:
        sessions = [(route(name, target, cua), target['workspace'])
                    for name, target in targets.items()]
        place(sessions, debug, cua, pin)


def abort(*args):
    raise SystemExit(1)


def locked():
    # Accessibility cannot restore parked windows while the screen is locked.
    registry = plistlib.loads(sp.check_output(['/usr/sbin/ioreg', '-n', 'Root', '-d1', '-a']))
    return any(user.get('CGSSessionScreenIsLocked') for user in registry.get('IOConsoleUsers', []))


if __name__ == '__main__':
    os.umask(0o077)
    os.environ['PATH'] = f"{Path.home()}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    for key in ('ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS'):
        os.environ.pop(key, None)
    targets = json.loads((BASE / 'targets.json').read_text())
    choice = sys.argv[1] if len(sys.argv) > 1 else 'both'
    if choice not in (*targets, 'both'):
        raise SystemExit('Choose previews, player or both')
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, abort)
    with (BASE / 'launch.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if locked():
            raise SystemExit('Unlock the Mac before placing Cove simulator windows.')
        try:
            status = json.loads(spaceman('ctl', 'status'))
        except sp.CalledProcessError:
            sp.run(['/usr/bin/open', '-g', '/Applications/Spaceman.app'], check=True)
            time.sleep(2)
            status = json.loads(spaceman('ctl', 'status'))
        if status['mode'] != 'automatic':
            raise SystemExit('Spaceman is paused. Resume it to launch Cove on separate workspaces.')
        launch(targets if choice == 'both' else {choice: targets[choice]})
