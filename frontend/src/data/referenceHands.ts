// MOCK - bàn tay mẫu sinh theo tham số thủ tục cho các ký hiệu seed.
// Thay bằng landmarks mẫu thật khi nhóm thu đủ qua S6 Collector / data mẫu của Chi.
import type { HandPoint } from "../lib/compare";

export interface ReferenceHand {
  points: HandPoint[];
  wrist_path: [number, number][] | null; // quỹ đạo cổ tay (V2 - dynamic), normalized 0–1
  is_fallback: boolean;
}

// curl 0 = ngón duỗi thẳng, 1 = cuộn hoàn toàn thành nắm đấm
export type Curl = [
  thumb: number,
  index: number,
  middle: number,
  ring: number,
  pinky: number,
];

const SHAPES: Record<string, Curl> = {
  B: [0, 0, 0, 0, 0], // tay phẳng, 4 ngón duỗi (HELLO, THANK YOU, PLEASE dùng B)
  A: [0.15, 1, 1, 1, 1], // nắm đấm, ngón cái áp bên hông (YES, SORRY)
  C: [0.45, 0.45, 0.45, 0.45, 0.45], // cong hình chữ C
  D: [0.9, 0, 1, 1, 1], // trỏ duỗi, 3 ngón chạm ngón cái
  E: [1, 0.75, 0.8, 0.8, 0.75], // 4 ngón gập xuống chạm ngón cái
  U: [0.9, 0, 0.05, 1, 1], // trỏ + giữa duỗi khép (NO)
};

// Geometry thống nhất với openHand() trong src/lib/compare.test.ts (21 điểm MediaPipe)
const WRIST: [number, number] = [0.5, 0.9];
const MCPS: [number, number][] = [
  [0.38, 0.5],
  [0.5, 0.47],
  [0.62, 0.5],
  [0.73, 0.55],
];
const FINGER_LENS: [number, number, number][] = [
  [0.12, 0.075, 0.055], // trỏ: MCP→PIP→DIP→TIP
  [0.13, 0.085, 0.06], // giữa
  [0.12, 0.08, 0.055], // áp út
  [0.095, 0.06, 0.045], // út
];
const THUMB_CMC: [number, number] = [0.22, 0.68];
const THUMB_LENS = [0.09, 0.08, 0.06];
const THUMB_BASE_ANGLE = Math.atan2(-0.23, -0.13); // hướng lên-trái khi duỗi

function makeHand(curl: Curl): HandPoint[] {
  const pts: HandPoint[] = [{ x: WRIST[0], y: WRIST[1], z: 0 }];
  // Ngón cái TRƯỚC (indices 1–4) - đúng thứ tự MediaPipe; ngón tay 5–20
  let tx = THUMB_CMC[0];
  let ty = THUMB_CMC[1];
  pts.push({ x: tx, y: ty, z: 0 });
  THUMB_LENS.forEach((l, k) => {
    const phi = THUMB_BASE_ANGLE + ((k + 1) / 3) * curl[0] * (Math.PI / 2);
    tx += l * Math.cos(phi);
    ty += l * Math.sin(phi);
    pts.push({ x: tx, y: ty, z: 0 });
  });
  MCPS.forEach(([mx, my], f) => {
    pts.push({ x: mx, y: my, z: 0 });
    const bend = curl[f + 1] * Math.PI;
    let px = mx;
    let py = my;
    FINGER_LENS[f].forEach((l, k) => {
      const phi = ((k + 1) / 3) * bend;
      px += l * Math.sin(phi);
      py -= l * Math.cos(phi);
      pts.push({ x: px, y: py, z: 0 });
    });
  });
  return pts;
}

function arc(
  from: [number, number],
  to: [number, number],
  n: number,
  bow = 0,
): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const x = from[0] + (to[0] - from[0]) * t;
    const y = from[1] + (to[1] - from[1]) * t;
    return [
      x + bow * Math.sin(Math.PI * t),
      y - bow * Math.sin(Math.PI * t),
    ] as [number, number];
  });
}

function circle(
  center: [number, number],
  r: number,
  n: number,
): [number, number][] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)] as [
      number,
      number,
    ];
  });
}

const OPEN_HAND = SHAPES.B;

const SIGNS: Record<
  string,
  { shape: keyof typeof SHAPES; path: [number, number][] | null }
> = {
  A: { shape: "A", path: null },
  B: { shape: "B", path: null },
  C: { shape: "C", path: null },
  D: { shape: "D", path: null },
  E: { shape: "E", path: null },
  HELLO: { shape: "B", path: arc([0.5, 0.2], [0.75, 0.35], 10, 0.04) }, // vung ra ngoài khỏi trán
  "THANK YOU": { shape: "B", path: arc([0.45, 0.3], [0.68, 0.45], 10, 0.03) }, // từ cằm ra trước, hơi xuống
  YES: { shape: "A", path: arc([0.5, 0.45], [0.5, 0.55], 9, 0) }, // gập cổ tay xuống rồi nâng
  NO: { shape: "U", path: arc([0.48, 0.5], [0.55, 0.48], 8, 0.02) }, // gập 2 ngón rồi mở
  PLEASE: { shape: "B", path: circle([0.5, 0.5], 0.06, 10) }, // xoay tròn trên ngực
  SORRY: { shape: "A", path: circle([0.5, 0.5], 0.05, 10) }, // xoay nắm đấm trên ngực
};

export const SIGN_LABELS = Object.keys(SIGNS);

export function getReferenceHand(signLabel: string): ReferenceHand {
  const sign = SIGNS[signLabel];
  if (!sign) {
    return { points: makeHand(OPEN_HAND), wrist_path: null, is_fallback: true };
  }
  return {
    points: makeHand(SHAPES[sign.shape]),
    wrist_path: sign.path,
    is_fallback: false,
  };
}

// --- Export phục vụ Feedback cấp 3 (animation hình tay) ---
// Curl target của ký hiệu (tra SIGNS → SHAPES); ký hiệu lạ → null (dùng tay mở)
export function getShapeCurl(signLabel: string): Curl | null {
  const shape = SIGNS[signLabel]?.shape;
  return shape ? (SHAPES[shape] as Curl) : null;
}

export const handAtCurl = makeHand;

// --- Khung xương mẫu thật của AI (visual.landmarks, Cấp 2) ---
// AI gửi 21 điểm khung GỐC (chưa lật gương), gốc tại cổ tay, đơn vị = 1 lòng bàn tay
// (cổ tay → gốc ngón giữa). Hàm dưới đưa về HandPoint normalized 0–1 như getReferenceHand
// để vẽ chung bằng drawSkeleton (vẫn lật x lúc vẽ).
export type AiSkeleton = number[][];

export function isAiSkeleton(s: unknown): s is AiSkeleton {
  return (
    Array.isArray(s) &&
    s.length === 21 &&
    s.every(
      (p) => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite),
    )
  );
}

// Fit một hoặc nhiều tập điểm (cùng hệ tọa độ) vào ô [margin, 1 - margin], giữ tỉ lệ,
// canh giữa theo bbox chung - dùng chung một phép biến đổi để morph giữa chúng không bị trượt.
function fitTogether(sets: number[][][], margin = 0.15): HandPoint[][] {
  const all = sets.flat();
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const s = (1 - 2 * margin) / span;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return sets.map((pts) =>
    pts.map(([x, y, z = 0]) => ({
      x: 0.5 + (x - cx) * s,
      y: 0.5 + (y - cy) * s,
      z: z * s,
    })),
  );
}

export function skeletonToHand(skeleton: AiSkeleton): HandPoint[] {
  return fitTogether([skeleton])[0];
}

// Cặp điểm đầu/cuối cho animation Cấp 3 với mẫu thật: tay mở (makeHand) đưa về cùng hệ
// với khung xương AI - gốc cổ tay, đơn vị lòng bàn tay, lật x (makeHand đặt ngón cái bên
// trái khung gốc, khung xương AI đặt bên phải), xoay cho trục cổ tay→gốc ngón giữa trùng nhau.
export function openToSkeletonPair(skeleton: AiSkeleton): {
  open: HandPoint[];
  target: HandPoint[];
} {
  const raw = makeHand(OPEN_HAND);
  const w = raw[0];
  const palm = Math.hypot(raw[9].x - w.x, raw[9].y - w.y) || 1;
  const open = raw.map((p) => [-(p.x - w.x) / palm, (p.y - w.y) / palm, 0]);
  const angOpen = Math.atan2(open[9][1], open[9][0]);
  const angSkel = Math.atan2(skeleton[9][1], skeleton[9][0]);
  const r = angSkel - angOpen;
  const cos = Math.cos(r),
    sin = Math.sin(r);
  const sk9 = Math.hypot(skeleton[9][0], skeleton[9][1]) || 1;
  const openAligned = open.map(([x, y]) => [
    (x * cos - y * sin) * sk9,
    (x * sin + y * cos) * sk9,
    0,
  ]);
  const [o, t] = fitTogether([openAligned, skeleton]);
  return { open: o, target: t };
}

export function lerpPoints(
  a: HandPoint[],
  b: HandPoint[],
  t: number,
): HandPoint[] {
  const k = Math.min(1, Math.max(0, t));
  return a.map((p, i) => ({
    x: p.x + (b[i].x - p.x) * k,
    y: p.y + (b[i].y - p.y) * k,
    z: p.z + (b[i].z - p.z) * k,
  }));
}

// Nội suy từng phần tử giữa 2 curl, clamp t về [0,1]
export function lerpCurl(a: Curl, b: Curl, t: number): Curl {
  const k = Math.min(1, Math.max(0, t));
  return a.map((v, i) => v + (b[i] - v) * k) as Curl;
}
