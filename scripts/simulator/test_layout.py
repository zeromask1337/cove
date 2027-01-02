"""Run with python3 -B -m unittest discover -s scripts/simulator."""
from contextlib import nullcontext
import json
import os
from pathlib import Path
import signal
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import launch
import layout


def rect(x, y, width, height):
    return dict(x=x, y=y, width=width, height=height)


DISPLAY = rect(0, 30, 1920, 1005)
TV = rect(50, 50, 1280, 748)
RCU = rect(959, 203, 127, 680)
EXPECTED = rect(1350, 84, 127, 680)


class Geometry(unittest.TestCase):
    def test_overlap_and_reuse(self):
        self.assertEqual(layout.arrange(TV, RCU, [DISPLAY]), (TV, EXPECTED))
        manual = rect(1600, 50, 127, 680)
        self.assertEqual(layout.arrange(TV, manual, [DISPLAY]), (TV, manual))

    def test_left_on_secondary_display(self):
        tv = rect(-1290, -30, 1280, 748)
        display = rect(-1440, -30, 1440, 900)
        self.assertEqual(layout.arrange(tv, RCU, [DISPLAY, display]),
                         (tv, rect(-1437, 4, 127, 680)))

    def test_narrow_and_portrait_displays(self):
        for display in (rect(0, 30, 1440, 800), rect(0, 0, 1407, 748),
                        rect(0, 0, 1280, 1600), rect(200, 300, 1800, 800)):
            with self.subTest(display=display):
                tv, remote = layout.arrange(TV, RCU, [display])
                self.assertEqual(layout.overlap(tv, remote), 0)
                for w in (tv, remote):
                    self.assertEqual(layout.overlap(w, display), w['width'] * w['height'])
                self.assertEqual(layout.arrange(tv, remote, [display]), (tv, remote))

    def test_no_room(self):
        with self.assertRaisesRegex(RuntimeError, 'cannot fit'):
            layout.arrange(TV, RCU, [rect(0, 0, 1366, 768)])


class Checkout(unittest.TestCase):
    def test_explicit_path_environment_and_cwd(self):
        with TemporaryDirectory() as temp:
            roots = [Path(temp).resolve() / name / 'Cove' for name in ('one', 'two', 'three')]
            for root in roots:
                (root / 'scripts').mkdir(parents=True)
                (root / 'scripts/tv.cjs').touch()
            with patch.dict(os.environ, COVE_ROOT=str(roots[1])), patch.object(Path, 'cwd', return_value=roots[2]):
                self.assertEqual(launch.resolve_root(roots[0]), roots[0])
                self.assertEqual(launch.resolve_root(None), roots[1])
                del os.environ['COVE_ROOT']
                self.assertEqual(launch.resolve_root(None), roots[2])
                with self.assertRaisesRegex(SystemExit, 'Not a Cove checkout'):
                    launch.resolve_root(temp)
            with patch.object(launch, 'BASE', Path(temp)), patch.object(launch, 'TEMPLATE', Path(temp)):
                first = launch.prepare_session(roots[0])
                self.assertEqual(first, launch.prepare_session(roots[0]))
                second = launch.prepare_session(roots[1])
                self.assertNotEqual(first, second)
                self.assertTrue((first / 'home').is_dir())
                ids = [json.loads((f / 'Cove/appinfo.json').read_text())['id'] for f in (first, second)]
                self.assertNotEqual(*ids)

    def test_last_workspace_by_monitor_and_override(self):
        ws = [dict(workspace=n, monitor=m) for n, m in
              [(5, 'main'), (10, 'secondary'), (2, 'main'), (6, 'secondary'), ('A', 'main')]]
        with patch.object(launch, 'spaceman', return_value=json.dumps(dict(workspaces=ws))), \
                patch.object(launch, 'debug') as debug:
            debug.return_value = dict(displays=[{}])
            self.assertEqual(launch.target_workspace(), 5)
            debug.return_value = dict(displays=[{}, {}])
            self.assertEqual(launch.target_workspace(), 10)
            args = launch.parse_args(['--workspace', '4', 'path with spaces', '--restart'])
            self.assertEqual(args.path, 'path with spaces')
            self.assertTrue(args.restart)
            self.assertEqual(launch.target_workspace(args.workspace), 4)


class Sessions(unittest.TestCase):
    def setUp(self):
        self.root = Path('/checkout')
        self.rules = []
        self.moves = []
        self.frames = {1: TV, 2: RCU, 3: TV, 4: RCU}
        self.active = 1

    def spaceman(self, *args):
        if args == ('ctl', 'debug'):
            records = []
            for wid, frame in self.frames.items():
                workspace = 3 if wid < 3 else 4
                pinned = any(r.get('title') == layout.REMOTE for r in self.rules) and wid % 2 == 0
                saved = None if pinned or workspace == self.active else frame
                window = dict(app=dict(pid=workspace * 10), window_id=wid)
                records.append(dict(window=window, workspace=workspace, parked_original_frame=saved))
            return json.dumps(dict(floating=records, tiles=[], active_workspaces=[self.active],
                                   displays=[dict(frame=DISPLAY)]))
        if args == ('rules', 'list', '--json'):
            return json.dumps(dict(rules=self.rules))
        if args[:4] == ('rules', 'add', '--app', launch.BUNDLE):
            rule = dict(index=len(self.rules) + 1, bundle_id=launch.BUNDLE)
            if args[4] == '--title':
                self.assertEqual(args[5:], (layout.REMOTE, '--pin', '--json'))
                rule.update(action='pin', title=args[5])
            else:
                self.assertEqual(args[4:], ('--workspace', '4', '--windows', 'all', '--json'))
                rule.update(action='route', workspace=4)
            self.rules.append(rule)
            return json.dumps(dict(rule=rule))
        if args[:2] == ('rules', 'remove'):
            self.rules.pop(int(args[2]) - 1)
            return ''
        self.fail(f'Unexpected command {args}')

    def cua(self, tool, pid, **args):
        if tool == 'list_windows':
            first = {30: 1, 40: 3}[pid]
            visible = self.active == pid // 10
            return dict(windows=[
                dict(pid=pid, title=title, window_id=wid,
                     bounds=self.frames[wid] if visible else dict(self.frames[wid], x=1919, y=1007))
                for wid, title in [(first + 1, layout.REMOTE), (first, layout.TV)]
            ])
        self.assertEqual(tool, 'set_window_frame')
        wid = args.pop('window_id')
        self.assertEqual(self.rules[0]['action'] if self.rules else None,
                         None if self.active == pid // 10 else 'pin')
        self.moves.append((pid, wid))
        self.frames[wid] = args

    def test_launch_and_reuse_share_one_repair(self):
        with patch.object(launch, 'spaceman', self.spaceman), \
                patch.object(launch, 'driver', return_value=nullcontext(self.cua)), \
                patch.object(launch, 'prepare_session', return_value=Path('session')), \
                patch.object(launch, 'running', side_effect=[None, 40, 30]), \
                patch.object(launch, 'start', return_value=40) as start, \
                patch.object(launch.time, 'sleep'):
            launch.launch(self.root, 4)
            launch.launch(self.root)
            launch.launch(Path('/another'))
        start.assert_called_once_with(self.root, Path('session'), 4, self.cua)
        self.assertEqual(self.moves, [(40, 4), (30, 2)])
        self.assertEqual(self.frames, {1: TV, 2: EXPECTED, 3: TV, 4: EXPECTED})
        self.assertEqual(self.rules, [])

    def test_restart_only_stops_matching_simulator(self):
        with TemporaryDirectory() as temp, \
                patch.object(launch, 'spaceman', self.spaceman), \
                patch.object(launch, 'driver', return_value=nullcontext(self.cua)), \
                patch.object(launch, 'prepare_session', return_value=Path(temp)), \
                patch.object(launch, 'running', side_effect=[30, 30, None]), \
                patch.object(launch, 'preserve_focus', return_value=nullcontext()) as guard, \
                patch.object(launch.sp, 'check_output', side_effect=[
                    '29', f'node {launch.BASE}/serve.cjs {self.root}']), \
                patch.object(launch.os, 'kill') as kill, \
                patch.object(launch, 'start', return_value=40), \
                patch.object(launch.time, 'sleep'):
            with self.assertRaisesRegex(RuntimeError, '--restart'):
                launch.launch(self.root, 4)
            kill.assert_not_called()
            launch.launch(self.root, 4, restart=True)
        guard.assert_called_once()
        kill.assert_called_once_with(29, signal.SIGTERM)
        self.assertEqual(self.moves, [(40, 4)])
        self.assertEqual(self.rules, [])

    def test_restart_refuses_unrelated_server(self):
        with patch.object(launch.sp, 'check_output', side_effect=[
                '29', f'node {launch.BASE}/serve.cjs /other']), patch.object(launch.os, 'kill') as kill:
            with self.assertRaisesRegex(RuntimeError, 'Cannot verify'):
                launch.stop_session(self.root, Path('session'), 30)
        kill.assert_not_called()

    def test_visible_workspace_needs_no_pin(self):
        self.active = 3
        with patch.object(launch, 'spaceman', self.spaceman):
            layout.place([(30, 3)], launch.debug, self.cua, self.fail)
        self.assertEqual(self.moves, [(30, 2)])
        self.assertEqual(self.frames[4], RCU)

    def test_cleanup_after_driver_failure(self):
        def broken(tool, **args):
            if tool == 'set_window_frame':
                raise RuntimeError('move failed')
            return self.cua(tool, **args)
        with patch.object(launch, 'spaceman', self.spaceman):
            with self.assertRaisesRegex(RuntimeError, 'move failed'):
                layout.place([(30, 3)], launch.debug, broken, launch.pin)
        self.assertEqual(self.rules, [])

    def test_rejects_stale_restore_frame_after_move(self):
        def ignored(tool, **args):
            if tool == 'list_windows':
                return self.cua(tool, **args)
        with patch.object(launch, 'spaceman', self.spaceman):
            with self.assertRaisesRegex(RuntimeError, 'landed at'):
                layout.place([(30, 3)], launch.debug, ignored, launch.pin)
        self.assertEqual(self.rules, [])

    def test_late_remote_uses_parked_tv(self):
        with patch.object(launch, 'spaceman', self.spaceman):
            state = launch.debug()
        state['floating'] = state['floating'][:1]
        self.active = 3
        self.frames[2] = rect(2190, 1300, 127, 680)
        with patch.object(launch, 'debug', return_value=state):
            launch.recover_remote(30, 3, self.cua)
        self.assertEqual(self.moves, [(30, 2)])
        self.assertEqual(self.frames[2], EXPECTED)

    def test_wrong_workspace_and_existing_rules_are_left_alone(self):
        with patch.object(launch, 'spaceman', self.spaceman):
            with self.assertRaisesRegex(RuntimeError, 'expected 4'):
                layout.place([(30, 4)], launch.debug, self.cua, self.fail)
            self.rules.append(dict(bundle_id=launch.BUNDLE, action='float'))
            with self.assertRaisesRegex(RuntimeError, 'existing simulator rules'):
                launch.launch(self.root)
        self.assertEqual(len(self.rules), 1)
        self.assertFalse(self.moves)
