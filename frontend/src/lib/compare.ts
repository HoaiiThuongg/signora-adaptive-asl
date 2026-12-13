// Feedback cấp 2 - so sánh bàn tay người học với bàn tay mẫu theo 4 tham số ký hiệu.
// Số liệu độ lệch là đo thật (landmark-to-landmark sau chuẩn hóa); NHƯNG việc gán
// thành phần lỗi vẫn là mock (pickMockErrors) - thay bằng error detection của Tuyền sau.
import type { AttemptErrorPayload } from "../api/types";

export interface HandPoint {
  x: number;
  y: number;
  z: number;
}

export interface ComponentDeviations {
  handshape_pct: number; // max lệch khớp ngón, % kích thước tay
  orientation_deg: number; // góc lệch trục ngang lòng bàn tay (5→17), 0–180°
  location_pct: number; // lệch vị trí wrist, % kích thước tay
  movement_pct: number | null; // lệch quỹ đạo cổ tay (V2); null khi không so được
}

export interface DeviationOpts {
  userWristPath?: [number, number][];
  refWristPath?: [number, number][];
}

// Dịch wrist về gốc, chia cho kích thước bàn tay (max khoảng cách từ wrist).
export function normalizeHand(pts: HandPoint[]): HandPoint[] {
  const w = pts[0];
  let size = 0;
  for (const p of pts) size = Math.max(size, Math.hypot(p.x - w.x, p.y - w.y));
  if (size === 0) size = 1;
  return pts.map((p) => ({
    x: (p.x - w.x) / size,
    y: (p.y - w.y) / size,
    z: (p.z - w.z) / size,
  }));
}

function dist3(a: HandPoint, b: HandPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

// Nội suy tuyến tính path thành n điểm equally-spaced theo chiều dài cung.
function resample(path: [number, number][], n: number): [number, number][] {
  if (path.length === n) return path.slice();
  const segLen: number[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const d = Math.hypot(
      path[i][0] - path[i - 1][0],
      path[i][1] - path[i - 1][1],
    );
    segLen.push(d);
    total += d;
  }
  if (total === 0)
    return Array.from(
      { length: n },
      () => ({ ...path[0] }) as [number, number],
    );
  const out: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    let acc = 0;
    let i = 0;
    while (i < segLen.length - 1 && acc + segLen[i] < target) {
      acc += segLen[i];
      i++;
    }
    const t = segLen[i] === 0 ? 0 : (target - acc) / segLen[i];
    out.push([
      path[i][0] + (path[i + 1][0] - path[i][0]) * t,
      path[i][1] + (path[i + 1][1] - path[i][1]) * t,
    ]);
  }
  return out;
}

function pathDeviationPct(
  user: [number, number][],
  ref: [number, number][],
): number {
  if (user.length < 2 || ref.length < 2) return 0;
  const u = resample(user, Math.max(user.length, ref.length));
  const r = resample(ref, u.length);
  // Căn đầu 2 path trùng nhau để chỉ so HÌNH DẠNG quỹ đạo, không so điểm xuất phát
  const dx0 = u[0][0] - r[0][0];
  const dy0 = u[0][1] - r[0][1];
  let sum = 0;
  for (let i = 0; i < u.length; i++) {
    sum += Math.hypot(u[i][0] - r[i][0] - dx0, u[i][1] - r[i][1] - dy0);
  }
  return (sum / u.length) * 100;
}

export function computeDeviations(
  user: HandPoint[],
  ref: HandPoint[],
  opts?: DeviationOpts,
): ComponentDeviations {
  const u = normalizeHand(user);
  const r = normalizeHand(ref);

  let handshape = 0;
  for (let i = 2; i < Math.min(u.length, r.length); i++) {
    handshape = Math.max(handshape, dist3(u[i], r[i]));
  }

  // Trục ngang lòng bàn tay: khớp gốc ngón trỏ (5) → khớp gốc ngón út (17)
  const palmAxis = (h: HandPoint[]) => ({
    x: h[17].x - h[5].x,
    y: h[17].y - h[5].y,
  });
  const au = palmAxis(u);
  const ar = palmAxis(r);
  const angU = Math.atan2(au.y, au.x);
  const angR = Math.atan2(ar.y, ar.x);
  let diff = Math.abs(angU - angR) * (180 / Math.PI);
  if (diff > 180) diff = 360 - diff;

  // Location đo trên TỌA ĐỘ GỐC (vị trí trong khung) chia kích thước tay -
  // chuẩn hóa về wrist-origin sẽ xoá sạch thông tin vị trí.
  const sizeU =
    Math.max(
      ...user.map((p) => Math.hypot(p.x - user[0].x, p.y - user[0].y)),
    ) || 1;
  const location =
    Math.hypot(user[0].x - ref[0].x, user[0].y - ref[0].y) / sizeU;

  const movement =
    opts?.userWristPath && opts?.refWristPath
      ? pathDeviationPct(opts.userWristPath, opts.refWristPath)
      : null;

  return {
    handshape_pct: handshape * 100,
    orientation_deg: diff,
    location_pct: location * 100,
    movement_pct: movement,
  };
}

// MOCK ngưỡng gán lỗi - khi Tuyền bàn giao error detection thật thì thay hàm này,
// UI không đổi. Đơn vị: % kích thước tay (pct) và độ (deg). LOCATION_PCT cao vì
// vị trí ref (0.5, 0.9) sát mép dưới khung - chỉnh lại sau khi xem số thật trên trình duyệt.
const MOCK_THRESHOLDS = {
  HANDSHAPE_PCT: 15,
  ORIENTATION_DEG: 25,
  LOCATION_PCT: 30,
  MOVEMENT_PCT: 20,
};
const SECOND_RATIO = 0.6; // thành phần thứ 2 >= 60% top-1 → medium, nhỏ hơn → bỏ

export function pickMockErrors(
  itemType: "static" | "dynamic",
  dev: ComponentDeviations,
): AttemptErrorPayload[] {
  const measured: {
    type: AttemptErrorPayload["type"];
    value: number;
    text: string;
  }[] = [
    {
      type: "handshape",
      value: dev.handshape_pct,
      text: `hình tay lệch ~${Math.round(dev.handshape_pct)}% kích thước tay`,
    },
    {
      type: "orientation",
      value: dev.orientation_deg,
      text: `lòng bàn tay lệch ~${Math.round(dev.orientation_deg)}°`,
    },
    {
      type: "location",
      value: dev.location_pct,
      text: `vị trí tay lệch ~${Math.round(dev.location_pct)}% kích thước tay`,
    },
  ];
  if (itemType === "dynamic" && dev.movement_pct !== null) {
    measured.push({
      type: "movement",
      value: dev.movement_pct,
      text: `quỹ đạo lệch ~${Math.round(dev.movement_pct)}%`,
    });
  }

  const limits: Record<string, number> = {
    handshape: MOCK_THRESHOLDS.HANDSHAPE_PCT,
    orientation: MOCK_THRESHOLDS.ORIENTATION_DEG,
    location: MOCK_THRESHOLDS.LOCATION_PCT,
    movement: MOCK_THRESHOLDS.MOVEMENT_PCT,
  };
  // Sort giảm dần theo giá trị đo; tie-break theo thứ tự cố định trong mảng `measured` (stable sort)
  const ranked = measured
    .map((m, i) => ({ ...m, i }))
    .sort((a, b) => b.value - a.value || a.i - b.i);

  // Gộp lỗi: vượt ngưỡng riêng HOẶC ≥ 60% giá trị top-1; luôn giữ top-1
  // (classifier nói SAI → phải có ≥ 1 lỗi). Tối đa 2 thành phần.
  const chosen = new Map<string, (typeof ranked)[number]>();
  for (const m of ranked) if (m.value >= limits[m.type]) chosen.set(m.type, m);
  for (const m of ranked)
    if (m.value >= SECOND_RATIO * ranked[0].value) chosen.set(m.type, m);
  chosen.set(ranked[0].type, ranked[0]);

  const list = [...chosen.values()]
    .sort((a, b) => b.value - a.value || a.i - b.i)
    .slice(0, 2);
  return list.map((m, i) => ({
    type: m.type,
    severity: i === 0 ? ("high" as const) : ("medium" as const),
    details: m.text,
  }));
}
