import type { AiWordFrame, WordReferenceFrame, WordReferenceVisual } from '../api/ai'
import { HAND_CONNECTIONS, highlightSegments } from './vision'

const BG = '#14101F'
const REF_STROKE = '#8B7CF6'
const OTHER_STROKE = 'rgba(167, 139, 250, 0.72)'
const TRAJECTORY_STROKE = 'rgba(139, 124, 246, 0.55)'
const FOCUS_COLOR = '#EF4444'
const BODY_STROKE = 'rgba(148, 163, 184, 0.35)'

function lerpPt(a: [number, number], b: [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

function lerpPts(a: [number, number][], b: [number, number][], t: number): [number, number][] {
  return a.map((pt, i) => lerpPt(pt, b[i] ?? pt, t))
}

export function interpolateWordFrame(
  frames: WordReferenceFrame[],
  progress: number,
): WordReferenceFrame {
  if (frames.length === 0) {
    throw new Error('Cannot interpolate empty word reference frames')
  }
  if (frames.length === 1) return frames[0]
  const clamped = Math.max(0, Math.min(1, progress))
  const scaled = clamped * (frames.length - 1)
  const i = Math.min(frames.length - 2, Math.floor(scaled))
  const t = scaled - i
  const a = frames[i]
  const b = frames[i + 1]
  return {
    dominant_hand: lerpPts(a.dominant_hand, b.dominant_hand, t),
    other_hand: a.other_hand && b.other_hand ? lerpPts(a.other_hand, b.other_hand, t) : a.other_hand ?? null,
    shoulders: {
      left: lerpPt(a.shoulders.left, b.shoulders.left, t),
      right: lerpPt(a.shoulders.right, b.shoulders.right, t),
      nose: lerpPt(a.shoulders.nose, b.shoulders.nose, t),
    },
  }
}

export interface WordBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  flipX: boolean
  project: (pt: [number, number], w: number, h: number) => { x: number; y: number }
}

export function computeWordBounds(frames: WordReferenceFrame[], flipX: boolean): WordBounds {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity

  const visit = (pt: [number, number]) => {
    const x = flipX ? -pt[0] : pt[0]
    const y = pt[1]
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  for (const frame of frames) {
    for (const pt of frame.dominant_hand) visit(pt)
    if (frame.other_hand) {
      for (const pt of frame.other_hand) visit(pt)
    }
    visit(frame.shoulders.left)
    visit(frame.shoulders.right)
    visit(frame.shoulders.nose)
    // Include head top margin above nose so the head oval never clips
    visit([frame.shoulders.nose[0], frame.shoulders.nose[1] - 0.24])
  }

  if (!Number.isFinite(minX)) {
    minX = -1
    maxX = 1
    minY = -1
    maxY = 1
  }
  const spanX = Math.max(0.25, maxX - minX)
  const spanY = Math.max(0.25, maxY - minY)
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2

  return {
    minX,
    maxX,
    minY,
    maxY,
    flipX,
    project: (pt: [number, number], w: number, h: number) => {
      const pad = 0.14
      const scale = Math.min((w * (1 - 2 * pad)) / spanX, (h * (1 - 2 * pad)) / spanY)
      const x = flipX ? -pt[0] : pt[0]
      return {
        x: w / 2 + (x - cx) * scale,
        y: h / 2 + (pt[1] - cy) * scale,
      }
    },
  }
}

function drawHandPoints(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  stroke: string,
  w: number,
  highlightIndices: number[] = [],
) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = Math.max(2, w / 120)
  ctx.strokeStyle = stroke
  ctx.beginPath()
  for (const [a, b] of HAND_CONNECTIONS) {
    const pa = pts[a]
    const pb = pts[b]
    if (!pa || !pb) continue
    ctx.moveTo(pa.x, pa.y)
    ctx.lineTo(pb.x, pb.y)
  }
  ctx.stroke()

  const r = Math.max(2.5, w / 100)
  ctx.fillStyle = stroke
  for (const p of pts) {
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  if (highlightIndices.length > 0) {
    ctx.lineWidth = Math.max(2.5, w / 95)
    ctx.strokeStyle = FOCUS_COLOR
    ctx.beginPath()
    for (const [a, b] of highlightSegments(highlightIndices)) {
      const pa = pts[a]
      const pb = pts[b]
      if (!pa || !pb) continue
      ctx.moveTo(pa.x, pa.y)
      ctx.lineTo(pb.x, pb.y)
    }
    ctx.stroke()

    const hr = Math.max(3.5, w / 72)
    ctx.fillStyle = FOCUS_COLOR
    for (const idx of highlightIndices) {
      const p = pts[idx]
      if (!p) continue
      ctx.beginPath()
      ctx.arc(p.x, p.y, hr, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

export function drawWordReferenceFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  frames: WordReferenceFrame[],
  progress: number,
  options: {
    flipX: boolean
    errorComponent?: 'H' | 'L' | 'O' | 'M' | null
    highlightLandmarks?: number[]
    bounds?: WordBounds
    primaryStroke?: string
    otherStroke?: string
  },
) {
  ctx.fillStyle = BG
  ctx.fillRect(0, 0, w, h)
  if (!frames.length) return

  const bounds = options.bounds ?? computeWordBounds(frames, options.flipX)
  const frame = interpolateWordFrame(frames, progress)
  const proj = (pt: [number, number]) => bounds.project(pt, w, h)

  // 1. Subtle upper-body silhouette (shoulders + neck + head)
  const shL = proj(frame.shoulders.left)
  const shR = proj(frame.shoulders.right)
  const nose = proj(frame.shoulders.nose)
  const shoulderW = Math.max(20, Math.hypot(shL.x - shR.x, shL.y - shR.y))
  const neck = { x: (shL.x + shR.x) / 2, y: (shL.y + shR.y) / 2 }

  ctx.save()
  ctx.strokeStyle = BODY_STROKE
  ctx.fillStyle = 'rgba(148, 163, 184, 0.08)'
  ctx.lineWidth = Math.max(2, w / 110)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(shL.x, shL.y)
  ctx.lineTo(shR.x, shR.y)
  ctx.moveTo(neck.x, neck.y)
  ctx.lineTo(nose.x, nose.y + shoulderW * 0.14)
  ctx.stroke()

  ctx.beginPath()
  ctx.ellipse(nose.x, nose.y, shoulderW * 0.16, shoulderW * 0.21, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  // 2. Dominant wrist trajectory across all keyframes
  const wristPath = frames.map((f) => proj(f.dominant_hand[0]))
  if (wristPath.length >= 2) {
    const movHot = options.errorComponent === 'M'
    ctx.save()
    ctx.strokeStyle = movHot ? FOCUS_COLOR : TRAJECTORY_STROKE
    ctx.lineWidth = Math.max(2, w / (movHot ? 90 : 120))
    ctx.setLineDash([Math.max(4, w / 48), Math.max(4, w / 56)])
    ctx.beginPath()
    wristPath.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
    ctx.stroke()
    ctx.setLineDash([])

    // Arrowhead at end of trajectory
    const a = wristPath[wristPath.length - 2]
    const b = wristPath[wristPath.length - 1]
    if (Math.hypot(b.x - a.x, b.y - a.y) > 2) {
      const ang = Math.atan2(b.y - a.y, b.x - a.x)
      const head = Math.max(7, w / 30)
      ctx.fillStyle = movHot ? FOCUS_COLOR : TRAJECTORY_STROKE
      ctx.beginPath()
      ctx.moveTo(b.x, b.y)
      ctx.lineTo(b.x - Math.cos(ang - 0.45) * head, b.y - Math.sin(ang - 0.45) * head)
      ctx.lineTo(b.x - Math.cos(ang + 0.45) * head, b.y - Math.sin(ang + 0.45) * head)
      ctx.closePath()
      ctx.fill()
    }
    ctx.restore()
  }

  // 3. Other hand (for two-handed signs like FINISH / BOOK)
  if (frame.other_hand) {
    const otherPts = frame.other_hand.map(proj)
    drawHandPoints(ctx, otherPts, options.otherStroke ?? OTHER_STROKE, w)
  }

  // 4. Dominant hand + error-component visual cues
  const domPts = frame.dominant_hand.map(proj)
  const handHighlight =
    options.errorComponent === 'H'
      ? options.highlightLandmarks?.length
        ? options.highlightLandmarks
        : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]
      : []
  drawHandPoints(ctx, domPts, options.primaryStroke ?? REF_STROKE, w, handHighlight)

  if (options.errorComponent === 'L' && domPts[0]) {
    ctx.save()
    ctx.strokeStyle = FOCUS_COLOR
    ctx.lineWidth = Math.max(2.5, w / 95)
    ctx.setLineDash([Math.max(4, w / 44), Math.max(4, w / 44)])
    ctx.beginPath()
    ctx.arc(domPts[0].x, domPts[0].y, Math.max(14, w / 11), 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  if (options.errorComponent === 'O' && domPts[0] && domPts[5] && domPts[17]) {
    const cx = (domPts[0].x + domPts[5].x + domPts[17].x) / 3
    const cy = (domPts[0].y + domPts[5].y + domPts[17].y) / 3
    const rad = Math.max(14, w / 10)
    ctx.save()
    ctx.strokeStyle = FOCUS_COLOR
    ctx.lineWidth = Math.max(2.5, w / 100)
    ctx.beginPath()
    ctx.arc(cx, cy, rad, -0.35 * Math.PI, 0.75 * Math.PI)
    ctx.stroke()
    ctx.restore()
  }

  if (options.errorComponent === 'M' && domPts[0]) {
    ctx.save()
    ctx.shadowColor = FOCUS_COLOR
    ctx.shadowBlur = 12
    ctx.fillStyle = FOCUS_COLOR
    ctx.beginPath()
    ctx.arc(domPts[0].x, domPts[0].y, Math.max(5.5, w / 42), 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

function medianValue(values: number[], fallback: number): number {
  if (!values.length) return fallback
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

export function buildUserWordReplay(
  frames: AiWordFrame[],
  preferredHand: 'Left' | 'Right',
  aspect = 1,
): WordReferenceVisual | null {
  const handFrames = frames.filter(
    (f) => f.left_hand?.length === 21 || f.right_hand?.length === 21,
  )
  if (handFrames.length < 2) return null

  const poseFrames = handFrames.filter((f) => f.pose?.length === 33)
  const fallbackLeft: [number, number] = [
    medianValue(poseFrames.map((f) => f.pose![11][0]), 0.65),
    medianValue(poseFrames.map((f) => f.pose![11][1]), 0.5),
  ]
  const fallbackRight: [number, number] = [
    medianValue(poseFrames.map((f) => f.pose![12][0]), 0.35),
    medianValue(poseFrames.map((f) => f.pose![12][1]), 0.5),
  ]
  const fallbackNose: [number, number] = [
    medianValue(poseFrames.map((f) => f.pose![0][0]), 0.5),
    medianValue(poseFrames.map((f) => f.pose![0][1]), 0.25),
  ]

  const count = Math.min(12, handFrames.length)
  const out: WordReferenceFrame[] = []
  for (let i = 0; i < count; i++) {
    const idx = count === 1 ? 0 : Math.round((i * (handFrames.length - 1)) / (count - 1))
    const f = handFrames[idx]
    const pose = f.pose?.length === 33 ? f.pose : null
    const leftSh: [number, number] = pose ? [pose[11][0], pose[11][1]] : fallbackLeft
    const rightSh: [number, number] = pose ? [pose[12][0], pose[12][1]] : fallbackRight
    const nose: [number, number] = pose ? [pose[0][0], pose[0][1]] : fallbackNose
    const mx = ((leftSh[0] + rightSh[0]) / 2) * aspect
    const my = (leftSh[1] + rightSh[1]) / 2
    const sw = Math.max(
      0.08 * aspect,
      Math.hypot((leftSh[0] - rightSh[0]) * aspect, leftSh[1] - rightSh[1]),
    )

    const normPt = (pt: [number, number]): [number, number] => [
      (pt[0] * aspect - mx) / sw,
      (pt[1] - my) / sw,
    ]

    const domRaw =
      preferredHand === 'Left'
        ? f.left_hand?.length === 21
          ? f.left_hand
          : f.right_hand
        : f.right_hand?.length === 21
          ? f.right_hand
          : f.left_hand
    if (!domRaw || domRaw.length !== 21) continue
    const otherRaw =
      domRaw === f.left_hand
        ? f.right_hand?.length === 21
          ? f.right_hand
          : null
        : f.left_hand?.length === 21
          ? f.left_hand
          : null

    out.push({
      dominant_hand: domRaw.map(([x, y]) => normPt([x, y])),
      other_hand: otherRaw ? otherRaw.map(([x, y]) => normPt([x, y])) : null,
      shoulders: {
        left: normPt(leftSh),
        right: normPt(rightSh),
        nose: normPt(nose),
      },
    })
  }

  return out.length >= 2
    ? { type: 'reference_word_sequence', unit: 'shoulder_width', frames: out }
    : null
}

export function findWorstWordFrame(
  userFrames: WordReferenceFrame[],
  refFrames: WordReferenceFrame[],
  flipRef: boolean,
): { index: number; progress: number; phase: 0 | 1 | 2 } {
  const steps = 12
  let bestIdx = 0
  let bestDist = -1
  for (let i = 0; i < steps; i++) {
    const p = i / (steps - 1)
    const uf = interpolateWordFrame(userFrames, p)
    const rf = interpolateWordFrame(refFrames, p)
    const uw = uf.dominant_hand[0]
    const rw = rf.dominant_hand[0]
    if (!uw || !rw) continue
    const ux = -uw[0]
    const rx = flipRef ? -rw[0] : rw[0]
    const dist = Math.hypot(ux - rx, uw[1] - rw[1])
    if (dist > bestDist) {
      bestDist = dist
      bestIdx = i
    }
  }
  const progress = bestIdx / (steps - 1)
  const phase: 0 | 1 | 2 = progress < 0.33 ? 0 : progress < 0.67 ? 1 : 2
  return { index: bestIdx, progress, phase }
}

export function wordStepRange(stepIndex: number, nSteps: number): [number, number] {
  if (nSteps <= 1) return [0, 1]
  const idx = Math.max(0, Math.min(nSteps - 1, stepIndex))
  if (idx === 0) return [0, 0.15]
  return [0.15 + ((idx - 1) / (nSteps - 1)) * 0.85, 0.15 + (idx / (nSteps - 1)) * 0.85]
}

export function wordStepPlayback(
  elapsedMs: number,
  stepIndex: number,
  nSteps: number,
  moveMs = 1100,
  holdMs = 2600,
): { progress: number; holding: boolean; barPct: number; finished: boolean } {
  const [from, to] = wordStepRange(stepIndex, nSteps)
  const total = moveMs + holdMs
  const holding = elapsedMs >= moveMs
  const moveT = moveMs > 0 ? Math.max(0, Math.min(1, elapsedMs / moveMs)) : 1
  const eased =
    moveT < 0.5 ? 4 * moveT * moveT * moveT : 1 - Math.pow(-2 * moveT + 2, 3) / 2
  const progress = holding ? to : from + (to - from) * eased
  const barPct = total > 0 ? Math.max(0, Math.min(100, (elapsedMs / total) * 100)) : 100
  return {
    progress,
    holding,
    barPct,
    finished: elapsedMs >= total,
  }
}
