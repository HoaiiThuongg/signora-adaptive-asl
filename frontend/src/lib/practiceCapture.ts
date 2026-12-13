import type { AiFrame, AiWordFrame } from '../api/ai'
import type { LearningMode } from './learning'
import type { TrackerState } from './vision'

export type PracticeFrame = { hand: AiFrame; word?: AiWordFrame }
type Landmarks = AiFrame['landmarks']

const MOTION_POINTS = [0, 4, 8, 12, 16, 20]
const MIN_FRAMES = 15
const STATIC_HOLD_MS = 1200
const STATIC_GAP_MS = 300
const DYNAMIC_MIN_MS = 1100
const DYNAMIC_MAX_MS = 3400
const DYNAMIC_MIN_FRAMES = 6
const DYNAMIC_MIN_HAND_FRAMES = 5
const DYNAMIC_GAP_MS = 750
const DYNAMIC_MOTION_DT_MS = 500

function distance(previous: Landmarks, current: Landmarks) {
  if (previous?.length !== 21 || current?.length !== 21) return 0
  return MOTION_POINTS.reduce((sum, index) => {
    const [x, y] = previous[index]
    return sum + Math.hypot(x - current[index][0], y - current[index][1])
  }, 0) / MOTION_POINTS.length
}

export function isNewPose(previous: Landmarks, current: Landmarks) {
  return !previous || !current || distance(previous, current) > 0.026
}

function hasHand(frame: PracticeFrame) {
  return !!(frame.hand.landmarks || frame.word?.left_hand || frame.word?.right_hand)
}

export function sampleFrame(state: TrackerState, timestamp: number): PracticeFrame {
  const points = (list: TrackerState['landmarks'] | undefined): AiFrame['landmarks'] =>
    list?.length ? list.map(({ x, y, z }) => [x, y, z]) : null
  const exactPoints = (
    list: TrackerState['landmarks'] | undefined,
    expectedLength: number,
    allowTruncate = false,
  ): AiFrame['landmarks'] => {
    if (!list) return null
    if (allowTruncate ? list.length < expectedLength : list.length !== expectedLength) {
      return null
    }
    return list.slice(0, expectedLength).map(({ x, y, z }) => [x, y, z])
  }
  const body = state.holistic
  return {
    hand: {
      timestamp_ms: timestamp, landmarks: points(state.landmarks), handedness: state.handedness,
      landmark_confidence: state.landmarkConfidence,
    },
    word: body && {
      left_hand: exactPoints(body.leftHandLandmarks[0], 21),
      right_hand: exactPoints(body.rightHandLandmarks[0], 21),
      pose: exactPoints(body.poseLandmarks[0], 33),
      face: exactPoints(body.faceLandmarks[0], 468, true),
    },
  }
}

export class PracticeCapture {
  private frames: PracticeFrame[] = []
  private preRoll: PracticeFrame[] = []
  private startedAt: number | null = null
  private lastMotion = 0
  private previous?: PracticeFrame
  private lastLeftHand: { landmarks: NonNullable<Landmarks>; time: number } | null = null
  private lastRightHand: { landmarks: NonNullable<Landmarks>; time: number } | null = null
  private handFrames = 0
  private readonly mode: LearningMode | 'motion-letter'

  constructor(mode: LearningMode | 'motion-letter') {
    this.mode = mode
  }

  get collecting() {
    return this.startedAt !== null
  }

  get progress() {
    if (this.startedAt === null || !this.previous) return 0
    const elapsed = this.previous.hand.timestamp_ms - this.startedAt
    const requiredTime = this.mode === 'static' ? STATIC_HOLD_MS : DYNAMIC_MIN_MS
    const requiredFrames = this.mode === 'dynamic' ? DYNAMIC_MIN_FRAMES : MIN_FRAMES
    return Math.min(elapsed / requiredTime, this.frames.length / requiredFrames, 0.97)
  }

  private clear() {
    this.frames = []
    this.startedAt = null
    this.handFrames = 0
    this.lastLeftHand = null
    this.lastRightHand = null
  }

  push(frame: PracticeFrame): PracticeFrame[] | null {
    const time = frame.hand.timestamp_ms
    const previous = this.previous
    this.previous = frame
    const maxGap = this.mode === 'static' ? STATIC_GAP_MS : DYNAMIC_GAP_MS
    if (previous && time - previous.hand.timestamp_ms > maxGap) {
      this.clear()
      this.preRoll = []
    }

    if (this.mode === 'static') {
      if (!frame.hand.landmarks) {
        this.clear()
        return null
      }

      const anchor = this.frames[0]?.hand
      if (anchor && (anchor.handedness !== frame.hand.handedness || distance(anchor.landmarks, frame.hand.landmarks) > 0.036)) {
        this.clear()
      }
      this.startedAt ??= time
      this.frames.push(frame)
      if (time - this.startedAt < STATIC_HOLD_MS || this.frames.length < MIN_FRAMES) return null
    } else {
      const left = frame.word?.left_hand ?? (frame.hand.handedness === 'Left' ? frame.hand.landmarks : null)
      const right = frame.word?.right_hand ?? (frame.hand.handedness === 'Right' ? frame.hand.landmarks : null)
      if (this.mode === 'dynamic' && !frame.word) return null
      this.preRoll.push(frame)
      this.preRoll = this.preRoll.filter((entry) => time - entry.hand.timestamp_ms <= 250)

      const leftMove =
        left &&
        this.lastLeftHand &&
        time - this.lastLeftHand.time <= DYNAMIC_MOTION_DT_MS
          ? distance(this.lastLeftHand.landmarks, left)
          : 0
      const rightMove =
        right &&
        this.lastRightHand &&
        time - this.lastRightHand.time <= DYNAMIC_MOTION_DT_MS
          ? distance(this.lastRightHand.landmarks, right)
          : 0
      if (left) {
        this.lastLeftHand = { landmarks: left, time }
      }
      if (right) {
        this.lastRightHand = { landmarks: right, time }
      }

      const letterPointMotion = this.mode === 'motion-letter'
        ? Math.max(...[8, 20].map((tip) => {
          const before = previous?.hand.landmarks?.[tip]
          const after = frame.hand.landmarks?.[tip]
          return before && after ? Math.hypot(before[0] - after[0], before[1] - after[1]) : 0
        }))
        : 0
      const movement = Math.max(leftMove, rightMove, letterPointMotion)
      if (movement >= 0.008 && hasHand(frame)) {
        this.lastMotion = time
        if (this.startedAt === null) {
          this.startedAt = time
          this.frames = this.preRoll.slice(0, -1)
          this.handFrames = this.frames.filter(hasHand).length
        }
      }
      if (this.startedAt === null) return null
      this.frames.push(frame)
      if (hasHand(frame)) this.handFrames++
      const elapsed = time - this.startedAt
      if (elapsed < DYNAMIC_MAX_MS && (elapsed < DYNAMIC_MIN_MS || time - this.lastMotion < 620)) return null
      const minimumFrames = this.mode === 'motion-letter' ? MIN_FRAMES : DYNAMIC_MIN_FRAMES
      if (this.handFrames < DYNAMIC_MIN_HAND_FRAMES || this.frames.length < minimumFrames) {
        this.clear()
        return null
      }
    }

    const captured = this.frames
    this.clear()
    this.preRoll = []
    return captured
  }
}
