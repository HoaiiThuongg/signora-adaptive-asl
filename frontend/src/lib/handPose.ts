import { signPhotoLandmarks, stepPoseLabel } from './signPhotos'

// Tư thế tay 2D (21 điểm) lấy từ ảnh tay mẫu, chuẩn hoá: cổ tay ở gốc, khoảng cách
// cổ tay -> gốc ngón giữa = 1. Dùng làm khung hình chính cho hoạt ảnh Cấp 3.
export type Pose = [number, number][]

export function normalizePose(lm: [number, number][]): Pose {
  const [wx, wy] = lm[0]
  const s = Math.hypot(lm[9][0] - wx, lm[9][1] - wy) || 1
  return lm.map(([x, y]) => [(x - wx) / s, (y - wy) / s])
}

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const k = Math.min(1, Math.max(0, t))
  // Dạng a·(1−k) + b·k: đúng tuyệt đối ở hai đầu (k = 0 / 1), không lệch do làm tròn.
  return a.map(([x, y], i) => [x * (1 - k) + b[i][0] * k, y * (1 - k) + b[i][1] * k])
}

export function poseOf(label: string): Pose | null {
  const lm = signPhotoLandmarks(label)
  return lm ? normalizePose(lm) : null
}

// Ngón cái nằm DƯỚI các ngón khác: vẽ ngón cái trước để các ngón đè lên.
export const THUMB_UNDER = new Set(['M', 'N', 'T', 'E'])

// Tư thế đích của từng bước (bước 0 bắt đầu từ tay mở B). null nếu chữ không có ảnh mẫu.
export function poseKeyframes(label: string, nSteps: number, firstStep: string | undefined): Pose[] | null {
  const frames: Pose[] = []
  for (let i = 0; i < nSteps; i++) {
    const p = poseOf(stepPoseLabel(label, i, firstStep))
    if (!p) return null
    frames.push(p)
  }
  return frames
}

// Mỗi bước: chuyển động trong MORPH_PART đầu rồi đứng yên cho người học làm theo.
export const MORPH_PART = 0.62

export function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

// Tư thế tại bước `step`, tiến độ trong bước t (0..1): đi từ tư thế bước trước (bước 0: tay mở).
export function poseAt(frames: Pose[], open: Pose, step: number, t: number): Pose {
  const from = step === 0 ? open : frames[step - 1]
  return lerpPose(from, frames[step], easeInOut(Math.min(1, t / MORPH_PART)))
}

// ---- Chuyển động của chữ cái động (Cấp 3) ----
// Đường đi của đầu ngón (đơn vị = chiều dài lòng bàn tay, y hướng xuống), theo ảnh mẫu tay
// phải nhìn từ trước: phía ngón cái là +x. Cả bàn tay dịch theo đường này. Lật theo tay người
// học được xử lý chung lúc vẽ (flipReferenceFor), như tư thế tay.
export interface LetterMotion {
  tip: number // landmark vẽ nét (J: đầu ngón út, Z: đầu ngón trỏ)
  path: [number, number][]
  upright?: boolean // nét luôn hiện xuôi chiều, không lật theo tay người học (Z)
}

export function letterMotion(label: string): LetterMotion | null {
  if (label.toUpperCase() === 'J') {
    // Kéo thẳng xuống rồi móc cong về phía ngón cái, đầu móc vòng lên.
    return {
      tip: 20,
      path: [
        [0, 0],
        [0, 0.55],
        [0.02, 1.05],
        [0.15, 1.42],
        [0.42, 1.6],
        [0.7, 1.48],
        [0.82, 1.18],
      ],
    }
  }
  if (label.toUpperCase() === 'Z') {
    // Đầu ngón trỏ vẽ 3 nét theo chiều người đối diện đọc được: ngang sang phải, chéo xuống
    // trái, ngang sang phải.
    return {
      tip: 8,
      upright: true,
      path: [
        [0, 0],
        [0.95, 0],
        [0, 0.9],
        [0.95, 0.9],
      ],
    }
  }
  return null
}

// Điểm trên đường ở tiến độ u (0..1), nội suy theo độ dài cung (đi đều tốc độ).
export function motionOffsetAt(path: [number, number][], u: number): [number, number] {
  const k = Math.min(1, Math.max(0, u))
  const seg = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]))
  const total = seg.reduce((a, b) => a + b, 0)
  if (total === 0 || k === 0) return [path[0][0], path[0][1]]
  if (k === 1) return [path[path.length - 1][0], path[path.length - 1][1]] // đúng điểm cuối, không sai số
  let d = k * total
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i] || i === seg.length - 1) {
      const f = seg[i] ? Math.min(1, d / seg[i]) : 0
      const a = path[i], b = path[i + 1]
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]
    }
    d -= seg[i]
  }
  return [path[path.length - 1][0], path[path.length - 1][1]]
}
