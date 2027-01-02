#!/usr/bin/python3
"""Launch a Cove webOS simulator build on the last Spaceman workspace without switching focus."""
import argparse
from contextlib import contextmanager
import fcntl
import hashlib
import json
import os
from pathlib import Path
import plistlib
import re
from shutil import copy2, which
import signal
import subprocess as sp
import time

from layout import arrange, place, REMOTE, TV

BASE = Path(__file__).resolve().parent
TEMPLATE = BASE.parent / 'Simulator' / 'Cove'
BUNDLE = 'com.electron.webostv22simulator'


def spaceman(*args):
    return sp.check_output(['spaceman', *args], text=True, timeout=6)


def rules():
    return json.loads(spaceman('rules', 'list', '--json'))['rules']


def debug():
    return json.loads(spaceman('ctl', 'debug'))


def target_workspace(override=None):
    if override is not None:
        return override
    state = debug()
    ws_list = json.loads(spaceman('workspaces', 'list', '--json'))['workspaces']
    monitor = 'secondary' if len(state.get('displays', [])) > 1 else 'main'
    candidates = [w['workspace'] for w in ws_list
                  if isinstance(w.get('workspace'), int) and w.get('monitor') == monitor]
    if not candidates:
        candidates = [w['workspace'] for w in ws_list if isinstance(w.get('workspace'), int)]
    return max(candidates) if candidates else 5


def windows(pid):
    state = debug()
    return [w['workspace'] for w in state['tiles'] + state['floating']
            if w['window']['app']['pid'] == pid]


def running(folder):
    # Never signal a PID from a previous run. macOS can reuse it.
    needle = f"/Contents/MacOS/webOS_TV_22_Simulator {folder / 'Cove'} {{}}"
    for row in sp.check_output(['/bin/ps', '-axww', '-o', 'pid=,command='], text=True).splitlines():
        if needle in row:
            pid = row.split()[0]
            command = sp.run(['/bin/ps', '-p', pid, '-o', 'comm='], capture_output=True, text=True)
            if command.stdout.strip().endswith('/Contents/MacOS/webOS_TV_22_Simulator'):
                return int(pid)
    return None


@contextmanager
def preserve_focus(pidfile, log):
    guard = sp.Popen([BASE / 'focus', pidfile], stdout=sp.PIPE, stderr=log)
    try:
        if guard.stdout.readline() != b'ready\n':
            raise RuntimeError('Could not start the focus helper')
        yield guard
    finally:
        if guard.poll() is None:
            guard.terminate()
            guard.wait(timeout=3)
        guard.stdout.close()


def stop_session(root, folder, pid):
    # LG can close its windows yet keep running. Ask its own server to
    # shut it down, after verifying the live parent and checkout.
    parent = int(sp.check_output(['/bin/ps', '-p', str(pid), '-o', 'ppid='], text=True))
    command = sp.check_output(['/bin/ps', '-ww', '-p', str(parent), '-o', 'command='], text=True)
    if parent <= 1 or not command.strip().endswith(f"node {BASE / 'serve.cjs'} {root}"):
        raise RuntimeError(f'Cannot verify the Cove server for PID {pid}')
    pidfile = folder / 'sim.pid'
    pidfile.write_text(str(pid))
    with (folder / 'simulator.log').open('a') as log, preserve_focus(pidfile, log):
        os.kill(parent, signal.SIGTERM)
        deadline = time.monotonic() + 8
        while running(folder):
            if time.monotonic() >= deadline:
                raise RuntimeError(f'Simulator {pid} did not stop. Refusing to start a second copy.')
            time.sleep(0.1)


@contextmanager
def temporary_rule(*arguments):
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
        raise RuntimeError('Install cua-driver before launching Cove in Spaceman')
    session = f'cove-layout-{os.getpid()}-{time.time_ns()}'

    def call(tool, **params):
        args = json.dumps(dict(session=session, **params))
        return json.loads(sp.check_output([executable, tool, args], text=True, timeout=5))

    try:
        yield call
    finally:
        call('end_session')


def recover_remote(pid, workspace, cua):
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


def resolve_root(arg):
    candidates = []
    if arg:
        candidates.append(Path(arg).expanduser().resolve())
    else:
        if os.environ.get('COVE_ROOT'):
            candidates.append(Path(os.environ['COVE_ROOT']).expanduser().resolve())
        candidates.append(Path.cwd().resolve())
    for root in candidates:
        if (root / 'scripts/tv.cjs').is_file():
            return root
    raise SystemExit(f'Not a Cove checkout (missing scripts/tv.cjs): {candidates[0]}')


def prepare_session(root):
    digest = hashlib.sha1(str(root).encode()).hexdigest()[:10]
    slug = re.sub(r'[^a-zA-Z0-9._-]+', '-', root.name).strip('-') or 'cove'
    folder = BASE / 'sessions' / f'{slug}-{digest}'
    cove_dir = folder / 'Cove'
    (folder / 'home').mkdir(parents=True, exist_ok=True)
    cove_dir.mkdir(parents=True, exist_ok=True)
    if not (cove_dir / 'icon.png').exists() and (TEMPLATE / 'icon.png').exists():
        copy2(TEMPLATE / 'icon.png', cove_dir / 'icon.png')
    appinfo = {
        'id': f'com.cove.sim.{digest}',
        'type': 'web',
        'version': '1.0.0',
        'main': 'index.html',
        'title': f'Cove ({root.name})',
        'icon': 'icon.png',
        'resolution': '1920x1080',
        'disableBackHistoryAPI': True,
    }
    (cove_dir / 'appinfo.json').write_text(json.dumps(appinfo))
    return folder


def start(root, folder, workspace, cua):
    print(time.ctime(), root, '-> workspace', workspace, flush=True)
    pidfile = folder / 'sim.pid'
    pidfile.unlink(missing_ok=True)
    with (folder / 'simulator.log').open('w') as log, preserve_focus(pidfile, log) as guard:
        node = sp.Popen(['node', BASE / 'serve.cjs', str(root)], cwd=folder, stdin=sp.DEVNULL,
                        stdout=log, stderr=log, start_new_session=True)
        (folder / 'server.pid').write_text(str(node.pid))
        try:
            for _ in range(150):
                if node.poll() is not None:
                    raise RuntimeError(f'Simulator failed to start, see {log.name}')
                if pidfile.exists() and pidfile.read_text().strip().isdigit():
                    break
                time.sleep(.05)
            pid = int(pidfile.read_text().strip())
            deadline = time.monotonic() + 30
            missing_since = None
            placed = []
            while time.monotonic() < deadline:
                if node.poll() is not None or guard.poll() is not None:
                    raise RuntimeError(f'Simulator stopped during launch, see {log.name}')
                placed = windows(pid)
                if placed == [workspace]:
                    missing_since = missing_since or time.monotonic()
                    if time.monotonic() - missing_since > 1.8:
                        recover_remote(pid, workspace, cua)
                        missing_since = time.monotonic()
                if len(placed) >= 2 and set(placed) == {workspace}:
                    time.sleep(.65)
                    if windows(pid) == placed:
                        print(pid, 'TV and remote routed to workspace', workspace, flush=True)
                        return pid
                time.sleep(.15)
            raise RuntimeError(f'Placement failed, observed {placed}')
        except BaseException:
            if node.poll() is None:
                node.terminate()
            raise


def launch(root, workspace=None, restart=False):
    if any(r.get('bundle_id') == BUNDLE for r in rules()):
        raise RuntimeError('Check existing simulator rules in Spaceman before launching')
    folder = prepare_session(root)
    with driver() as cua:
        pid = running(folder)
        if restart and pid:
            stop_session(root, folder, pid)
            pid = None
        if pid:
            # A user may have moved the session or disconnected a display.
            current = set(windows(pid))
            if len(current) != 1 or (workspace is not None and workspace not in current):
                raise RuntimeError(f'Existing session on {sorted(current)}. Use --restart to reroute it.')
            workspace = current.pop()
            print(root, 'already running', pid, 'on workspace', workspace, flush=True)
        else:
            workspace = target_workspace(workspace)
            with temporary_rule('--workspace', str(workspace), '--windows', 'all'):
                time.sleep(.8)
                pid = start(root, folder, workspace, cua)
        place([(pid, workspace)], debug, cua, pin)


def abort(*args):
    raise SystemExit(1)


def locked():
    registry = plistlib.loads(sp.check_output(['/usr/sbin/ioreg', '-n', 'Root', '-d1', '-a']))
    return any(user.get('CGSSessionScreenIsLocked') for user in registry.get('IOConsoleUsers', []))


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description='Launch Cove webOS simulator on the last Spaceman space.')
    parser.add_argument('path', nargs='?', help='Path to Cove checkout (defaults to COVE_ROOT or PWD)')
    parser.add_argument('--workspace', type=int, choices=range(1, 11),
                        help='Override target Spaceman workspace number')
    parser.add_argument('--restart', action='store_true', help='Restart simulator if already running for this checkout')
    return parser.parse_args(argv)


if __name__ == '__main__':
    os.umask(0o077)
    os.environ['PATH'] = f"{Path.home()}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    for key in ('ELECTRON_RUN_AS_NODE', 'NODE_OPTIONS'):
        os.environ.pop(key, None)
    args = parse_args()
    root = resolve_root(args.path)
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
            raise SystemExit('Spaceman is paused. Resume it to launch Cove on the last workspace.')
        launch(root, args.workspace, restart=args.restart)
