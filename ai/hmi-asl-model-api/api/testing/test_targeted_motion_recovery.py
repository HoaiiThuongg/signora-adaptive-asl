from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import numpy as np

from ai.bye_motion import matches_bye_finger_wave
from ai.motion import recognize_motion, trim_z_capture
from api import main


def wave_frame(bent, *, side="right_hand", both=False):
    pose = np.zeros((33, 3))
    pose[11] = (0.44, 0.55, 0)
    pose[12] = (0.64, 0.55, 0)
    hand = np.tile([0.68, 0.50, 0.0], (21, 1))
    for start in (5, 9, 13, 17):
        hand[start + 1] += [0, -0.05, 0]
        hand[start + 3] += [0, -0.05, 0.05] if bent else [0, -0.10, 0]
    return SimpleNamespace(
        pose=pose.tolist(),
        right_hand=hand.tolist() if side == "right_hand" or both else None,
        left_hand=hand.tolist() if side == "left_hand" or both else None,
    )


class TargetedMotionRecoveryTests(TestCase):
    def test_bye_needs_open_fold_open_on_one_raised_hand(self):
        states = [False] * 5 + [True] * 5 + [False] * 5
        for side in ("left_hand", "right_hand"):
            self.assertTrue(matches_bye_finger_wave([wave_frame(bent, side=side) for bent in states]))
        self.assertFalse(matches_bye_finger_wave([wave_frame(False)] * 15))
        self.assertFalse(matches_bye_finger_wave([wave_frame(bent, both=True) for bent in states]))
        self.assertFalse(matches_bye_finger_wave([wave_frame(bent) for bent in states[:10]]))

    def test_bye_recovery_stays_local_to_bye(self):
        frames = [wave_frame(bent) for bent in [False] * 5 + [True] * 5 + [False] * 5]
        guesses = [("cloud", .95)]
        engine = SimpleNamespace(
            predict=lambda *_: ("recognized", len(frames), guesses),
            targets={"bye": "bye", "water": "water"},
            meta={"version": "test", "featureVersion": 2},
        )
        word = dict(client_attempt_id="test", fps=25, frames=[vars(frame) for frame in frames])
        with patch.object(main.app.state, "word_engine", engine, create=True), patch.object(main, "log_feedback"):
            prediction = main.word_prediction(main.WordRequest(target_label="BYE", **word))
            feedback = main.word_feedback(main.WordFeedbackRequest(
                target_label="BYE", image_width=640, image_height=480, **word,
            ))
            other = main.word_prediction(main.WordRequest(target_label="WATER", **word))
        self.assertTrue(prediction.matches_target)
        self.assertTrue(feedback.is_correct)
        self.assertIsNone(feedback.recognition.model_confidence)
        self.assertEqual(prediction.top3[0].label, "cloud")
        self.assertEqual(other.predicted_label, "cloud")
        self.assertEqual(other.recognition_method, "gesturesign_onnx")

    def test_z_keeps_shape_gate_after_short_tracking_gaps(self):
        path = np.concatenate([
            np.linspace([.30, .30], [.53, .30], 10),
            np.linspace([.53, .30], [.30, .48], 10),
            np.linspace([.30, .48], [.53, .48], 10),
        ])
        frames = []
        for index, (x, y) in enumerate(np.vstack([path[0], path, path[-1]])):
            hand = np.tile([x, y, 0.0], (21, 1))
            hand[0, 1] += .10
            hand[9, 1] += .05
            points = None if index in (0, 8, len(path) + 1) else hand.tolist()
            frames.append(main.Frame(timestamp_ms=index * 40, landmarks=points,
                                     handedness="Right" if points else None))
        payload = main.AttemptRequest(
            client_attempt_id="test", target_label="Z", image_width=600, image_height=600, frames=frames,
        )
        prepared = payload.model_copy(update={"frames": trim_z_capture(frames)})
        classifier = SimpleNamespace(
            labels=["A", "D"], features=lambda *_: [0],
            predict_proba=lambda samples: np.tile([.05, .95], (len(samples), 1)),
        )
        self.assertEqual(recognize_motion(payload, classifier, .5)["motion_details"]["reason"], "tracking_lost_retry")
        result = recognize_motion(prepared, classifier, .5)
        self.assertEqual(result["motion_details"]["reason"], "trajectory_and_handshape_matched")
        self.assertEqual(result["predicted_label"], "Z")
        classifier.predict_proba = lambda samples: np.tile([.95, .05], (len(samples), 1))
        self.assertEqual(recognize_motion(prepared, classifier, .5)["motion_details"]["reason"], "z_handshape_not_confirmed")
