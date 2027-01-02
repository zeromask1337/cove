"""Position LG's fixed-size TV and RCU using Spaceman's usable display frames."""
from contextlib import ExitStack
from time import monotonic, sleep

TV = 'webOS TV 22 Simulator'
REMOTE = 'RCU'
GAP = 20


def overlap(a, b):
    width = min(a['x'] + a['width'], b['x'] + b['width']) - max(a['x'], b['x'])
    height = min(a['y'] + a['height'], b['y'] + b['height']) - max(a['y'], b['y'])
    return max(0, width) * max(0, height)


def arrange(tv, remote, displays):
    screen = max(displays, key=lambda frame: overlap(tv, frame))
    if (not overlap(tv, remote) and
            all(overlap(w, screen) == w['width'] * w['height'] for w in (tv, remote))):
        return tv, remote

    # Prefer the right, then the left. Shift the TV only when neither side
    # fits. On portrait displays use the same algorithm along the y axis.
    for axis, size, cross, extent in [('x', 'width', 'y', 'height'),
                                      ('y', 'height', 'x', 'width')]:
        spare = screen[size] - tv[size] - remote[size]
        if spare < 0 or max(tv[extent], remote[extent]) > screen[extent]:
            continue
        gap = min(GAP, spare)
        lo, hi = screen[axis], screen[axis] + screen[size]
        start = max(lo, min(tv[axis], hi - tv[size]))
        if start + tv[size] + gap + remote[size] <= hi:
            panel = start + tv[size] + gap
        elif start - gap - remote[size] >= lo:
            panel = start - gap - remote[size]
        else:
            panel = hi - remote[size]
            start = panel - gap - tv[size]
        top, bottom = screen[cross], screen[cross] + screen[extent]
        offset = max(top, min(tv[cross], bottom - tv[extent]))
        center = offset + (tv[extent] - remote[extent]) // 2
        return ({**tv, axis: start, cross: offset},
                {**remote, axis: panel, cross: max(top, min(center, bottom - remote[extent]))})
    raise RuntimeError('The display cannot fit the LG TV and remote at their current sizes')


def tracked(state, pid, workspace, window_id):
    for entry in state['floating']:
        window = entry['window']
        if window['app']['pid'] == pid and window['window_id'] == window_id:
            if entry['workspace'] != workspace:
                raise RuntimeError(f'Window {window_id} is on workspace {entry["workspace"]}, expected {workspace}')
            return entry
    raise RuntimeError(f'Spaceman is not managing window {window_id} as a float')


def pair(windows, pid):
    result = []
    for title in (TV, REMOTE):
        matches = [w for w in windows if w['pid'] == pid and w['title'] == title]
        if len(matches) != 1:
            raise RuntimeError(f'Expected one {title} window for PID {pid}')
        result.append(matches[0])
    return result


def wait_parked(debug, keys, parked):
    deadline = monotonic() + 8
    while True:
        state = debug()
        if all(bool(tracked(state, *key).get('parked_original_frame')) ==
               (parked and key[1] not in state['active_workspaces']) for key in keys):
            return
        if monotonic() >= deadline:
            raise RuntimeError(f'Spaceman did not finish {"parking" if parked else "restoring"} {keys}')
        sleep(.1)


def place(sessions, debug, cua, pin):
    """Repair all selected sessions together, once the startup route is gone."""
    state = debug()
    screens = [display['frame'] for display in state['displays']]
    changes = {}
    parked = {}
    for pid, workspace in sessions:
        windows = pair(cua('list_windows', pid=pid)['windows'], pid)
        frames = {}
        for window in windows:
            key = (pid, workspace, window['window_id'])
            saved = tracked(state, *key).get('parked_original_frame')
            frames[key] = saved or window['bounds']
        targets = arrange(*frames.values(), screens)
        for key, target, window in zip(frames, targets, windows):
            if frames[key] != target:
                changes[key] = target
                if tracked(state, *key).get('parked_original_frame'):
                    parked[key] = window['title']

    if not changes:
        return
    # Moving a parked window directly only changes its off-screen position.
    # A title-scoped pin restores it without activating its workspace. Removing
    # the pin lets Spaceman capture the new frame as the restore position.
    with ExitStack() as stack:
        for title in sorted(set(parked.values())):
            stack.enter_context(pin(title))
        if parked:
            wait_parked(debug, parked, False)
        for (pid, workspace, window_id), frame in changes.items():
            if tracked(debug(), pid, workspace, window_id).get('parked_original_frame'):
                raise RuntimeError('Workspace changed during placement. Run the launcher again.')
            cua('set_window_frame', pid=pid, window_id=window_id, **frame)
    if parked:
        wait_parked(debug, parked, True)
    state = debug()
    for (pid, workspace, window_id), target in changes.items():
        entry = tracked(state, pid, workspace, window_id)
        frame = entry.get('parked_original_frame')
        if not frame:
            windows = cua('list_windows', pid=pid)['windows']
            frame = next(w['bounds'] for w in windows if w['window_id'] == window_id)
        if frame != target:
            raise RuntimeError(f'Window {window_id} landed at {frame}, expected {target}')
        print('Placed', pid, window_id, 'on workspace', workspace, frame, flush=True)
