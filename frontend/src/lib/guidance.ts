// Feedback cấp 3 - text hướng dẫn từng bước/giai đoạn + hint sửa lỗi rule-based.
// Không LLM: toàn bộ nội dung sinh từ quy tắc + số đo độ lệch thật (ComponentDeviations).
// Khi Tuyền bàn giao error detection thật, buildFixHints nhận errors thật - chữ ký không đổi.
import type { AttemptErrorPayload, LessonItem } from "../api/types";
import {
  normalizeHand,
  type ComponentDeviations,
  type HandPoint,
} from "./compare";
import {
  getReferenceHand,
  getShapeCurl,
  type Curl,
} from "../data/referenceHands";

export interface FixHintsInput {
  errors: AttemptErrorPayload[];
  deviations: ComponentDeviations;
  userLandmarks: HandPoint[] | null;
  item: Pick<LessonItem, "sign_label" | "item_type" | "steps">;
}

const FINGER_NAMES = [
  "ngón cái",
  "ngón trỏ",
  "ngón giữa",
  "ngón áp út",
  "ngón út",
];
const FINGER_JOINTS: [number, number][] = [
  [1, 4], // thumb
  [5, 8], // index
  [9, 12], // middle
  [13, 16], // ring
  [17, 20], // pinky
];

// Ngón lệch nhất giữa tay người học và tay mẫu (so sau chuẩn hóa kích thước tay).
export function worstFingerName(user: HandPoint[], signLabel: string): string {
  const ref = getReferenceHand(signLabel).points;
  const u = normalizeHand(user);
  const r = normalizeHand(ref);
  let worst = 0;
  let worstIdx = 0;
  FINGER_JOINTS.forEach(([from, to], f) => {
    let max = 0;
    for (let i = from; i <= to; i++) {
      max = Math.max(
        max,
        Math.hypot(u[i].x - r[i].x, u[i].y - r[i].y, u[i].z - r[i].z),
      );
    }
    if (max > worst) {
      worst = max;
      worstIdx = f;
    }
  });
  return FINGER_NAMES[worstIdx];
}

// Tối đa 2 câu, severity high trước; static không sinh hint movement.
export function buildFixHints(input: FixHintsInput): string[] {
  const { errors, userLandmarks, item } = input;
  const sevRank: Record<AttemptErrorPayload["severity"], number> = {
    high: 0,
    medium: 1,
    low: 2,
  };
  const ranked = [...errors].sort(
    (a, b) => sevRank[a.severity] - sevRank[b.severity],
  );

  const hints: string[] = [];
  for (const e of ranked) {
    if (hints.length >= 2) break;
    switch (e.type) {
      case "handshape": {
        if (userLandmarks) {
          const finger = worstFingerName(userLandmarks, item.sign_label);
          hints.push(
            `${finger.charAt(0).toUpperCase()}${finger.slice(1)} chưa giống - gập/duỗi như tay mẫu nhé`,
          );
        } else {
          hints.push(
            "Hình bàn tay chưa giống mẫu - so từng ngón với tay mẫu nhé",
          );
        }
        break;
      }
      case "orientation":
        hints.push("Xoay lòng bàn tay giống tay mẫu nhé");
        break;
      case "location": {
        const locStep = item.steps.find((s) => s.param === "location");
        hints.push(
          `Đưa tay về chỗ giống tay mẫu${locStep ? `: ${locStep.text.charAt(0).toLowerCase()}${locStep.text.slice(1)}` : " nhé"}`,
        );
        break;
      }
      case "movement":
        if (item.item_type === "dynamic") {
          hints.push(
            "Đi theo đường đi của tay mẫu: bắt đầu → di chuyển → dừng lại",
          );
        }
        break;
    }
  }
  return hints;
}

// Bảng text bước 2 theo hình tay (mock - cố định cho 6 shape)
const SHAPE_STEP2: Record<string, string> = {
  B: "Duỗi thẳng 4 ngón, khép sát, ngón cái gập vào lòng bàn tay",
  A: "Gập 4 ngón thành nắm đấm, ngón cái áp bên hông",
  C: "Cong cả bàn tay thành hình chữ C",
  D: "Duỗi ngón trỏ, 3 ngón còn lại chạm ngón cái",
  E: "Gập 4 ngón xuống chạm nhẹ ngón cái",
  U: "Duỗi ngón trỏ và ngón giữa, khép lại",
};

export function v1StepTexts(signLabel: string): string[] {
  const curl = getShapeCurl(signLabel);
  const step2 = (curl ? findShapeText(curl) : null) ?? SHAPE_STEP2.B;
  return [
    "Mở bàn tay thẳng, các ngón duỗi",
    step2,
    "Giữ nguyên tư thế - đó là mẫu chuẩn",
  ];
}

function findShapeText(curl: Curl): string | null {
  // So curl với các shape quen thuộc để chọn text đúng (mock - bảng SHAPE_STEP2)
  const entries: [string, Curl][] = [
    ["B", [0, 0, 0, 0, 0]],
    ["A", [0.15, 1, 1, 1, 1]],
    ["C", [0.45, 0.45, 0.45, 0.45, 0.45]],
    ["D", [0.9, 0, 1, 1, 1]],
    ["E", [1, 0.75, 0.8, 0.8, 0.75]],
    ["U", [0.9, 0, 0.05, 1, 1]],
  ];
  for (const [name, ref] of entries) {
    if (ref.every((v, i) => Math.abs(v - curl[i]) < 1e-6))
      return SHAPE_STEP2[name];
  }
  return null;
}

export function v2StageTexts(
  item: Pick<LessonItem, "item_type" | "steps">,
): string[] {
  const moveStep = item.steps.find((s) => s.param === "movement");
  return [
    "Bắt đầu: đặt tay ở điểm xuất phát",
    moveStep
      ? `Chuyển động: ${moveStep.text.charAt(0).toLowerCase()}${moveStep.text.slice(1)}`
      : "Chuyển động: đi theo vệt sáng trên màn hình",
    "Kết thúc: dừng tay ở điểm cuối, giữ tư thế",
  ];
}

export function stageForProgress(t: number): 0 | 1 | 2 {
  return stepForProgress(t, 3) as 0 | 1 | 2;
}

// Bước đang chạy trong một vòng hoạt ảnh chia đều n bước (t trong [0,1)).
export function stepForProgress(t: number, n: number): number {
  if (n <= 1) return 0;
  const k = Math.min(1, Math.max(0, t));
  return Math.min(n - 1, Math.floor(k * n));
}

// Tay quá nhỏ hoặc sát mép khung thì máy khó nhận ra hình tay: nhắc trước khi sửa ngón.
// landmarks theo tỉ lệ khung (0..1). Ngưỡng: tay chiếm < 18% cạnh khung, hoặc điểm nào
// cách mép < 3%.
export const FRAMING_HINT = "Đưa tay lại gần camera, vào giữa khung nhé!";
export function framingHint(
  landmarks: { x: number; y: number }[] | null | undefined,
): string | null {
  if (!landmarks || landmarks.length === 0) return null;
  const xs = landmarks.map((p) => p.x);
  const ys = landmarks.map((p) => p.y);
  const size = Math.max(
    Math.max(...xs) - Math.min(...xs),
    Math.max(...ys) - Math.min(...ys),
  );
  const edge = Math.min(
    Math.min(...xs),
    Math.min(...ys),
    1 - Math.max(...xs),
    1 - Math.max(...ys),
  );
  return size < 0.18 || edge < 0.03 ? FRAMING_HINT : null;
}
