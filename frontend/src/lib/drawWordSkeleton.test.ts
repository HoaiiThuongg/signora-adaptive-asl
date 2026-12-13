import { describe, expect, it } from 'vitest'
import type { AiWordFrame, WordReferenceFrame } from '../api/ai'
import {
  buildUserWordReplay,
  computeWordBounds,
  findWorstWordFrame,
  interpolateWordFrame,
  wordStepPlayback,
  wordStepRange,
} from './drawWordSkeleton'

function makeFrame(wristX: number, otherWristX: number | null = null): WordReferenceFrame {
  const hand = (x: number): [number, number][] =>
    Array.from({ length: 21 }, (_, i) => [x + i * 0.005, 0.1] as [number, number])
  return {
    dominant_hand: hand(wristX),
    other_hand: otherWristX === null ? null : hand(otherWristX),
    shoulders: {
      left: [0.5, 0],
      right: [-0.5, 0],
      nose: [0, -0.4],
    },
  }
}

describe('drawWordSkeleton helpers', () => {
  it('interpolates dominant_hand and handles null other_hand cleanly', () => {
    const f0 = makeFrame(-0.6, null)
    const f1 = makeFrame(-0.2, null)
    const mid = interpolateWordFrame([f0, f1], 0.5)
    expect(mid.dominant_hand[0][0]).toBeCloseTo(-0.4, 5)
    expect(mid.other_hand).toBeNull()

    const two0 = makeFrame(-0.6, 0.4)
    const two1 = makeFrame(-0.2, 0.2)
    const twoMid = interpolateWordFrame([two0, two1], 0.5)
    expect(twoMid.other_hand?.[0][0]).toBeCloseTo(0.3, 5)
  })

  it('computes non-degenerate bounds and flips X when mirrored', () => {
    const frames = [makeFrame(-0.6), makeFrame(-0.2)]
    const normal = computeWordBounds(frames, false)
    const flipped = computeWordBounds(frames, true)

    const pNormal = normal.project([-0.6, 0.1], 480, 480)
    const pFlipped = flipped.project([-0.6, 0.1], 480, 480)
    expect(pNormal.x).toBeLessThan(240)
    expect(pFlipped.x).toBeGreaterThan(240)
    expect(pNormal.y).toBeCloseTo(pFlipped.y, 5)
  })

  it('builds normalized user replay sequence and returns null when too few hand frames', () => {
    const hand = Array.from({ length: 21 }, () => [0.3, 0.4, 0] as [number, number, number])
    const pose = Array.from({ length: 33 }, () => [0.5, 0.5, 0] as [number, number, number])
    pose[0] = [0.5, 0.25, 0]
    pose[11] = [0.65, 0.5, 0]
    pose[12] = [0.35, 0.5, 0]

    expect(
      buildUserWordReplay(
        [{ left_hand: null, right_hand: hand, pose, face: null }],
        'Right',
      ),
    ).toBeNull()

    const frames: AiWordFrame[] = Array.from({ length: 18 }, (_, i) => ({
      left_hand: null,
      right_hand: hand,
      pose: i % 2 === 0 ? pose : null,
      face: null,
    }))
    const replay = buildUserWordReplay(frames, 'Right')
    expect(replay?.type).toBe('reference_word_sequence')
    expect(replay?.frames.length).toBe(12)
    expect(replay?.frames[0].dominant_hand[0][0]).toBeCloseTo((0.3 - 0.5) / 0.3, 3)
  })

  it('findWorstWordFrame locates peak wrist displacement and matching phase', () => {
    const userFrames = Array.from({ length: 12 }, (_, i) => makeFrame(i === 1 ? -0.9 : -0.4))
    const refFrames = Array.from({ length: 12 }, () => makeFrame(-0.4))
    // With flipRef=true: ref x becomes +0.4, user (flipX=true) frame 1 x becomes +0.9 -> max dist at index 1 (phase 0)
    const worst = findWorstWordFrame(userFrames, refFrames, true)
    expect(worst.index).toBe(1)
    expect(worst.phase).toBe(0)
  })

  it('computes milestone ranges and step-and-hold playback', () => {
    expect(wordStepRange(0, 3)).toEqual([0, 0.15])
    expect(wordStepRange(1, 3)).toEqual([0.15, 0.575])
    expect(wordStepRange(2, 3)).toEqual([0.575, 1])

    const moving = wordStepPlayback(550, 1, 3, 1100, 2600)
    expect(moving.holding).toBe(false)
    expect(moving.finished).toBe(false)
    expect(moving.progress).toBeCloseTo((0.15 + 0.575) / 2, 5)

    const holding = wordStepPlayback(2000, 1, 3, 1100, 2600)
    expect(holding.holding).toBe(true)
    expect(holding.finished).toBe(false)
    expect(holding.progress).toBeCloseTo(0.575, 5)

    const done = wordStepPlayback(3700, 1, 3, 1100, 2600)
    expect(done.finished).toBe(true)
    expect(done.barPct).toBe(100)
  })
})
