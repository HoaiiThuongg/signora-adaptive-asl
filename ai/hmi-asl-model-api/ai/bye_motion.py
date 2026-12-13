"""Targeted check for the finger-wave variant taught in the BYE lesson."""

import numpy as np


def matches_bye_finger_wave(frames):
    traces = {side: {} for side in ("left_hand", "right_hand")}
    for index, frame in enumerate(frames):
        if frame.pose is None:
            continue
        shoulders = np.asarray(frame.pose, dtype=float)[[11, 12], :2]
        width = np.linalg.norm(shoulders[0] - shoulders[1])
        if not np.isfinite(shoulders).all() or width < 0.04:
            continue
        for side, trace in traces.items():
            points = getattr(frame, side)
            if points is None:
                continue
            hand = np.asarray(points, dtype=float)
            if not np.isfinite(hand).all():
                continue
            wrist = (hand[0, :2] - shoulders.mean(axis=0)) / width
            if abs(wrist[0]) > 1.4 or not -1.15 <= wrist[1] <= 0.30:
                continue
            # Straight fingers have aligned proximal and distal segments.
            proximal = hand[[6, 10, 14, 18]] - hand[[5, 9, 13, 17]]
            distal = hand[[8, 12, 16, 20]] - hand[[6, 10, 14, 18]]
            lengths = np.linalg.norm(proximal, axis=1) * np.linalg.norm(distal, axis=1)
            if np.any(lengths <= 1e-6):
                continue
            straightness = np.sum(proximal * distal, axis=1) / lengths
            trace[index] = (wrist, straightness)

    primary, secondary = sorted(traces.values(), key=len, reverse=True)
    if len(primary) < 6 or len(secondary) > len(primary) / 4:
        return False
    opened, folded = [], []
    for index, (wrist, angles) in primary.items():
        following = primary.get(index + 1)
        if following is None:
            continue
        stable_angles = np.stack([angles, following[1]])
        if np.sum(np.all(stable_angles >= 0.82, axis=0)) >= 3:
            opened.append((index, wrist, stable_angles.min(axis=0)))
        if np.sum(np.all(stable_angles <= 0.58, axis=0)) >= 2:
            folded.append((index, wrist, stable_angles.max(axis=0)))
    for fold_index, fold_wrist, fold_angles in folded:
        same_wave = [
            index for index, wrist, angles in opened
            if np.linalg.norm(wrist - fold_wrist) <= 0.40
            and np.sum(angles - fold_angles >= 0.30) >= 2
        ]
        if same_wave and same_wave[0] < fold_index < same_wave[-1]:
            return True
    return False
