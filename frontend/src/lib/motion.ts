// Đo chuyển động giữa hai khung để bắt đầu/kết thúc một lượt ký hiệu động.
//
// Mặc định đo ở cổ tay + gốc 4 ngón (cả bàn tay di chuyển). Chữ J chỉ có NGÓN ÚT vẽ, lòng bàn
// tay gần như đứng yên -> đo ở đầu ngón út, và chỉ coi là xong khi đầu ngón út đứng yên hẳn.
// Chữ Z tương tự với đầu ngón trỏ.

export const PINKY_TIP = 20;
export const INDEX_TIP = 8;
const PALM_ANCHORS = [0, 5, 9, 13, 17];

// Đầu ngón vẽ nét của chữ động (J: ngón út, Z: ngón trỏ); null nếu chữ không vẽ nét.
export function traceTip(label: string): number | null {
  const L = label.toUpperCase();
  return L === "J" ? PINKY_TIP : L === "Z" ? INDEX_TIP : null;
}

export function motionPoints(label: string): number[] {
  const tip = traceTip(label);
  return tip === null ? PALM_ANCHORS : [tip];
}

export function landmarkMotion(
  previous: { x: number; y: number }[] | null | undefined,
  current: { x: number; y: number }[] | null | undefined,
  points: number[],
): number {
  if (!previous || !current || points.length === 0) return 0;
  let total = 0;
  for (const i of points)
    total += Math.hypot(
      current[i].x - previous[i].x,
      current[i].y - previous[i].y,
    );
  return total / points.length;
}

export interface StopRule {
  startThreshold: number; // chuyển động tối thiểu để BẮT ĐẦU một lượt
  stillThreshold: number; // dưới mức này mới coi là đứng yên
  idleMs: number; // đứng yên liên tục bao lâu thì kết thúc lượt
}

// J/Z: đầu ngón vẽ rung nhẹ cũng không được tính là "còn đang vẽ" quá lâu, nhưng phải đứng yên
// hẳn (ngưỡng thấp, chờ lâu hơn) thì mới chốt lượt - tránh cắt ngang giữa nét móc.
export function stopRule(label: string): StopRule {
  if (traceTip(label) !== null)
    return { startThreshold: 0.012, stillThreshold: 0.006, idleMs: 800 };
  return { startThreshold: 0.012, stillThreshold: 0.012, idleMs: 650 };
}
