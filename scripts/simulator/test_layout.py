"""Run with python3 -B -m unittest discover -s scripts/simulator."""
from contextlib import nullcontext
import json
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


class Sessions(unittest.TestCase):
    def setUp(self):
        self.targets = {'one': {'workspace': 3}, 'two': {'workspace': 4}}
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
                patch.object(launch, 'running', side_effect=[30, None, 30, 40]), \
                patch.object(launch, 'start', return_value=40) as start, \
                patch.object(launch.time, 'sleep'):
            launch.launch(self.targets)
            launch.launch(self.targets)
        start.assert_called_once()
        self.assertEqual(self.moves, [(30, 2), (40, 4)])
        self.assertEqual(self.frames, {1: TV, 2: EXPECTED, 3: TV, 4: EXPECTED})
        self.assertEqual(self.rules, [])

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
                launch.launch(self.targets)
        self.assertEqual(len(self.rules), 1)
        self.assertFalse(self.moves)
