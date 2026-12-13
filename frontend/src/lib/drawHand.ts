// Vẽ skeleton bàn tay / quỹ đạo lên canvas - dùng chung ComparePanel (cấp 2) và Level3Guide (cấp 3).
// Mọi thứ vẽ áp phép lật gương px = (1-x)*w để nhất quán với khung camera gương.
import { HAND_CONNECTIONS } from "./vision";
import type { HandPoint } from "./compare";

export const SEV_COLOR: Record<"low" | "medium" | "high", string> = {
  high: "#EF4444",
  medium: "#F59E0B",
  low: "#FACC15",
};

export interface Highlights {
  color?: string; // màu severity của thành phần được đánh dấu
  jointDots?: boolean; // handshape: tô đậm khớp ngón
  orientationArrow?: boolean; // mũi tên cong tại lòng bàn tay
  locationRingAnchor?: HandPoint | null; // vòng vị trí chuẩn - neo tại wrist MẪU, đè lên khung BẠN
}

export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  points: HandPoint[],
  stroke: string,
  highlights: Highlights,
) {
  const px = (p: { x: number; y: number }) => ({
    x: (1 - p.x) * w,
    y: p.y * h,
  }); // lật gương như camera
  ctx.lineWidth = Math.max(2.5, w / 220);
  ctx.strokeStyle = stroke;
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    const pa = px(points[a]);
    const pb = px(points[b]);
    ctx.moveTo(pa.x, pa.y);
    ctx.lineTo(pb.x, pb.y);
  }
  ctx.stroke();
  const r = Math.max(3, w / 150);
  ctx.fillStyle = stroke;
  for (const p of points) {
    const q = px(p);
    ctx.beginPath();
    ctx.arc(q.x, q.y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const c = highlights.color ?? SEV_COLOR.high;
  if (highlights.jointDots) {
    const jr = Math.max(5, w / 48);
    ctx.fillStyle = c;
    for (let i = 2; i < points.length; i++) {
      const q = px(points[i]);
      ctx.beginPath();
      ctx.arc(q.x, q.y, jr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (highlights.orientationArrow) {
    // Cung xoay quanh tâm lòng bàn tay (trung điểm 0-5-17) + đầu mũi tên
    const cx = (px(points[0]).x + px(points[5]).x + px(points[17]).x) / 3;
    const cy = (px(points[0]).y + px(points[5]).y + px(points[17]).y) / 3;
    const rad = Math.max(w / 5.5, 26);
    ctx.strokeStyle = c;
    ctx.lineWidth = Math.max(3, w / 130);
    ctx.beginPath();
    ctx.arc(cx, cy, rad, -0.35 * Math.PI, 0.75 * Math.PI);
    ctx.stroke();
    const headA = 0.75 * Math.PI;
    const hx = cx + rad * Math.cos(headA);
    const hy = cy + rad * Math.sin(headA);
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.moveTo(
      hx + (Math.cos(headA + Math.PI) * w) / 22,
      hy + (Math.sin(headA + Math.PI) * w) / 22,
    );
    ctx.lineTo(
      hx + (Math.cos(headA + Math.PI / 2) * w) / 30,
      hy + (Math.sin(headA + Math.PI / 2) * w) / 30,
    );
    ctx.lineTo(
      hx + (Math.cos(headA - Math.PI / 2) * w) / 30,
      hy + (Math.sin(headA - Math.PI / 2) * w) / 30,
    );
    ctx.closePath();
    ctx.fill();
  }
  if (highlights.locationRingAnchor) {
    const q = px(highlights.locationRingAnchor);
    ctx.strokeStyle = c;
    ctx.lineWidth = Math.max(3, w / 110);
    ctx.setLineDash([w / 30, w / 30]);
    ctx.beginPath();
    ctx.arc(q.x, q.y, w / 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function drawPath(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  path: [number, number][],
  color: string,
  dashed: boolean,
) {
  if (path.length < 2) return;
  const px = (p: [number, number]) => ({ x: (1 - p[0]) * w, y: p[1] * h });
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, w / 130);
  if (dashed) ctx.setLineDash([w / 26, w / 20]);
  ctx.beginPath();
  path.forEach((p, i) => {
    const q = px(p);
    if (i === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  ctx.stroke();
  ctx.setLineDash([]);
  // Mũi tên chỉ hướng đi tại cuối path
  const a = px(path[path.length - 2]);
  const b = px(path[path.length - 1]);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(
    b.x - (Math.cos(ang - 0.45) * w) / 22,
    b.y - (Math.sin(ang - 0.45) * w) / 22,
  );
  ctx.lineTo(
    b.x - (Math.cos(ang + 0.45) * w) / 22,
    b.y - (Math.sin(ang + 0.45) * w) / 22,
  );
  ctx.closePath();
  ctx.fill();
}
