import { useEffect, useMemo, useRef, useState } from "react";
import {
  getReferenceHand,
  getShapeCurl,
  handAtCurl,
  isAiSkeleton,
  lerpCurl,
  lerpPoints,
  openToSkeletonPair,
  type AiSkeleton,
} from "../data/referenceHands";
import { stepForProgress, v1StepTexts, v2StageTexts } from "../lib/guidance";
import { stepFocus } from "../lib/signPhotos";
import { flipReferenceFor } from "../lib/vision";
import {
  easeInOut,
  letterMotion,
  motionOffsetAt,
  poseAt,
  poseKeyframes,
  poseOf,
  MORPH_PART,
  THUMB_UNDER,
  type Pose,
} from "../lib/handPose";
import { drawPath, drawSkeleton, SEV_COLOR } from "../lib/drawHand";
import {
  computeWordBounds,
  drawWordReferenceFrame,
  wordStepPlayback,
} from "../lib/drawWordSkeleton";
import type { ErrorType } from "../api/types";
import type { FeedbackItem, WordReferenceVisual } from "../api/ai";

// Banner cấp 3 đè lên camera (Feedback_generation.md): canvas animation tay mẫu (V1:
// morph curl từ tay mở → mẫu chuẩn; V2: chấm chạy quỹ đạo chia 3 giai đoạn) + text bước
// hiện tại + hint sửa lỗi. Dùng AI thì các bước/hint lấy từ aiFeedback (F4); đường mock
// giữ rule-based buildFixHints.
const OPEN_CURL: [number, number, number, number, number] = [0, 0, 0, 0, 0];
const CANVAS_SIZE = 220;
const V1_CYCLE_MS = 3600;
const V2_CYCLE_MS = 3000;
// Mỗi bước dừng đủ lâu để người học kịp làm theo (trước đây cả vòng chỉ 3,6 giây).
const STEP_MS = 4000;
const MOTION_STEP_MS = 5500; // chữ có chuyển động (J): thêm thời gian cho nét vẽ
const SKELETON_STEP_MS = 3000;
const REF_STROKE = "#8B7CF6";
const FOCUS_COLOR = "#F59E0B";
const POSE_SIZE = 512;
const BG = "#14101F"; // nền canvas: lòng ống ngón tô bằng màu nền -> chỉ còn đường viền
const OUTLINE = "rgba(237, 233, 254, 0.9)";
const BONE = "#8B7CF6";
const JOINT = "#F472B6";
const FINGERS: number[][] = [
  [1, 2, 3, 4], // ngón cái (nối từ cổ tay 0)
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];

// Khung xương 2D (xương + chấm khớp) có VIỀN BÀN TAY bao quanh, không tô da: mỗi ngón là một
// "ống" chỉ có viền, lòng ống tô màu nền nên ngón vẽ sau che ngón vẽ trước - nhìn ra ngón nào
// nằm trên/dưới (vd ngón cái nằm dưới các ngón ở chữ M). Ngón cần chú ý: viền + xương màu cam.
function drawCartoonHand(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  width: number,
  focus: Set<number>,
  thumbUnder: boolean,
  pulse: number,
) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const line = (path: number[], w: number, color: string) => {
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.beginPath();
    path.forEach((i, k) =>
      k ? ctx.lineTo(pts[i].x, pts[i].y) : ctx.moveTo(pts[i].x, pts[i].y),
    );
    ctx.stroke();
  };
  const joints = (idx: number[], hot: boolean) => {
    for (const i of idx) {
      ctx.fillStyle = hot ? FOCUS_COLOR : JOINT;
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, width * 0.16, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  // Lòng bàn tay: viền CONG bo tròn (có cổ tay) bao quanh các gốc ngón, như dáng tay thật.
  const dx = pts[9].x - pts[0].x,
    dy = pts[9].y - pts[0].y;
  const along = Math.hypot(dx, dy) || 1;
  const ux = dx / along,
    uy = dy / along; // hướng cổ tay -> gốc ngón giữa
  let px = -uy,
    py = ux; // vuông góc; quay về phía ngón cái
  if ((pts[1].x - pts[0].x) * px + (pts[1].y - pts[0].y) * py < 0) {
    px = -px;
    py = -py;
  }
  const across = Math.hypot(pts[17].x - pts[5].x, pts[17].y - pts[5].y);
  const half = across * 0.34; // nửa bề rộng cổ tay
  const back = width * 0.9; // cổ tay kéo xuống dưới gốc một chút
  const contour = [
    {
      x: pts[0].x + px * half - ux * back,
      y: pts[0].y + py * half - uy * back,
    }, // cổ tay phía ngón cái
    pts[1],
    pts[5],
    pts[9],
    pts[13],
    pts[17],
    {
      x: pts[0].x - px * half - ux * back,
      y: pts[0].y - py * half - uy * back,
    }, // cổ tay phía ngón út
  ];
  // Nới ra ngoài nửa bề ngang ống ngón để viền bao trọn xương, khớp với viền các ngón.
  const cx0 = contour.reduce((v, q) => v + q.x, 0) / contour.length;
  const cy0 = contour.reduce((v, q) => v + q.y, 0) / contour.length;
  const outer = contour.map((q) => {
    const d = Math.hypot(q.x - cx0, q.y - cy0) || 1;
    return {
      x: q.x + ((q.x - cx0) / d) * width * 0.5,
      y: q.y + ((q.y - cy0) / d) * width * 0.5,
    };
  });
  // Đường cong khép kín đi qua trung điểm các cạnh (bo tròn mọi góc).
  const mid = (i: number) => {
    const a = outer[i % outer.length],
      b = outer[(i + 1) % outer.length];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  ctx.beginPath();
  const m0 = mid(0);
  ctx.moveTo(m0.x, m0.y);
  for (let i = 1; i <= outer.length; i++) {
    const q = outer[i % outer.length];
    const m = mid(i);
    ctx.quadraticCurveTo(q.x, q.y, m.x, m.y);
  }
  ctx.closePath();
  ctx.lineWidth = 8;
  ctx.strokeStyle = OUTLINE;
  ctx.stroke();
  ctx.fillStyle = BG;
  ctx.fill(); // che nửa trong của nét -> còn viền mảnh như viền các ngón

  // Hình tròn lòng bàn tay: nhỏ, nằm ở nửa dưới lòng bàn tay (không chạm gốc ngón). Co theo
  // dáng lòng bàn tay nên lòng bàn tay quay thẳng ra thì gần tròn, nghiêng thì dẹt lại.
  const kx = (pts[5].x + pts[9].x + pts[13].x + pts[17].x) / 4;
  const ky = (pts[5].y + pts[9].y + pts[13].y + pts[17].y) / 4;
  const c = {
    x: pts[0].x + (kx - pts[0].x) * 0.45,
    y: pts[0].y + (ky - pts[0].y) * 0.45,
  };
  const angle = Math.atan2(pts[17].y - pts[5].y, pts[17].x - pts[5].x);
  const palmHot = focus.has(0);
  ctx.lineWidth = width * 0.1;
  ctx.strokeStyle = palmHot ? FOCUS_COLOR : BONE;
  ctx.fillStyle = palmHot
    ? "rgba(245, 158, 11, 0.18)"
    : "rgba(139, 124, 246, 0.18)";
  ctx.beginPath();
  ctx.ellipse(
    c.x,
    c.y,
    Math.max(across * 0.22, width * 0.25),
    Math.max(along * 0.18, width * 0.25),
    angle,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.stroke();
  joints([0, 5, 9, 13, 17], false);

  const finger = (chain: number[]) => {
    const path = chain[0] === 1 ? [0, ...chain] : chain;
    const hot = chain.some((i) => focus.has(i));
    line(path, width + 4, hot ? FOCUS_COLOR : OUTLINE); // viền
    line(path, width - 4, BG); // lòng ống
    line(path, width * 0.12, hot ? FOCUS_COLOR : BONE); // xương
    joints(chain, hot);
  };
  // Thứ tự vẽ = thứ tự chồng lớp: ngón cái dưới các ngón (M, N, T, E) thì vẽ trước.
  const thumb = FINGERS[0];
  const others = FINGERS.slice(1).reverse();
  const order = thumbUnder ? [thumb, ...others] : [...others, thumb];
  order.forEach(finger);
  // Chỉ chú ý một điểm nhỏ (vd đầu ngón cái ló ra): vòng nhấp nháy quanh điểm đó.
  if (focus.size > 0 && focus.size <= 2) {
    const tip = pts[Math.max(...focus)];
    ctx.lineWidth = 6;
    ctx.strokeStyle = FOCUS_COLOR;
    ctx.globalAlpha = 0.55 + 0.45 * pulse;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, width * (1.2 + 0.35 * pulse), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

export interface Level3GuideProps {
  signLabel: string;
  itemType: "static" | "dynamic";
  steps: { param: ErrorType; text: string }[];
  hints: string[]; // từ buildFixHints (guidance.ts) - chỉ đường mock
  handshapeSeverity: "low" | "medium" | "high" | null;
  aiFeedback?: FeedbackItem | null; // feedback AI Cấp 3 (steps + hint)
  // Khung xương mẫu thật của AI (visual Cấp 2 gần nhất của ký hiệu này - Cấp 3 AI không
  // gửi lại). Có thì animation morph tay mở → khung xương này thay cho curl mock.
  aiReference?: AiSkeleton | null;
  // Chuỗi 12 frame mẫu của AI cho từ động (visual.type === 'reference_word_sequence').
  wordReference?: WordReferenceVisual | null;
  // Tay người học chọn: ảnh mẫu là tay phải nhìn từ trước, camera ở chế độ gương -> lật với tay phải.
  hand?: "Left" | "Right" | null;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Fit nội dung (theo bbox normalized, đã tính lật gương) vào canvas có lề - tay mẫu
// không tràn viền, luôn vừa khung; scale tối đa 1 (chỉ thu nhỏ, không phóng to).
function withFit(
  ctx: CanvasRenderingContext2D,
  pts: { x: number; y: number }[],
  draw: () => void,
) {
  let minX = 1,
    maxX = 0,
    minY = 1,
    maxY = 0;
  for (const p of pts) {
    const mx = 1 - p.x; // lật gương
    minX = Math.min(minX, mx);
    maxX = Math.max(maxX, mx);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const pad = CANVAS_SIZE * 0.22; // lề rộng - tay nhỏ gọn, nhìn trọn chuyển động
  const bw = Math.max((maxX - minX) * CANVAS_SIZE, 1);
  const bh = Math.max((maxY - minY) * CANVAS_SIZE, 1);
  const s = Math.min(
    (CANVAS_SIZE - 2 * pad) / bw,
    (CANVAS_SIZE - 2 * pad) / bh,
    0.8,
  ); // cap 0.8 - không vẽ tay to chiếm hết khung
  const bx0 = minX * CANVAS_SIZE;
  const by0 = minY * CANVAS_SIZE;
  const tx = (CANVAS_SIZE - s * (2 * bx0 + bw)) / 2;
  const ty = (CANVAS_SIZE - s * (2 * by0 + bh)) / 2;
  ctx.save();
  ctx.translate(tx, ty);
  ctx.scale(s, s);
  draw();
  ctx.restore();
}

// Tô lòng bàn tay mờ + glow violet để tay mẫu tách khỏi nền tối
function drawPalmGlow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  points: { x: number; y: number }[],
) {
  const px = (p: { x: number; y: number }) => ({
    x: (1 - p.x) * w,
    y: p.y * h,
  });
  const ring = [0, 1, 5, 9, 13, 17];
  ctx.save();
  ctx.beginPath();
  ring.forEach((i, k) => {
    const q = px(points[i]);
    if (k === 0) ctx.moveTo(q.x, q.y);
    else ctx.lineTo(q.x, q.y);
  });
  ctx.closePath();
  ctx.fillStyle = "rgba(139, 124, 246, 0.22)";
  ctx.shadowColor = "rgba(139, 124, 246, 0.85)";
  ctx.shadowBlur = 22;
  ctx.fill();
  ctx.restore();
}

export default function Level3Guide({
  signLabel,
  itemType,
  steps,
  hints,
  handshapeSeverity,
  aiFeedback,
  aiReference,
  wordReference,
  hand,
}: Level3GuideProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const startRef = useRef<number>(0);
  const [stage, setStage] = useState(0);
  const isDynamic = itemType === "dynamic";
  const wordMode = isDynamic && !!wordReference?.frames?.length;
  // Hình mẫu lật theo tay người học (cùng quy tắc với Cấp 2). Khung xương cũ vẽ bằng
  // drawSkeleton/drawPath đã lật gương sẵn (hợp tay phải) -> tay trái thì lật lại toạ độ.
  const unflipRef = !flipReferenceFor(hand);
  const refPath = useMemo(() => {
    const path = isDynamic ? getReferenceHand(signLabel).wrist_path : null;
    return path && unflipRef
      ? path.map(([x, y]) => [1 - x, y] as [number, number])
      : path;
  }, [isDynamic, signLabel, unflipRef]);
  const aiPair = useMemo(
    () => (isAiSkeleton(aiReference) ? openToSkeletonPair(aiReference) : null),
    [aiReference],
  );
  // Câu giai đoạn 2 (tạo hình tay): bước đầu của AI (mô tả đúng chữ) thay cho bảng mock
  // - mock chỉ có A–E/U, chữ khác rơi về câu của B.
  const aiShapeText = aiFeedback?.steps?.[0];
  const v1Base = v1StepTexts(signLabel);
  const v1Texts = aiShapeText ? [v1Base[0], aiShapeText, v1Base[2]] : v1Base;
  const v2Texts = v2StageTexts({ item_type: itemType, steps });
  const noTrajectory = isDynamic && (!refPath || refPath.length < 2); // path thoái hóa → rơi về tay mẫu (Review Focus #1)
  // Các bước AI gửi (M/N: 4 bước cố định) là nội dung chính: hoạt ảnh chạy theo từng bước,
  // bước đang làm được tô sáng. Không có thì dùng 3 giai đoạn mặc định.
  const rawAiSteps = aiFeedback?.steps?.length ? aiFeedback.steps : null;
  const aiHintTrimmed = (aiFeedback?.hint ?? "").trim();
  const filteredAiSteps =
    wordMode && rawAiSteps && aiHintTrimmed
      ? rawAiSteps.filter((s) => s.trim() !== aiHintTrimmed)
      : rawAiSteps;
  const aiSteps =
    filteredAiSteps && filteredAiSteps.length > 0
      ? filteredAiSteps
      : rawAiSteps;
  const stepTexts =
    aiSteps ?? (noTrajectory ? v1Texts : isDynamic ? v2Texts : v1Texts);
  const nSteps = stepTexts.length;

  // Chữ cái có tư thế tay mẫu (lấy từ ảnh tay thật): hoạt ảnh bàn tay hoạt hình chạy chậm
  // từng bước - mỗi bước chuyển động rồi đứng yên cho người học làm theo; bấm bước để xem
  // lại, có nút dừng. Từ ngữ (không có ảnh mẫu) giữ hoạt ảnh khung xương cũ.
  const firstStep = stepTexts[0];
  const frames = useMemo(
    () => (wordMode ? null : poseKeyframes(signLabel, nSteps, firstStep)),
    [wordMode, signLabel, nSteps, firstStep],
  );
  const poseMode = !!frames && !wordMode;
  // Chữ cái có chuyển động (J): ở bước cuối, sau khi tạo hình tay, cả bàn tay đi theo nét chữ
  // và đầu ngón vẽ để lại vệt. Bước dài hơn để kịp xem hết chuyển động.
  const motion = useMemo(() => letterMotion(signLabel), [signLabel]);
  const stepMs = motion ? MOTION_STEP_MS : STEP_MS;
  const [poseStep, setPoseStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const stepStartRef = useRef(0);
  useEffect(() => {
    stepStartRef.current = performance.now();
    if (!poseMode || paused) return;
    // Đếm tăng liên tục (không % ở đây): chữ chỉ có 1 bước thì giá trị vẫn đổi -> vòng lặp chạy lại.
    const id = setTimeout(() => setPoseStep((s) => s + 1), stepMs);
    return () => clearTimeout(id);
  }, [poseMode, paused, poseStep, nSteps, stepMs]);
  const [wordStep, setWordStep] = useState(0);
  const [wordPaused, setWordPaused] = useState(false);
  const [manualStepMode, setManualStepMode] = useState(false);
  const [wordRunSeq, setWordRunSeq] = useState(0);
  const stepBarRef = useRef<HTMLDivElement>(null);
  const activeStep = poseMode
    ? poseStep % nSteps
    : wordMode
      ? wordStep % nSteps
      : stage;
  const jumpWordStep = (targetIndex: number) => {
    setWordStep(((targetIndex % nSteps) + nSteps) % nSteps);
    setWordPaused(true);
    setWordRunSeq((v) => v + 1);
  };
  const focus = useMemo(
    () =>
      new Set(
        stepFocus(
          signLabel,
          activeStep,
          nSteps,
          aiFeedback?.highlight_landmarks ?? [],
        ),
      ),
    [signLabel, activeStep, nSteps, aiFeedback],
  );

  useEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!poseMode || !frames || !c || !ctx) return;
    c.width = c.height = POSE_SIZE;
    const open = poseOf("B")!;
    // Khung hình: vừa khít các tư thế mẫu (tay nắm to, rõ). Ở bước đầu, khung phóng dần từ
    // cỡ tay mở sang cỡ đó cùng nhịp chuyển động, nên không bị nhảy cỡ.
    const pad = POSE_SIZE * 0.1;
    const box = (poses: Pose[]) => {
      const xs = poses.flat().map((p) => p[0]);
      const ys = poses.flat().map((p) => p[1]);
      const minX = Math.min(...xs),
        maxX = Math.max(...xs),
        minY = Math.min(...ys),
        maxY = Math.max(...ys);
      const s = Math.min(
        (POSE_SIZE - 2 * pad) / (maxX - minX),
        (POSE_SIZE - 2 * pad) / (maxY - minY),
      );
      return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, s };
    };
    const shifted = (pose: Pose, off: [number, number]): Pose =>
      pose.map(([x, y]) => [x + off[0], y + off[1]]);
    const last = frames[frames.length - 1];
    const flip = flipReferenceFor(hand); // tư thế mẫu là tay phải nhìn từ trước; camera ở chế độ gương
    // Nét chữ "upright" (Z) luôn hiện xuôi chiều: lật trước đường đi để bù lần lật khi vẽ.
    const path = motion
      ? motion.upright && flip
        ? motion.path.map(([x, y]) => [-x, y] as [number, number])
        : motion.path
      : [];
    const openBox = box([open, frames[0]]);
    // Khung chứa cả đường đi của bàn tay khi vẽ nét (J), không chỉ tư thế đứng yên.
    const poseBox = box(
      motion
        ? [
            ...frames,
            ...Array.from({ length: 11 }, (_, i) =>
              shifted(last, motionOffsetAt(path, i / 10)),
            ),
          ]
        : frames,
    );
    const toCanvas = (pose: Pose, k: number) => {
      const cx = openBox.cx + (poseBox.cx - openBox.cx) * k;
      const cy = openBox.cy + (poseBox.cy - openBox.cy) * k;
      const s = openBox.s + (poseBox.s - openBox.s) * k;
      return pose.map(([x, y]) => {
        const px = POSE_SIZE / 2 + (x - cx) * s;
        return {
          x: flip ? POSE_SIZE - px : px,
          y: POSE_SIZE / 2 + (y - cy) * s,
          s,
        };
      });
    };
    const thumbUnder = THUMB_UNDER.has(signLabel.toUpperCase());
    let raf = 0;
    const frame = (now: number) => {
      const t = Math.min(1, (now - stepStartRef.current) / stepMs);
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, POSE_SIZE, POSE_SIZE);
      let pose = poseAt(frames, open, activeStep, t);
      const k = activeStep === 0 ? easeInOut(Math.min(1, t / MORPH_PART)) : 1;
      // Bước cuối của chữ có chuyển động: tạo hình xong thì đi theo nét (dừng lại ở cuối nét).
      const moving = !!motion && activeStep === nSteps - 1 && t > MORPH_PART;
      const u = moving
        ? Math.min(1, (t - MORPH_PART) / ((1 - MORPH_PART) * 0.8))
        : 0;
      if (moving) pose = shifted(pose, motionOffsetAt(path, u));
      const pts = toCanvas(pose, k);
      // Tô cam chỉ khi đã tạo xong hình tay của bước; lúc vẽ nét thì tô ngón đang vẽ.
      const hot = moving
        ? new Set([
            motion!.tip - 3,
            motion!.tip - 2,
            motion!.tip - 1,
            motion!.tip,
          ])
        : t >= MORPH_PART
          ? focus
          : new Set<number>();
      drawCartoonHand(
        ctx,
        pts,
        pts[0].s * 0.2,
        hot,
        thumbUnder,
        (Math.sin(now / 220) + 1) / 2,
      );
      if (moving) {
        // Vệt đầu ngón vẽ từ điểm bắt đầu tới vị trí hiện tại.
        const tip0 = last[motion!.tip];
        const trail = toCanvas(
          Array.from({ length: 41 }, (_, i) => {
            const off = motionOffsetAt(path, (u * i) / 40);
            return [tip0[0] + off[0], tip0[1] + off[1]] as [number, number];
          }),
          k,
        );
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const [w, color] of [
          [pts[0].s * 0.16, "rgba(245, 158, 11, 0.35)"],
          [pts[0].s * 0.07, FOCUS_COLOR],
        ] as [number, string][]) {
          ctx.lineWidth = w;
          ctx.strokeStyle = color;
          ctx.beginPath();
          trail.forEach((q, i) =>
            i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y),
          );
          ctx.stroke();
        }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [
    poseMode,
    frames,
    activeStep,
    focus,
    hand,
    signLabel,
    motion,
    nSteps,
    stepMs,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const wordFrames = wordReference?.frames;
    if (!wordMode || !wordFrames?.length || !canvas || !ctx) return;
    const SIZE = 360;
    canvas.width = SIZE;
    canvas.height = SIZE;
    const flipX = flipReferenceFor(hand);
    const bounds = computeWordBounds(wordFrames, flipX);
    const stepIdx = wordStep % nSteps;
    const freezeAfterMove = wordPaused || manualStepMode;
    const moveMs = freezeAfterMove ? 800 : 1100;
    const holdMs = 2600;
    const start = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      const elapsed = now - start;
      const pb = wordStepPlayback(elapsed, stepIdx, nSteps, moveMs, holdMs);
      drawWordReferenceFrame(ctx, SIZE, SIZE, wordFrames, pb.progress, {
        flipX,
        errorComponent: aiFeedback?.component ?? null,
        highlightLandmarks: aiFeedback?.highlight_landmarks,
        bounds,
      });

      const milestoneName =
        stepIdx === 0
          ? "Bắt đầu"
          : stepIdx === nSteps - 1
            ? "Kết thúc"
            : "Thực hiện";
      const badgeText = `Mốc ${stepIdx + 1}/${nSteps} · ${milestoneName}`;
      ctx.save();
      ctx.font = "700 18px system-ui, sans-serif";
      const padX = 12;
      const tw = ctx.measureText(badgeText).width + (pb.holding ? 18 : 0);
      ctx.fillStyle = "rgba(15, 23, 42, 0.82)";
      ctx.strokeStyle = pb.holding
        ? "rgba(74, 222, 128, 0.7)"
        : "rgba(253, 230, 138, 0.55)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(12, 12, tw + padX * 2, 32, 999);
      ctx.fill();
      ctx.stroke();
      if (pb.holding) {
        ctx.fillStyle = "#4ADE80";
        ctx.beginPath();
        ctx.arc(24, 28, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = pb.holding ? "#86EFAC" : "#FDE68A";
      ctx.textBaseline = "middle";
      ctx.fillText(badgeText, pb.holding ? 36 : 24, 29);
      ctx.restore();

      if (stepBarRef.current) {
        const pct = freezeAfterMove
          ? pb.holding
            ? 100
            : Math.round((elapsed / moveMs) * 100)
          : pb.barPct;
        stepBarRef.current.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      }

      if (freezeAfterMove) {
        if (!pb.holding) raf = requestAnimationFrame(frame);
      } else if (pb.finished) {
        setWordStep((s) => (s + 1) % nSteps);
      } else {
        raf = requestAnimationFrame(frame);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [
    wordMode,
    wordReference,
    wordStep,
    wordPaused,
    manualStepMode,
    wordRunSeq,
    hand,
    nSteps,
    aiFeedback,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (poseMode || wordMode || !canvas || !ctx) return;
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
    startRef.current = performance.now();

    const target = getShapeCurl(signLabel) ?? OPEN_CURL;
    const sevColor = handshapeSeverity
      ? SEV_COLOR[handshapeSeverity]
      : undefined;
    const cycleMs = Math.max(
      isDynamic && refPath ? V2_CYCLE_MS : V1_CYCLE_MS,
      nSteps * SKELETON_STEP_MS,
    );
    let raf = 0;

    const frame = (now: number) => {
      if (!startRef.current) startRef.current = now;
      const t = ((now - startRef.current) % cycleMs) / cycleMs;
      setStage(stepForProgress(t, nSteps));

      // Nền
      ctx.fillStyle = "#14101F";
      ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

      if (isDynamic && refPath) {
        // V2 - polyline quỹ đạo mờ + chấm sáng chạy theo chiều dài cung, fit có lề
        const pathPts = refPath.map(([x, y]) => ({ x, y }));
        withFit(ctx, pathPts, () => {
          drawPath(
            ctx,
            CANVAS_SIZE,
            CANVAS_SIZE,
            refPath,
            "rgba(139, 124, 246, 0.5)",
            true,
          );
          const f = t * (refPath.length - 1);
          const i = Math.min(refPath.length - 2, Math.floor(f));
          const k = f - i;
          const dot: [number, number] = [
            refPath[i][0] + (refPath[i + 1][0] - refPath[i][0]) * k,
            refPath[i][1] + (refPath[i + 1][1] - refPath[i][1]) * k,
          ];
          const dx = (1 - dot[0]) * CANVAS_SIZE;
          const dy = dot[1] * CANVAS_SIZE;
          ctx.save();
          ctx.shadowColor = REF_STROKE;
          ctx.shadowBlur = 14;
          ctx.fillStyle = REF_STROKE;
          ctx.beginPath();
          ctx.arc(dx, dy, 9, 0, Math.PI * 2);
          ctx.globalAlpha = 0.4;
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = "#fff";
          ctx.beginPath();
          ctx.arc(dx, dy, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        });
      } else {
        // V1 (hoặc V2 không có quỹ đạo) - tay mẫu morph tay mở → mẫu chuẩn, fit có lề + glow
        // Tạo hình xong khi bắt đầu bước cuối (bước cuối = giữ yên).
        const doneAt = nSteps > 1 ? (nSteps - 1) / nSteps : 0.7;
        const p = t < doneAt ? easeInOutCubic(t / doneAt) : 1;
        const raw = aiPair
          ? lerpPoints(aiPair.open, aiPair.target, p)
          : handAtCurl(lerpCurl(OPEN_CURL, target, p));
        const points = unflipRef ? raw.map((q) => ({ ...q, x: 1 - q.x })) : raw;
        withFit(ctx, points, () => {
          drawPalmGlow(ctx, CANVAS_SIZE, CANVAS_SIZE, points);
          drawSkeleton(ctx, CANVAS_SIZE, CANVAS_SIZE, points, REF_STROKE, {
            color: sevColor,
            jointDots: handshapeSeverity !== null,
          });
        });
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [
    poseMode,
    wordMode,
    signLabel,
    itemType,
    handshapeSeverity,
    isDynamic,
    refPath,
    aiPair,
    nSteps,
    unflipRef,
  ]);

  return (
    <div className="level3-guide">
      <div className="level3-head">
        <span className="level3-badge">▶ Làm theo tay mẫu từng bước nhé</span>
        <span className="level3-dots">
          {stepTexts.map((_, i) => (
            <button
              key={i}
              type="button"
              className={`level3-dot ${activeStep === i ? "active" : ""}`}
              aria-label={`Mốc ${i + 1}`}
              onClick={() => {
                if (wordMode) jumpWordStep(i);
                else if (poseMode) setPoseStep(i);
              }}
            />
          ))}
        </span>
        {wordMode ? (
          <div className="level3-controls">
            <button
              type="button"
              className="level3-pause"
              onClick={() => jumpWordStep(activeStep - 1)}
              title="Xem mốc trước và dừng lại"
            >
              ← Trước
            </button>
            <button
              type="button"
              className="level3-pause"
              onClick={() => {
                if (wordPaused || manualStepMode) {
                  setManualStepMode(false);
                  setWordPaused(false);
                  setWordRunSeq((v) => v + 1);
                } else {
                  setWordPaused(true);
                }
              }}
            >
              {wordPaused || manualStepMode ? "Chạy tiếp" : "Dừng"}
            </button>
            <button
              type="button"
              className={`level3-pause${manualStepMode ? " active" : ""}`}
              onClick={() => jumpWordStep(activeStep + 1)}
              title="Chuyển sang mốc tiếp theo"
            >
              {manualStepMode ? "Bước tiếp →" : "Sau →"}
            </button>
            <button
              type="button"
              className={`level3-pause${manualStepMode ? " active" : ""}`}
              onClick={() => {
                setManualStepMode((prev) => {
                  const next = !prev;
                  if (next) {
                    setWordPaused(true);
                  } else {
                    setWordPaused(false);
                    setWordRunSeq((v) => v + 1);
                  }
                  return next;
                });
              }}
              title="Đứng yên ở mỗi mốc để bạn tự bấm chuyển bước"
            >
              Tự bấm từng bước
            </button>
          </div>
        ) : poseMode ? (
          <button
            type="button"
            className="level3-pause"
            onClick={() => setPaused((p) => !p)}
          >
            {paused ? "Chạy tiếp" : "Dừng"}
          </button>
        ) : null}
      </div>
      <div className="level3-body">
        <canvas
          ref={canvasRef}
          className={
            poseMode || wordMode ? "level3-canvas level3-pose" : "level3-canvas"
          }
        />
        <div className="level3-text">
          <ol className="level3-steps">
            {stepTexts.map((s, i) => (
              <li
                key={i}
                className={`level3-step ${activeStep === i ? "active" : ""}`}
              >
                {poseMode || wordMode ? (
                  <button
                    type="button"
                    className="level3-step-btn"
                    onClick={() => {
                      if (wordMode) {
                        jumpWordStep(i);
                      } else {
                        setPoseStep(i);
                      }
                    }}
                  >
                    {s}
                  </button>
                ) : (
                  s
                )}
                {wordMode && activeStep === i && (
                  <div className="level3-step-bar">
                    <div ref={stepBarRef} className="level3-step-bar-fill" />
                  </div>
                )}
              </li>
            ))}
          </ol>
          {noTrajectory && !poseMode && !wordMode && (
            <p className="level3-note">(làm theo tay mẫu)</p>
          )}
          {/* Câu gợi ý chỉ hiện ở đây khi đang ở Cấp 3 (ô phản hồi và bảng so sánh không lặp). */}
          {aiFeedback
            ? aiFeedback.hint && (
                <p className="level3-hint-box">
                  <b>Điểm bạn cần sửa:</b> {aiFeedback.hint}
                </p>
              )
            : hints.map((h, i) => (
                <p key={i} className="level3-hint">
                  💡 {h}
                </p>
              ))}
        </div>
      </div>
    </div>
  );
}
