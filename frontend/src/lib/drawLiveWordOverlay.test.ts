import { describe, expect, it } from 'vitest'
import type { WordReferenceFrame } from '../api/ai'
import {
  advanceMovementStage,
  classifyMovementGuide,
  extractShoulderAnchor,
  getLocationTarget,
  getMovementActionLabel,
  isWristInLocationTarget,
  projectWordPointToCamera,
  type MovementStageState,
} from './drawLiveWordOverlay'

function makePose(leftX = 0.7, rightX = 0.3, y = 0.6) {
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5 }))
  pose[11] = { x: leftX, y }
  pose[12] = { x: rightX, y }
  return pose
}

function makeWordFrames(wristX: number, wristY: number): WordReferenceFrame[] {
  const hand: [number, number][] = Array.from({ length: 21 }, () => [wristX, wristY])
  return Array.from({ length: 12 }, () => ({
    dominant_hand: hand,
    other_hand: null,
    shoulders: { left: [0.5, 0], right: [-0.5, 0], nose: [0, -0.4] },
  }))
}

describe('drawLiveWordOverlay helpers', () => {
  it('extracts mirrored shoulder anchor and projects points correctly', () => {
    const anchor = extractShoulderAnchor(makePose(0.7, 0.3, 0.6), 1000, 500)
    expect(anchor).not.toBeNull()
    expect(anchor!.midX).toBeCloseTo(500, 4)
    expect(anchor!.midY).toBeCloseTo(300, 4)
    expect(anchor!.shoulderW).toBeCloseTo(400, 4)

    // Template right-hand wrist has negative x (-0.6). With flipX=true (mirror), it lands on right half (> 500).
    const mirrored = projectWordPointToCamera([-0.6, -0.3], anchor!, true)
    expect(mirrored.x).toBeGreaterThan(500)
    expect(mirrored.y).toBeLessThan(300)

    const unmirrored = projectWordPointToCamera([-0.6, -0.3], anchor!, false)
    expect(unmirrored.x).toBeLessThan(500)
  })

  it('detects when wrist enters or leaves location target ring (Red -> Green)', () => {
    const anchor = extractShoulderAnchor(makePose(0.7, 0.3, 0.6), 1000, 500)!
    const target = getLocationTarget(makeWordFrames(-0.5, -0.4), anchor, true)!
    expect(target).not.toBeNull()

    expect(isWristInLocationTarget({ x: target.x + target.radius + 30, y: target.y }, target)).toBe(false)
    expect(isWristInLocationTarget({ x: target.x + 5, y: target.y - 5 }, target)).toBe(true)
    expect(isWristInLocationTarget(null, target)).toBe(false)
  })

  it('classifies calibrated words and auto-fallbacks for new words', () => {
    const staticFrames = makeWordFrames(-0.3, 0.2)
    expect(classifyMovementGuide(staticFrames, 'BOOK').kind).toBe('open-book')
    expect(getMovementActionLabel(staticFrames, 'BOOK')).toContain('mở ra')
    expect(classifyMovementGuide(staticFrames, 'FINISH').kind).toBe('twist-out')
    expect(classifyMovementGuide(staticFrames, 'HELLO').kind).toBe('path-2step')
    expect(classifyMovementGuide(staticFrames, 'THANK YOU').forwardCue).toBe(true)
    expect(classifyMovementGuide(staticFrames, 'BYE').kind).toBe('finger-arc')
    expect(classifyMovementGuide(staticFrames, 'HAPPY').kind).toBe('path-2step')
    expect(classifyMovementGuide(staticFrames, 'TALK').kind).toBe('finger-arc')
    expect(classifyMovementGuide(staticFrames, 'PLEASE').kind).toBe('twist-out')
    expect(classifyMovementGuide(staticFrames, 'YES').kind).toBe('finger-arc')
    expect(classifyMovementGuide(staticFrames, 'NO').kind).toBe('finger-arc')
    expect(getMovementActionLabel(staticFrames, 'PLEASE')).toContain('ngực')
    expect(classifyMovementGuide(staticFrames, 'SAD')).toMatchObject({ kind: 'path-2step', twoHands: true })
    expect(classifyMovementGuide(staticFrames, 'AIRPLANE').kind).toBe('path-2step')
    expect(classifyMovementGuide(staticFrames, 'WATER').kind).toBe('finger-arc')
    expect(classifyMovementGuide(staticFrames, 'HUNGRY').kind).toBe('path-2step')

    // Unknown word with large wrist displacement -> path-2step
    const wideFrames = makeWordFrames(0, 0).map((f, idx) => ({
      ...f,
      dominant_hand: f.dominant_hand.map(() => [idx * 0.05, 0] as [number, number]),
    }))
    expect(classifyMovementGuide(wideFrames, 'NEW_SIGN').kind).toBe('path-2step')

    // Unknown word with stationary wrist + moving middle fingertip -> finger-arc
    const tipOnlyFrames = makeWordFrames(0, 0).map((f, idx) => ({
      ...f,
      dominant_hand: f.dominant_hand.map((pt, j) =>
        j === 12 ? ([idx * 0.03, 0] as [number, number]) : pt,
      ),
    }))
    expect(classifyMovementGuide(tipOnlyFrames, 'NEW_OPEN').kind).toBe('finger-arc')

    // Unknown word with minimal wrist & tip travel -> twist-out
    expect(classifyMovementGuide(staticFrames, 'NEW_SHAKE').kind).toBe('twist-out')
  })

  it('advances 2-step movement stage 0 -> 1 -> 2 and resets after timeout', () => {
    const p1 = { x: 100, y: 100, r: 30 }
    const p2 = { x: 300, y: 100, r: 30 }
    let state: MovementStageState = { stage: 0, stage1AtMs: 0, stage2AtMs: 0 }

    state = advanceMovementStage(state, { x: 105, y: 102 }, p1, p2, 1000)
    expect(state.stage).toBe(1)

    state = advanceMovementStage(state, { x: 295, y: 98 }, p1, p2, 1400)
    expect(state.stage).toBe(2)

    // After 1600ms in stage 2, resets back to stage 0 for next practice rep
    state = advanceMovementStage(state, null, p1, p2, 3100)
    expect(state.stage).toBe(0)
  })
})
