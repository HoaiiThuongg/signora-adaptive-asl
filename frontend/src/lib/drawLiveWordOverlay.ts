import type { WordReferenceFrame } from '../api/ai'
import { flipReferenceFor, HAND_CONNECTIONS } from './vision'

export interface LiveWordOverlay {
  component: 'H' | 'L' | 'O' | 'M'
  frames: WordReferenceFrame[]
  highlightLandmarks: number[]
  targetLabel?: string
}

export type MovementGuideKind = 'path-2step' | 'open-book' | 'twist-out' | 'finger-arc'

export interface MovementGuideSpec {
  kind: MovementGuideKind
  actionLabel: string
  forwardCue?: boolean
  twoHands: boolean
}

export interface MovementStageState {
  stage: 0 | 1 | 2
  stage1AtMs: number
  stage2AtMs: number
}

export interface ShoulderAnchor {
  midX: number
  midY: number
  shoulderW: number
}

const RED = '#EF4444'
const RED_SOFT = 'rgba(239, 68, 68, 0.16)'
const RED_GLOW = 'rgba(239, 68, 68, 0.38)'
const GREEN = '#22C55E'
const GREEN_SOFT = 'rgba(34, 197, 94, 0.22)'
const GOOD_FINGER = '#4ADE80'

export function extractShoulderAnchor(
  pose: { x: number; y: number }[] | null | undefined,
  w: number,
  h: number,
): ShoulderAnchor | null {
  if (!pose || pose.length <= 12) return null
  const left = pose[11]
  const right = pose[12]
  if (!left || !right) return null
  const shL = { x: (1 - left.x) * w, y: left.y * h }
  const shR = { x: (1 - right.x) * w, y: right.y * h }
  return {
    midX: (shL.x + shR.x) / 2,
    midY: (shL.y + shR.y) / 2,
    shoulderW: Math.max(40, Math.hypot(shL.x - shR.x, shL.y - shR.y)),
  }
}

export function projectWordPointToCamera(
  pt: [number, number],
  anchor: ShoulderAnchor,
  flipX: boolean,
): { x: number; y: number } {
  return {
    x: anchor.midX + (flipX ? -pt[0] : pt[0]) * anchor.shoulderW,
    y: anchor.midY + pt[1] * anchor.shoulderW,
  }
}

export function getLocationTarget(
  frames: WordReferenceFrame[],
  anchor: ShoulderAnchor,
  flipX: boolean,
): { x: number; y: number; radius: number } | null {
  if (!frames.length) return null
  const targetIdx = Math.min(frames.length - 1, Math.round(frames.length * 0.25))
  const wrist = frames[targetIdx]?.dominant_hand?.[0]
  if (!wrist) return null
  const pt = projectWordPointToCamera(wrist, anchor, flipX)
  return {
    x: pt.x,
    y: pt.y,
    radius: Math.max(26, anchor.shoulderW * 0.26),
  }
}

export function isWristInLocationTarget(
  wristPx: { x: number; y: number } | null,
  target: { x: number; y: number; radius: number },
): boolean {
  return !!wristPx && Math.hypot(wristPx.x - target.x, wristPx.y - target.y) <= target.radius
}

function drawLabelBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  color: string,
  w: number,
) {
  ctx.save()
  ctx.font = `700 ${Math.max(12, Math.round(w / 44))}px system-ui, sans-serif`
  const padX = 8
  const textW = ctx.measureText(text).width
  const boxW = textW + padX * 2
  const boxH = Math.max(22, Math.round(w / 26))
  const bx = Math.max(8, Math.min(w - boxW - 8, x - boxW / 2))
  const by = Math.max(8, y - boxH)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)'
  ctx.strokeStyle = color
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.roundRect(bx, by, boxW, boxH, 999)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, bx + boxW / 2, by + boxH / 2 + 0.5)
  ctx.restore()
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  from: { x: number; y: number },
  to: { x: number; y: number },
  color: string,
  w: number,
) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x)
  const head = Math.max(10, w / 42)
  ctx.save()
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = Math.max(3, w / 160)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(from.x, from.y)
  ctx.lineTo(to.x, to.y)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(to.x, to.y)
  ctx.lineTo(to.x - Math.cos(ang - 0.45) * head, to.y - Math.sin(ang - 0.45) * head)
  ctx.lineTo(to.x - Math.cos(ang + 0.45) * head, to.y - Math.sin(ang + 0.45) * head)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

export function normalizeWordKey(label?: string): string {
  return (label ?? '').toUpperCase().replace(/[\s_-]+/g, '')
}

export function classifyMovementGuide(
  frames: WordReferenceFrame[],
  targetLabel?: string,
): MovementGuideSpec {
  const key = normalizeWordKey(targetLabel)
  const twoHands = frames.some((f) => !!f.other_hand)

  if (key === 'BOOK') {
    return {
      kind: 'open-book',
      actionLabel: 'Chắp 2 tay rồi mở ra ↙ ↘',
      twoHands: true,
    }
  }
  if (key === 'FINISH') {
    return {
      kind: 'twist-out',
      actionLabel: 'Lắc nhanh 2 tay ra ngoài ↻',
      twoHands: true,
    }
  }
  if (key === 'HELLO') {
    return {
      kind: 'path-2step',
      actionLabel: 'Đưa tay từ trán ra ngoài ↗',
      twoHands: false,
    }
  }
  if (key === 'THANKYOU') {
    return {
      kind: 'path-2step',
      actionLabel: 'Từ cằm đưa thẳng ra trước →',
      forwardCue: true,
      twoHands: false,
    }
  }
  if (key === 'BYE') {
    return {
      kind: 'finger-arc',
      actionLabel: 'Vẫy gập mở các ngón tay 👋',
      twoHands: false,
    }
  }
  if (key === 'HAPPY') {
    return {
      kind: 'path-2step',
      actionLabel: 'Vuốt nhẹ tay hướng lên trên ↗',
      twoHands: false,
    }
  }
  if (key === 'TALK') {
    return {
      kind: 'finger-arc',
      actionLabel: 'Đưa tay nhịp nhàng trước miệng ↔',
      twoHands: false,
    }
  }
  if (key === 'PLEASE') {
    return {
      kind: 'twist-out',
      actionLabel: 'Xoa tròn bàn tay giữa ngực ↻',
      twoHands: false,
    }
  }
  if (key === 'YES') {
    return {
      kind: 'finger-arc',
      actionLabel: 'Gật cổ tay lên xuống ↕',
      twoHands: false,
    }
  }
  if (key === 'NO') {
    return {
      kind: 'finger-arc',
      actionLabel: 'Chụm mở ngón trỏ, giữa và cái 🤏',
      twoHands: false,
    }
  }
  if (key === 'SAD') {
    return {
      kind: 'path-2step',
      actionLabel: 'Trượt nhẹ 2 tay xuống trước mặt ↓',
      twoHands: true,
    }
  }
  if (key === 'AIRPLANE') {
    return {
      kind: 'path-2step',
      actionLabel: 'Đưa tay bay chéo lên phía trước ↗',
      twoHands: false,
    }
  }
  if (key === 'WATER') {
    return {
      kind: 'finger-arc',
      actionLabel: 'Chạm nhẹ chữ W vào cằm 💧',
      twoHands: false,
    }
  }
  if (key === 'HUNGRY') {
    return {
      kind: 'path-2step',
      actionLabel: 'Kéo tay chữ C thẳng xuống bụng ↓',
      twoHands: false,
    }
  }

  // Automatic fallback for any new/uncalibrated word (Idea 2)
  let wristSpan = 0
  let tipSpan = 0
  if (frames.length >= 2) {
    const w0 = frames[0].dominant_hand[0]
    const t0 = frames[0].dominant_hand[12]
    for (const f of frames) {
      const wf = f.dominant_hand[0]
      const tf = f.dominant_hand[12]
      if (w0 && wf) wristSpan = Math.max(wristSpan, Math.hypot(wf[0] - w0[0], wf[1] - w0[1]))
      if (t0 && tf) tipSpan = Math.max(tipSpan, Math.hypot(tf[0] - t0[0], tf[1] - t0[1]))
    }
  }

  if (wristSpan >= 0.22) {
    return {
      kind: 'path-2step',
      actionLabel: 'Đưa tay từ điểm 1 sang điểm 2 →',
      twoHands,
    }
  }
  if (tipSpan >= 0.16) {
    return {
      kind: 'finger-arc',
      actionLabel: twoHands ? 'Mở / xoay 2 tay theo mũi tên' : 'Xoay bàn tay theo mũi tên',
      twoHands,
    }
  }
  return {
    kind: 'twist-out',
    actionLabel: twoHands ? 'Lắc / xoay nhẹ 2 tay' : 'Xoay nhẹ cổ tay theo mũi tên',
    twoHands,
  }
}

export function getMovementActionLabel(
  frames: WordReferenceFrame[],
  targetLabel?: string,
): string {
  return classifyMovementGuide(frames, targetLabel).actionLabel
}

export function advanceMovementStage(
  state: MovementStageState,
  wristPx: { x: number; y: number } | null,
  p1: { x: number; y: number; r: number },
  p2: { x: number; y: number; r: number },
  nowMs: number,
): MovementStageState {
  if (state.stage === 2 && nowMs - state.stage2AtMs > 1600) {
    return { stage: 0, stage1AtMs: 0, stage2AtMs: 0 }
  }
  if (state.stage === 1 && nowMs - state.stage1AtMs > 4000) {
    return { stage: 0, stage1AtMs: 0, stage2AtMs: 0 }
  }
  if (
    state.stage === 0 &&
    wristPx &&
    Math.hypot(wristPx.x - p1.x, wristPx.y - p1.y) <= p1.r
  ) {
    return { stage: 1, stage1AtMs: nowMs, stage2AtMs: 0 }
  }
  if (
    state.stage === 1 &&
    wristPx &&
    Math.hypot(wristPx.x - p2.x, wristPx.y - p2.y) <= p2.r
  ) {
    return { stage: 2, stage1AtMs: state.stage1AtMs, stage2AtMs: nowMs }
  }
  return state
}

function clampToCanvas(
  pt: { x: number; y: number },
  padX: number,
  padY: number,
  w: number,
  h: number,
): { x: number; y: number } {
  return {
    x: Math.max(padX, Math.min(w - padX, pt.x)),
    y: Math.max(padY, Math.min(h - padY, pt.y)),
  }
}

function drawRingNumber(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  fill: string,
  label: string,
  w: number,
  dashed = false,
) {
  ctx.save()
  ctx.fillStyle = fill
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(3, w / 160)
  if (dashed) ctx.setLineDash([Math.max(5, w / 70), Math.max(4, w / 85)])
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = color
  ctx.font = `800 ${Math.max(14, Math.round(r * 0.78))}px system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, x, y + 1)
  ctx.restore()
}

function drawChevron(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ang: number,
  size: number,
  color: string,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(ang)
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(2.5, size * 0.28)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(-size * 0.55, -size * 0.6)
  ctx.lineTo(size * 0.35, 0)
  ctx.lineTo(-size * 0.55, size * 0.6)
  ctx.stroke()
  ctx.restore()
}

function drawChevronsAlongQuad(
  ctx: CanvasRenderingContext2D,
  p0: { x: number; y: number },
  ctrl: { x: number; y: number },
  p2: { x: number; y: number },
  phase: number,
  color: string,
  w: number,
) {
  const size = Math.max(8, w / 58)
  for (let k = 0; k < 3; k++) {
    const raw = (phase + k / 3) % 1
    const t = 0.14 + raw * 0.72
    const mt = 1 - t
    const x = mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p2.x
    const y = mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p2.y
    const dx = 2 * mt * (ctrl.x - p0.x) + 2 * t * (p2.x - ctrl.x)
    const dy = 2 * mt * (ctrl.y - p0.y) + 2 * t * (p2.y - ctrl.y)
    drawChevron(ctx, x, y, Math.atan2(dy, dx), size, color)
  }
}

export function drawLiveWordOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  overlay: LiveWordOverlay,
  pose: { x: number; y: number }[] | null | undefined,
  dominantHand: { x: number; y: number }[] | null | undefined,
  hand: 'Left' | 'Right' | null | undefined,
  nowMs: number,
  movementState?: MovementStageState,
): {
  locationMatched?: boolean
  movementMatched?: boolean
  nextMovementState?: MovementStageState
} {
  const flipX = flipReferenceFor(hand)
  const px = (l: { x: number; y: number }) => ({ x: (1 - l.x) * w, y: l.y * h })
  const wristPx = dominantHand?.[0] ? px(dominantHand[0]) : null
  const pulse = (Math.sin(nowMs / 200) + 1) / 2

  if (overlay.component === 'L') {
    const anchor = extractShoulderAnchor(pose, w, h)
    const target = anchor ? getLocationTarget(overlay.frames, anchor, flipX) : null
    if (!target) return {}
    const matched = isWristInLocationTarget(wristPx, target)
    const color = matched ? GREEN : RED

    ctx.save()
    ctx.fillStyle = matched ? GREEN_SOFT : RED_SOFT
    ctx.strokeStyle = color
    ctx.lineWidth = Math.max(3, w / 160)
    if (!matched) {
      ctx.setLineDash([Math.max(6, w / 65), Math.max(5, w / 75)])
    } else {
      ctx.shadowColor = GREEN
      ctx.shadowBlur = 16
    }
    const r = matched ? target.radius : target.radius * (0.96 + 0.08 * pulse)
    ctx.beginPath()
    ctx.arc(target.x, target.y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
    ctx.setLineDash([])
    ctx.restore()

    drawLabelBadge(
      ctx,
      target.x,
      target.y - r - 6,
      matched ? '✓ Đúng vị trí!' : 'Đặt tay vào đây',
      color,
      w,
    )

    if (!matched && wristPx) {
      ctx.save()
      ctx.strokeStyle = RED
      ctx.lineWidth = Math.max(2.5, w / 200)
      ctx.beginPath()
      ctx.arc(wristPx.x, wristPx.y, Math.max(8, w / 60), 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()

      const dx = target.x - wristPx.x
      const dy = target.y - wristPx.y
      const dist = Math.hypot(dx, dy)
      if (dist > r + 8) {
        const edge = {
          x: target.x - (dx / dist) * (r + 4),
          y: target.y - (dy / dist) * (r + 4),
        }
        drawArrow(ctx, wristPx, edge, RED, w)
      }
    }
    return { locationMatched: matched }
  }

  if (overlay.component === 'H' && dominantHand?.length === 21) {
    const bad = new Set(
      overlay.highlightLandmarks.length
        ? overlay.highlightLandmarks
        : Array.from({ length: 20 }, (_, i) => i + 1),
    )

    const drawSegGroup = (isBad: boolean) => {
      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineWidth = isBad ? Math.max(4, w / 150) : Math.max(2.5, w / 240)
      ctx.strokeStyle = isBad ? RED : GOOD_FINGER
      if (isBad) {
        ctx.shadowColor = RED
        ctx.shadowBlur = 10
      }
      ctx.beginPath()
      for (const [a, b] of HAND_CONNECTIONS) {
        const segBad = (bad.has(a) || bad.has(b)) && (a >= 1 || b >= 1)
        if (segBad !== isBad) continue
        const pa = px(dominantHand[a])
        const pb = px(dominantHand[b])
        ctx.moveTo(pa.x, pa.y)
        ctx.lineTo(pb.x, pb.y)
      }
      ctx.stroke()
      ctx.restore()
    }

    drawSegGroup(false)
    drawSegGroup(true)

    for (let i = 0; i < dominantHand.length; i++) {
      const isBad = bad.has(i)
      const p = px(dominantHand[i])
      ctx.save()
      ctx.beginPath()
      const rad = isBad ? Math.max(5.5, w / 115) * (0.95 + 0.15 * pulse) : Math.max(3, w / 210)
      ctx.arc(p.x, p.y, rad, 0, Math.PI * 2)
      ctx.fillStyle = isBad ? RED : GOOD_FINGER
      if (isBad) {
        ctx.shadowColor = RED
        ctx.shadowBlur = 8
      }
      ctx.fill()
      ctx.lineWidth = 1.5
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)'
      ctx.stroke()
      ctx.restore()
    }
    return {}
  }

  if (overlay.component === 'M') {
    const anchor = extractShoulderAnchor(pose, w, h)
    if (!anchor || overlay.frames.length < 2) return {}
    const frames = overlay.frames
    const spec = classifyMovementGuide(frames, overlay.targetLabel)

    if (spec.kind === 'path-2step') {
      const r1 = Math.max(22, anchor.shoulderW * 0.17)
      const r2 = spec.forwardCue ? r1 * 1.18 : r1
      const pad = Math.max(44, r2 + 12)
      const startRaw = projectWordPointToCamera(frames[0].dominant_hand[0], anchor, flipX)
      const halfStart = Math.floor(frames.length / 2)
      let farthestPt = frames[frames.length - 1].dominant_hand[0]
      let bestDist = -1
      for (let i = halfStart; i < frames.length; i++) {
        const cand = frames[i].dominant_hand[0]
        const d = Math.hypot(
          cand[0] - frames[0].dominant_hand[0][0],
          cand[1] - frames[0].dominant_hand[0][1],
        )
        if (d > bestDist) {
          bestDist = d
          farthestPt = cand
        }
      }
      let endRaw = projectWordPointToCamera(farthestPt, anchor, flipX)
      const rawDx = endRaw.x - startRaw.x
      const rawDy = endRaw.y - startRaw.y
      const rawDist = Math.hypot(rawDx, rawDy)
      const minSpan = anchor.shoulderW * 0.36
      if (rawDist < anchor.shoulderW * 0.34) {
        const ux = rawDist > 1 ? rawDx / rawDist : 1
        const uy = rawDist > 1 ? rawDy / rawDist : -0.35
        const norm = Math.hypot(ux, uy) || 1
        endRaw = {
          x: startRaw.x + (ux / norm) * minSpan,
          y: startRaw.y + (uy / norm) * minSpan,
        }
      }

      const p1 = clampToCanvas(startRaw, pad, pad, w, h)
      const p2 = clampToCanvas(endRaw, pad, pad, w, h)
      const curState: MovementStageState = movementState ?? {
        stage: 0,
        stage1AtMs: 0,
        stage2AtMs: 0,
      }
      const nextState = advanceMovementStage(
        curState,
        wristPx,
        { x: p1.x, y: p1.y, r: r1 },
        { x: p2.x, y: p2.y, r: r2 },
        nowMs,
      )

      const dx = p2.x - p1.x
      const dy = p2.y - p1.y
      const dist = Math.hypot(dx, dy)
      if (dist > 4) {
        const ux = dx / dist
        const uy = dy / dist
        const qStart = { x: p1.x + ux * (r1 + 4), y: p1.y + uy * (r1 + 4) }
        const qEnd = { x: p2.x - ux * (r2 + 4), y: p2.y - uy * (r2 + 4) }
        const perpX = uy
        const perpY = -ux
        const arcOff = Math.min(28, dist * 0.16)
        const ctrl = {
          x: (qStart.x + qEnd.x) / 2 + perpX * arcOff,
          y: (qStart.y + qEnd.y) / 2 + perpY * arcOff,
        }
        const pathColor =
          nextState.stage === 2 ? GREEN : nextState.stage === 1 ? GOOD_FINGER : RED

        ctx.save()
        ctx.strokeStyle = nextState.stage === 0 ? RED_GLOW : GREEN_SOFT
        ctx.lineWidth = Math.max(8, w / 72)
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(qStart.x, qStart.y)
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, qEnd.x, qEnd.y)
        ctx.stroke()

        ctx.strokeStyle = pathColor
        ctx.lineWidth = Math.max(3, w / 170)
        ctx.beginPath()
        ctx.moveTo(qStart.x, qStart.y)
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, qEnd.x, qEnd.y)
        ctx.stroke()
        ctx.restore()

        drawChevronsAlongQuad(ctx, qStart, ctrl, qEnd, (nowMs % 1400) / 1400, pathColor, w)
      }

      const p1Done = nextState.stage >= 1
      const p2Done = nextState.stage === 2
      const r2Draw = nextState.stage === 1 ? r2 * (0.96 + 0.08 * pulse) : r2
      drawRingNumber(
        ctx,
        p1.x,
        p1.y,
        r1,
        p1Done ? GREEN : RED,
        p1Done ? GREEN_SOFT : RED_SOFT,
        p1Done ? '✓' : '1',
        w,
        !p1Done,
      )
      drawRingNumber(
        ctx,
        p2.x,
        p2.y,
        r2Draw,
        p2Done ? GREEN : RED,
        p2Done ? GREEN_SOFT : RED_SOFT,
        p2Done ? '✓' : '2',
        w,
        !p2Done,
      )

      if (p2Done) {
        drawLabelBadge(
          ctx,
          (p1.x + p2.x) / 2,
          Math.min(p1.y, p2.y) - r2 - 10,
          '✓ Đúng hướng!',
          GREEN,
          w,
        )
      }

      return { movementMatched: p2Done, nextMovementState: nextState }
    }

    if (spec.kind === 'open-book') {
      const dom9 = frames[0].dominant_hand[9]
      const oth9 = frames[0].other_hand?.[9]
      const rawCenter =
        dom9 && oth9
          ? (() => {
              const a = projectWordPointToCamera(dom9, anchor, flipX)
              const b = projectWordPointToCamera(oth9, anchor, flipX)
              return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
            })()
          : { x: anchor.midX, y: anchor.midY + anchor.shoulderW * 0.28 }
      const center = clampToCanvas(rawCenter, 90, 70, w, h)
      const r = Math.max(48, anchor.shoulderW * 0.3)
      const gap = Math.max(10, r * 0.16)
      const cy = center.y + r * 0.35

      // Vertical center hinge where 2 palms start together
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)'
      ctx.lineWidth = Math.max(2, w / 220)
      ctx.setLineDash([5, 5])
      ctx.beginPath()
      ctx.moveTo(center.x, center.y - r * 0.55)
      ctx.lineTo(center.x, center.y + r * 0.45)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.restore()

      const u = (nowMs % 1800) / 1800
      const drawWing = (side: -1 | 1) => {
        const cx = center.x + side * gap
        const startAng = side === 1 ? -0.68 * Math.PI : -0.32 * Math.PI
        const endAng = side === 1 ? 0.08 * Math.PI : 0.92 * Math.PI
        const anticlockwise = side === -1

        ctx.save()
        ctx.lineCap = 'round'
        ctx.strokeStyle = RED_GLOW
        ctx.lineWidth = Math.max(9, w / 68)
        ctx.beginPath()
        ctx.arc(cx, cy, r, startAng, endAng, anticlockwise)
        ctx.stroke()

        ctx.strokeStyle = RED
        ctx.lineWidth = Math.max(3.5, w / 155)
        ctx.beginPath()
        ctx.arc(cx, cy, r, startAng, endAng, anticlockwise)
        ctx.stroke()

        // Animated glowing bead sweeping outward along each wing
        const sweepAng = startAng + (endAng - startAng) * u
        const bx = cx + Math.cos(sweepAng) * r
        const by = cy + Math.sin(sweepAng) * r
        ctx.shadowColor = RED
        ctx.shadowBlur = 12
        ctx.fillStyle = '#ffffff'
        ctx.beginPath()
        ctx.arc(bx, by, Math.max(5.5, w / 95), 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()

        // Crisp arrowhead at outer end
        const tipX = cx + Math.cos(endAng) * r
        const tipY = cy + Math.sin(endAng) * r
        const tangent = endAng + (anticlockwise ? -Math.PI / 2 : Math.PI / 2)
        const prev = { x: tipX - Math.cos(tangent) * 14, y: tipY - Math.sin(tangent) * 14 }
        drawArrow(ctx, prev, { x: tipX, y: tipY }, RED, w)
      }

      drawWing(-1)
      drawWing(1)
      return {}
    }

    if (spec.kind === 'twist-out') {
      const midF = frames[Math.floor(frames.length / 2)]
      const domCenter = midF.dominant_hand[9]
        ? projectWordPointToCamera(midF.dominant_hand[9], anchor, flipX)
        : { x: anchor.midX + anchor.shoulderW * 0.32, y: anchor.midY + anchor.shoulderW * 0.14 }
      const centers: { pt: { x: number; y: number }; dir: -1 | 1 }[] = []

      if (spec.twoHands) {
        let othCenter = midF.other_hand?.[9]
          ? projectWordPointToCamera(midF.other_hand[9], anchor, flipX)
          : { x: anchor.midX - anchor.shoulderW * 0.32, y: anchor.midY + anchor.shoulderW * 0.14 }
        const domClamped = clampToCanvas(domCenter, 56, 56, w, h)
        if (Math.hypot(domClamped.x - othCenter.x, domClamped.y - othCenter.y) < anchor.shoulderW * 0.42) {
          const sign = domClamped.x >= anchor.midX ? -1 : 1
          othCenter = { x: domClamped.x + sign * anchor.shoulderW * 0.5, y: domClamped.y }
        }
        const othClamped = clampToCanvas(othCenter, 56, 56, w, h)
        const domDir: -1 | 1 = domClamped.x >= othClamped.x ? 1 : -1
        centers.push({ pt: domClamped, dir: domDir })
        centers.push({ pt: othClamped, dir: (domDir * -1) as -1 | 1 })
      } else {
        centers.push({ pt: clampToCanvas(domCenter, 56, 56, w, h), dir: 1 })
      }

      const r = Math.max(26, anchor.shoulderW * 0.16)
      const u = (nowMs % 1500) / 1500
      const span = 1.28 * Math.PI
      for (const { pt, dir } of centers) {
        const startAng = -0.8 * Math.PI + dir * u * Math.PI * 2
        const endAng = startAng + dir * span
        const anticlockwise = dir === -1

        ctx.save()
        ctx.lineCap = 'round'
        ctx.strokeStyle = RED_GLOW
        ctx.lineWidth = Math.max(8, w / 72)
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, r, startAng, endAng, anticlockwise)
        ctx.stroke()

        ctx.strokeStyle = RED
        ctx.lineWidth = Math.max(3.5, w / 155)
        ctx.beginPath()
        ctx.arc(pt.x, pt.y, r, startAng, endAng, anticlockwise)
        ctx.stroke()
        ctx.restore()

        const tipX = pt.x + Math.cos(endAng) * r
        const tipY = pt.y + Math.sin(endAng) * r
        const tangent = endAng + dir * (Math.PI / 2)
        const prev = { x: tipX - Math.cos(tangent) * 12, y: tipY - Math.sin(tangent) * 12 }
        drawArrow(ctx, prev, { x: tipX, y: tipY }, RED, w)
      }
      return {}
    }

    // 'finger-arc': automatic fingertip trajectory fallback for new words
    const drawTipTrack = (pts: { x: number; y: number }[]) => {
      if (pts.length < 2) return
      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = RED_GLOW
      ctx.lineWidth = Math.max(8, w / 72)
      ctx.beginPath()
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()

      ctx.strokeStyle = RED
      ctx.lineWidth = Math.max(3, w / 165)
      ctx.beginPath()
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()

      ctx.fillStyle = RED
      ctx.beginPath()
      ctx.arc(pts[0].x, pts[0].y, Math.max(4.5, w / 110), 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()

      const u = (nowMs % 1500) / 1500
      const chevSize = Math.max(7, w / 64)
      for (let k = 0; k < 2; k++) {
        const pos = ((u + k / 2) % 1) * (pts.length - 1)
        const idx = Math.min(pts.length - 2, Math.floor(pos))
        const frac = pos - idx
        const x = pts[idx].x + (pts[idx + 1].x - pts[idx].x) * frac
        const y = pts[idx].y + (pts[idx + 1].y - pts[idx].y) * frac
        const ang = Math.atan2(pts[idx + 1].y - pts[idx].y, pts[idx + 1].x - pts[idx].x)
        drawChevron(ctx, x, y, ang, chevSize, '#ffffff')
      }

      const prev = pts[pts.length - 2]
      const end = pts[pts.length - 1]
      if (Math.hypot(end.x - prev.x, end.y - prev.y) > 4) {
        drawArrow(ctx, prev, end, RED, w)
      }
    }

    const domTips = frames
      .map((f) => f.dominant_hand[12])
      .filter((p): p is [number, number] => !!p)
      .map((p) => clampToCanvas(projectWordPointToCamera(p, anchor, flipX), 24, 24, w, h))
    drawTipTrack(domTips)

    const othTips = frames
      .map((f) => f.other_hand?.[12])
      .filter((p): p is [number, number] => !!p)
      .map((p) => clampToCanvas(projectWordPointToCamera(p, anchor, flipX), 24, 24, w, h))
    if (othTips.length >= 2) {
      drawTipTrack(othTips)
    }
    return {}
  }

  return {}
}
