import { HAND_CONNECTIONS } from './vision'

// Trạng thái đúng/sai của từng khớp để tô màu ở Cấp 2 (cả "Tay bạn" lẫn "Tay mẫu"):
// xanh lá = đang đúng, đỏ = cần sửa. Lòng bàn tay đỏ khi sai hướng, cổ tay đỏ khi sai vị trí.
export const OK_COLOR = '#22C55E'
export const BAD_COLOR = '#EF4444'

export interface JointStatus {
  wrong: Set<number> // khớp ngón cần sửa (0..20)
  palmWrong: boolean // hướng lòng bàn tay sai
  wristWrong: boolean // vị trí tay sai
}

const FINGER_JOINTS = Array.from({ length: 20 }, (_, i) => i + 1)

export function jointStatus(
  highlight: number[],
  errorTypes: ('handshape' | 'orientation' | 'location' | 'movement')[],
): JointStatus {
  const has = (t: string) => errorTypes.includes(t as never)
  const wrong = new Set(highlight.filter((i) => i > 0))
  // Sai hình tay nhưng AI không chỉ được ngón nào: coi cả các ngón là cần sửa.
  if (has('handshape') && wrong.size === 0) FINGER_JOINTS.forEach((i) => wrong.add(i))
  return { wrong, palmWrong: has('orientation'), wristWrong: has('location') }
}

// Vẽ khung xương có tô màu đúng/sai. pts: toạ độ pixel trên canvas; unit: hệ số cỡ nét (≈ cạnh canvas / 512).
export function drawJointHand(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  status: JointStatus,
  unit: number,
) {
  const colorOf = (i: number) => (i === 0 ? (status.wristWrong ? BAD_COLOR : OK_COLOR) : status.wrong.has(i) ? BAD_COLOR : OK_COLOR)
  // Lòng bàn tay: vùng tô mờ + viền, đỏ khi sai hướng.
  const palm = [0, 1, 5, 9, 13, 17]
  ctx.beginPath()
  palm.forEach((i, k) => (k ? ctx.lineTo(pts[i].x, pts[i].y) : ctx.moveTo(pts[i].x, pts[i].y)))
  ctx.closePath()
  ctx.fillStyle = status.palmWrong ? 'rgba(239, 68, 68, 0.28)' : 'rgba(34, 197, 94, 0.16)'
  ctx.fill()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  // Xương: đỏ nếu một trong hai đầu khớp sai.
  for (const [a, b] of HAND_CONNECTIONS) {
    const bad = (a !== 0 && status.wrong.has(a)) || (b !== 0 && status.wrong.has(b))
    const palmEdge = palm.includes(a) && palm.includes(b)
    ctx.lineWidth = (bad ? 6 : 4) * unit
    ctx.strokeStyle = bad ? BAD_COLOR : palmEdge && status.palmWrong ? BAD_COLOR : OK_COLOR
    ctx.beginPath()
    ctx.moveTo(pts[a].x, pts[a].y)
    ctx.lineTo(pts[b].x, pts[b].y)
    ctx.stroke()
  }
  // Khớp: chấm có viền trắng cho nổi trên ảnh.
  for (let i = 0; i < 21; i++) {
    const bad = colorOf(i) === BAD_COLOR
    ctx.beginPath()
    ctx.arc(pts[i].x, pts[i].y, (bad ? 7 : 5) * unit, 0, Math.PI * 2)
    ctx.fillStyle = colorOf(i)
    ctx.fill()
    ctx.lineWidth = 1.5 * unit
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
  }
}
