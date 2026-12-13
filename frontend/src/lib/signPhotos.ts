import { SIGN_PHOTO_LANDMARKS } from '../data/signPhotoLandmarks'

// Ảnh tay thật cho 26 chữ cái (public/images/signs/<chữ>.jpg) và khung xương MediaPipe của
// từng ảnh. Dùng ở Cấp 2 (bảng so sánh tay) và Cấp 3 (hướng dẫn từng bước).

export function signPhoto(label: string): string | null {
  const L = label.toUpperCase()
  return /^[A-Z]$/.test(L) ? `/images/signs/${L}.jpg` : null
}

export function signPhotoLandmarks(label: string): [number, number][] | null {
  return SIGN_PHOTO_LANDMARKS[label.toUpperCase()] ?? null
}

// Chữ nắm tay: khung xương các ngón chồng lên nhau nên vẽ riêng khung xương không đọc được.
export const FIST_LETTERS = new Set(['A', 'E', 'M', 'N', 'S', 'T'])

const THUMB = [1, 2, 3, 4]
const INDEX = [5, 6, 7, 8]
const MIDDLE = [9, 10, 11, 12]
const RING = [13, 14, 15, 16]
const THUMB_TIP = [3, 4]

// Phần tay cần chú ý ở từng bước của các bước cố định (khớp SIGN_STEPS bên AI).
const STEP_FOCUS: Record<string, number[][]> = {
  M: [[], [...THUMB, ...INDEX, ...MIDDLE, ...RING], THUMB_TIP, []],
  N: [[], [...THUMB, ...INDEX, ...MIDDLE], THUMB_TIP, []],
}

// Điểm cần tô ở bước `step`: bảng cố định nếu có (đủ số bước), không thì bước đầu xem cả
// bàn tay, các bước sau tô các ngón AI bảo sửa.
export function stepFocus(label: string, step: number, nSteps: number, aiHighlight: number[]): number[] {
  const fixed = STEP_FOCUS[label.toUpperCase()]
  if (fixed && fixed.length === nSteps) return fixed[step] ?? []
  return step === 0 ? [] : aiHighlight
}

// Tư thế tay đích của từng bước: chữ nắm tay bắt đầu bằng bước "Nắm tay lại" thì bước đầu
// là nắm tay (S), các bước sau là chữ mục tiêu.
export function stepPoseLabel(label: string, step: number, firstStep: string | undefined): string {
  const L = label.toUpperCase()
  // J: tạo hình chữ I (chỉ duỗi ngón út) rồi mới vẽ nét J -> tư thế tay là chữ I.
  if (L === 'J') return 'I'
  // Z: chỉ duỗi ngón trỏ, các ngón khác nắm lại (AI cũng kiểm tra hình tay D cho Z).
  if (L === 'Z') return 'D'
  if (step === 0 && L !== 'S' && FIST_LETTERS.has(L) && /^nắm tay/i.test(firstStep ?? '')) return 'S'
  return L
}
