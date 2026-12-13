import type { ErrorType, FeedbackMode, FeedbackPayload } from "../api/types";

// Quy tắc leo thang khớp với module AI (feedback_adaptation.py, đã chốt 29/11):
// sai cùng loại 3 lần liên tiếp → cấp 2, 6 lần → cấp 3 (đường mock; dùng AI thì
// cấp do AI trả về từ history).
export function computeAdaptiveLevel(consecutiveSameError: number): 1 | 2 | 3 {
  if (consecutiveSameError >= 6) return 3;
  if (consecutiveSameError >= 3) return 2;
  return 1;
}

const LEVEL1_HINT: Record<ErrorType, (sign: string) => string> = {
  handshape: (s) =>
    `Gần được rồi! Hình bàn tay chưa giống chữ ${s}. Xem lại các ngón nhé.`,
  orientation: (s) =>
    `Gần được rồi! Xoay lòng bàn tay giống mẫu chữ ${s} nhé.`,
  location: (s) =>
    `Gần được rồi! Đưa tay lên trước ngực giống mẫu chữ ${s} nhé.`,
  movement: (s) =>
    `Gần được rồi! Làm hết động tác chữ ${s} từ đầu đến cuối nhé.`,
};

const LEVEL2_HINT: Record<ErrorType, (sign: string) => string> = {
  handshape: (s) =>
    `Hình tay chữ ${s} chưa giống lắm. So từng ngón với tay mẫu nhé!`,
  orientation: (s) =>
    `Lòng bàn tay chữ ${s} chưa đúng hướng. Xoay theo mũi tên nhé!`,
  location: (s) =>
    `Tay chữ ${s} chưa đúng chỗ. Đưa tay vào vòng tròn nhé!`,
  movement: (s) =>
    `Động tác chữ ${s} còn thiếu. Đi theo vệt sáng nhé!`,
};

const LEVEL3_HINT: Record<ErrorType, (sign: string) => string> = {
  handshape: () => "Làm theo tay mẫu trên màn hình từng ngón một nhé.",
  orientation: () => "Xoay tay theo tay mẫu trên màn hình nhé.",
  location: () => "Đặt tay đúng chỗ như tay mẫu nhé.",
  movement: () => "Làm theo tay mẫu từng bước nhé.",
};

export const FIXED_MESSAGE = "Chưa đúng lắm, thử lại nhé!";

export function buildFeedback(
  mode: FeedbackMode,
  level: 1 | 2 | 3 | null,
  errors: ErrorType[],
  signLabel: string,
): FeedbackPayload {
  if (mode === "fixed" || level === null || errors.length === 0) {
    return {
      mode,
      level: null,
      message: FIXED_MESSAGE,
      priority_errors: [],
      suggested_action: "Thử lại nhé!",
    };
  }
  const priority = errors[0];
  const hint =
    level === 1
      ? LEVEL1_HINT[priority](signLabel)
      : level === 2
        ? LEVEL2_HINT[priority](signLabel)
        : LEVEL3_HINT[priority](signLabel);
  return {
    mode,
    level,
    message: hint,
    priority_errors: errors,
    suggested_action:
      level === 3
        ? "Làm theo tay mẫu nhé."
        : "Sửa theo gợi ý rồi thử lại nhé.",
  };
}

// Mock error analysis: chọn tham số sai khi prediction không khớp mục tiêu.
// Bản chính thức sẽ do Tuyền cung cấp (so sánh predicted vs reference theo 4 tham số).
export function pickMockErrorType(
  signLabel: string,
  itemType: "static" | "dynamic",
): ErrorType {
  const seed = signLabel.charCodeAt(0) + signLabel.length;
  const t = Date.now() / 1000 + seed;
  if (itemType === "static") {
    return t % 2 < 1 ? "handshape" : "orientation";
  }
  return t % 3 < 1 ? "movement" : t % 3 < 2 ? "location" : "handshape";
}
