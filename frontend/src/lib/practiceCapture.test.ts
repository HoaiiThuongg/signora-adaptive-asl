import { describe, expect, it } from 'vitest'
import { PracticeCapture, isNewPose, sampleFrame, type PracticeFrame } from './practiceCapture'
import type { TrackerState } from './vision'

function frame(time: number, x: number | null, dynamic = false): PracticeFrame {
  const landmarks: PracticeFrame['hand']['landmarks'] = x === null
    ? null
    : Array.from({ length: 21 }, () => [x, 0.5, 0])
  return {
    hand: { timestamp_ms: time, handedness: landmarks ? 'Right' : null, landmarks },
    word: dynamic ? { left_hand: null, right_hand: landmarks, pose: null, face: null } : undefined,
  }
}

describe('automatic practice capture', () => {
  it('captures J/Z movement using hand landmarks without a holistic frame', () => {
    const capture = new PracticeCapture('motion-letter')
    let samples: PracticeFrame[] | null = null
    for (let time = 0; time <= 2400 && !samples; time += 50) {
      const x = time < 400 ? 0.3 : Math.min(0.47, 0.3 + (time - 400) * 0.0002)
      samples = capture.push(frame(time, x))
    }
    expect(samples?.length).toBeGreaterThanOrEqual(15)
    expect(samples?.every((sample) => !sample.word)).toBe(true)
  })
  it('rearms after a pose adjustment or hand release but ignores tracking jitter', () => {
    const graded = frame(0, 0.4).hand.landmarks
    expect(isNewPose(graded, frame(50, 0.405).hand.landmarks)).toBe(false)
    expect(isNewPose(graded, frame(100, 0.45).hand.landmarks)).toBe(true)
    expect(isNewPose(graded, null)).toBe(true)
  })

  it('reports the actual capture progress and resets between attempts', () => {
    const capture = new PracticeCapture('static')
    expect(capture.progress).toBe(0)
    for (let time = 0; time <= 600; time += 50) capture.push(frame(time, 0.4))
    expect(capture.progress).toBeCloseTo(0.5)
    for (let time = 650; time < 1200; time += 50) capture.push(frame(time, 0.4))
    expect(capture.progress).toBeGreaterThan(0.9)
    expect(capture.push(frame(1200, 0.4))).not.toBeNull()
    expect(capture.progress).toBe(0)
    for (let time = 1250; time < 2450; time += 50) capture.push(frame(time, 0.4))
    expect(capture.push(frame(2450, 0.4))).not.toBeNull()
  })

  it('waits for a continuous stable hold after the hand moves or leaves the image', () => {
    const capture = new PracticeCapture('static')
    for (let time = 0; time <= 600; time += 50) expect(capture.push(frame(time, 0.4))).toBeNull()
    expect(capture.push(frame(650, null))).toBeNull()
    for (let time = 700; time <= 1200; time += 50) expect(capture.push(frame(time, 0.4))).toBeNull()
    for (let time = 1250; time < 2450; time += 50) expect(capture.push(frame(time, 0.5))).toBeNull()
    const result = capture.push(frame(2450, 0.5))
    expect(result?.[0].hand.timestamp_ms).toBe(1250)
    expect(result?.at(-1)?.hand.timestamp_ms).toBe(2450)
  })

  it('waits for movement and includes the approach and finish of a dynamic sign', () => {
    const capture = new PracticeCapture('dynamic')
    for (let time = 0; time < 650; time += 50) expect(capture.push(frame(time, 0.35, true))).toBeNull()
    for (let time = 650; time <= 1200; time += 50) {
      expect(capture.push(frame(time, 0.36 + (time - 650) / 5000, true))).toBeNull()
    }
    for (let time = 1250; time < 1850; time += 50) expect(capture.push(frame(time, 0.47, true))).toBeNull()
    const result = capture.push(frame(1850, 0.47, true))
    expect(result?.[0].hand.timestamp_ms).toBe(400)
    expect(result?.at(-1)?.hand.timestamp_ms).toBe(1850)
  })

  it('captures a dynamic sign from the other hand even with no primary hand', () => {
    const capture = new PracticeCapture('dynamic')
    let captured: PracticeFrame[] | null = null
    for (let time = 0; time <= 2400 && !captured; time += 50) {
      const x = time < 500 ? 0.3 : Math.min(0.48, 0.3 + (time - 500) * 0.0002)
      const sample = frame(time, x, true)
      sample.word!.left_hand = sample.word!.right_hand
      sample.word!.right_hand = null
      sample.hand = { ...sample.hand, landmarks: null, handedness: null }
      captured = capture.push(sample)
    }
    expect(captured?.length).toBeGreaterThanOrEqual(15)
    expect(captured?.some((sample) => sample.word?.left_hand)).toBe(true)
  })

  it('does not submit a hold across a gap in tracking', () => {
    const capture = new PracticeCapture('static')
    for (let time = 0; time <= 900; time += 50) expect(capture.push(frame(time, 0.4))).toBeNull()
    expect(capture.push(frame(1400, 0.4))).toBeNull()
    expect(capture.collecting).toBe(true)
  })

  it('enforces exact MediaPipe Holistic landmark counts in sampleFrame', () => {
    const pt = () => ({ x: 0.5, y: 0.5, z: 0, visibility: 1 })
    const state: TrackerState = {
      landmarks: Array.from({ length: 21 }, pt),
      handedness: 'Right',
      handPresent: true,
      modelReady: true,
      holistic: {
        leftHandLandmarks: [Array.from({ length: 19 }, pt)], // partial -> null
        rightHandLandmarks: [Array.from({ length: 21 }, pt)],
        poseLandmarks: [Array.from({ length: 33 }, pt)],
        faceLandmarks: [Array.from({ length: 478 }, pt)], // 478 -> sliced to 468
      } as unknown as TrackerState['holistic'],
    }
    const sampled = sampleFrame(state, 1000)
    expect(sampled.word?.left_hand).toBeNull()
    expect(sampled.word?.right_hand?.length).toBe(21)
    expect(sampled.word?.pose?.length).toBe(33)
    expect(sampled.word?.face?.length).toBe(468)
  })

  it('captures a dynamic sign reliably at low FPS (~6 FPS, 170ms/frame)', () => {
    const capture = new PracticeCapture('dynamic')
    let captured: PracticeFrame[] | null = null
    for (let time = 0; time <= 2600 && !captured; time += 170) {
      const x = time < 340 ? 0.35 : Math.min(0.55, 0.35 + (time - 340) * 0.00018)
      captured = capture.push(frame(time, x, true))
    }
    expect(captured).not.toBeNull()
    expect(captured!.length).toBeGreaterThanOrEqual(6)
  })

  it('still captures a dynamic sign when a frame drops the hand mid-motion', () => {
    const capture = new PracticeCapture('dynamic')
    let captured: PracticeFrame[] | null = null
    for (let time = 0; time <= 2600 && !captured; time += 160) {
      const dropped = time === 480 || time === 800
      const x = dropped ? null : time < 320 ? 0.35 : Math.min(0.56, 0.35 + (time - 320) * 0.0002)
      captured = capture.push(frame(time, x, true))
    }
    expect(captured).not.toBeNull()
    expect(captured!.length).toBeGreaterThanOrEqual(6)
  })
})
