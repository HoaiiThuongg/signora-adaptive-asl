import {
  drawLiveWordOverlay,
  type LiveWordOverlay,
  type MovementStageState,
} from "./drawLiveWordOverlay";
// Theo note AI–FE của Chi: video hiển thị LẬT GƯƠNG; landmark gửi đi giữ nguyên
// khung gốc; overlay áp cùng phép lật với hình camera để khớp nhau.
import {
  FilesetResolver,
  HandLandmarker,
  HolisticLandmarker,
  type HolisticLandmarkerResult,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";

const WASM_BASE =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.1.1/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

// 21 điểm: 0 cổ tay, ngón cái 1–4, trỏ 5–8, giữa 9–12, áp út 13–16, út 17–20
export const HAND_CONNECTIONS: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [5, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [9, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [13, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [0, 17],
];

// Đoạn nối giữa hai điểm LIỀN nhau đều được tô (highlight_landmarks của AI):
// ví dụ A→B tô 5–8 chỉ có 3 đoạn 5–6, 6–7, 7–8 chứ không nối chéo.
export function highlightSegments(indices: number[]): [number, number][] {
  const set = new Set(indices);
  return HAND_CONNECTIONS.filter(([a, b]) => set.has(a) && set.has(b));
}

// Khung xương mẫu (visual Cấp 2 của AI) → tọa độ canvas:
// nhân tọa độ mẫu (đơn vị = 1 lòng bàn tay) với chiều dài tay người học, đặt tại
// cổ tay người học, trong khung GỐC rồi lật x lúc vẽ như px() bên dưới.
export function skeletonToCanvas(
  lms: { x: number; y: number; z?: number }[],
  skeleton: number[][],
  w: number,
  h: number,
): { x: number; y: number }[] {
  const wrist = lms[0];
  const palm = Math.hypot(lms[9].x - wrist.x, lms[9].y - wrist.y) || 1;
  return skeleton.map(([sx, sy]) => ({
    x: (1 - (wrist.x + sx * palm)) * w,
    y: (wrist.y + sy * palm) * h,
  }));
}

// Màu overlay feedback: cảnh báo cho ngón cần sửa, xanh cho khung xương mẫu.
const HIGHLIGHT_COLOR = "#F59E0B";
const REFERENCE_COLOR = "rgba(34, 211, 238, 0.9)";

let landmarkerPromise: Promise<HandLandmarker> | null = null;
let filesetPromise: ReturnType<typeof FilesetResolver.forVisionTasks> | null =
  null;

function getVisionFileset() {
  filesetPromise ??= FilesetResolver.forVisionTasks(WASM_BASE).catch(
    (error: unknown) => {
      filesetPromise = null;
      throw error;
    },
  );
  return filesetPromise;
}

function closeHolisticWhenIdle(holistic: HolisticLandmarker, delay: number) {
  window.setTimeout(() => {
    const close = () => holistic.close();
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(close, { timeout: 600 });
    } else {
      close();
    }
  }, delay);
}

async function getLandmarker(): Promise<HandLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const fileset = await getVisionFileset();
      const create = (delegate: "GPU" | "CPU") =>
        HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL_URL, delegate },
          runningMode: "VIDEO",
          numHands: 2,
        });
      return create("GPU").catch(() => create("CPU"));
    })();
    landmarkerPromise.catch(() => {
      landmarkerPromise = null; // cho phép thử lại
    });
  }
  return landmarkerPromise;
}

export type RecognitionHand = "Left" | "Right";

export interface TrackerState {
  landmarks: NormalizedLandmark[] | null; // 21 điểm khung GỐC (chưa lật) - dùng cho model/BE
  handedness: "Left" | "Right" | null; // bàn tay trái/phải theo khung gốc (MediaPipe tự suy từ hình chưa lật)
  landmarkConfidence?: number;
  handPresent: boolean;
  modelReady: boolean;
  holistic?: HolisticLandmarkerResult;
}

export class HandTracker {
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private raf = 0;
  private landmarker: HandLandmarker | null = null;
  private holistic: HolisticLandmarker | null = null;
  private lastVideoTime = -1;
  private lastDetection = 0;
  private running = false;
  private sampling = false;
  private runSeq = 0;
  private readonly hand?: RecognitionHand;
  private readonly trackBody: boolean;

  state: TrackerState = {
    landmarks: null,
    handedness: null,
    handPresent: false,
    modelReady: false,
  };
  onStateChange: ((s: TrackerState) => void) | null = null;

  // Feedback AI của lượt gần nhất (F5): ngón cần tô + khung xương mẫu Cấp 2.
  // S3Practice gán sau mỗi lượt chấm; processFrame vẽ trong mỗi khung hình.
  highlightLandmarks: number[] = [];
  referenceVisual: { landmarks: number[][] } | null = null;
  wordOverlay: LiveWordOverlay | null = null;
  onLocationTargetMatch: ((matched: boolean) => void) | null = null;
  private lastLocationMatch: boolean | null = null;
  private movementStage: MovementStageState = {
    stage: 0,
    stage1AtMs: 0,
    stage2AtMs: 0,
  };
  private lastOverlayRef: LiveWordOverlay | null = null;

  constructor(hand?: RecognitionHand, trackBody = false) {
    this.hand = hand;
    this.trackBody = trackBody;
  }

  // Kích thước khung gốc (pixel) - gửi kèm landmarks cho ML API (image_width/height)
  get frameSize(): { width: number; height: number } {
    return {
      width: this.video?.videoWidth ?? 0,
      height: this.video?.videoHeight ?? 0,
    };
  }

  async start(
    video: HTMLVideoElement,
    canvas: HTMLCanvasElement,
  ): Promise<void> {
    const myRun = ++this.runSeq;
    this.video = video;
    this.canvas = canvas;
    try {
      if (this.trackBody) {
        const fileset = await getVisionFileset();
        if (myRun !== this.runSeq) return;
        const createHolistic = (delegate: "GPU" | "CPU") =>
          HolisticLandmarker.createFromOptions(fileset, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/1/holistic_landmarker.task",
              delegate,
            },
            runningMode: "VIDEO",
          });
        const holistic = await createHolistic("GPU").catch((error: unknown) => {
          if (myRun !== this.runSeq) throw error;
          return createHolistic("CPU");
        });
        if (myRun !== this.runSeq) {
          closeHolisticWhenIdle(holistic, 360);
          return;
        }
        this.holistic = holistic;
      } else {
        const landmarker = await getLandmarker();
        if (myRun !== this.runSeq) return;
        this.landmarker = landmarker;
      }
    } catch (error) {
      if (myRun !== this.runSeq) return;
      this.stop();
      throw error;
    }

    this.running = true;
    this.state = { ...this.state, modelReady: true };
    this.onStateChange?.({ ...this.state });

    const loop = () => {
      if (!this.running) return;
      if (this.sampling) this.processFrame();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  setSampling(enabled: boolean) {
    this.sampling = enabled;
    if (!enabled && this.canvas) {
      this.canvas
        .getContext("2d")
        ?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  private processFrame() {
    const video = this.video;
    const canvas = this.canvas;
    if (!video || !canvas || video.readyState < 2) return;
    if (
      canvas.width !== video.videoWidth ||
      canvas.height !== video.videoHeight
    ) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const timestamp = performance.now();
    const frameInterval = this.trackBody ? 60 : 42;
    if (
      video.currentTime === this.lastVideoTime ||
      timestamp - this.lastDetection < frameInterval
    )
      return;
    this.lastVideoTime = video.currentTime;
    this.lastDetection = timestamp;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    try {
      const holistic = this.holistic?.detectForVideo(video, timestamp);
      const res = this.landmarker?.detectForVideo(video, timestamp);
      const index = this.hand
        ? (res?.handedness.findIndex(
            (entry) => entry[0]?.categoryName === this.hand,
          ) ?? -1)
        : 0;
      const lms = holistic
        ? ((this.hand === "Left"
            ? holistic.leftHandLandmarks[0]
            : holistic.rightHandLandmarks[0]) ?? null)
        : (res?.landmarks[index] ?? null);
      const detectedHand = res?.handedness[index]?.[0];
      const h = holistic ? this.hand : detectedHand?.categoryName;
      this.state = {
        landmarks: lms,
        handedness: lms && (h === "Left" || h === "Right") ? h : null,
        landmarkConfidence: lms ? detectedHand?.score : undefined,
        handPresent: lms !== null,
        modelReady: true,
        holistic,
      };
      this.onStateChange?.({ ...this.state });
    } catch {
      /* frame bận - bỏ qua */
    }

    if (this.state.holistic) {
      const hasFace = this.state.holistic.faceLandmarks.length > 0;
      const activeOverlay = this.wordOverlay;
      if (activeOverlay) ctx.globalAlpha = 0.35;
      for (const pose of this.state.holistic.poseLandmarks) {
        this.drawHolisticPose(ctx, pose, hasFace);
      }
      for (const face of this.state.holistic.faceLandmarks) {
        this.drawHolisticFace(ctx, face);
      }
      ctx.globalAlpha = 1;
      for (const landmarks of this.state.holistic.leftHandLandmarks) {
        if (
          activeOverlay?.component === "H" &&
          landmarks === this.state.landmarks
        )
          continue;
        this.drawLandmarks(
          ctx,
          landmarks,
          "rgba(167, 139, 250, 0.9)",
          "#ddd6fe",
        );
      }
      for (const landmarks of this.state.holistic.rightHandLandmarks) {
        if (
          activeOverlay?.component === "H" &&
          landmarks === this.state.landmarks
        )
          continue;
        this.drawLandmarks(
          ctx,
          landmarks,
          "rgba(249, 168, 212, 0.9)",
          "#fbcfe8",
        );
      }
      if (activeOverlay) {
        if (activeOverlay !== this.lastOverlayRef) {
          this.movementStage = { stage: 0, stage1AtMs: 0, stage2AtMs: 0 };
          this.lastOverlayRef = activeOverlay;
        }
        const res = drawLiveWordOverlay(
          ctx,
          canvas.width,
          canvas.height,
          activeOverlay,
          this.state.holistic.poseLandmarks[0],
          this.state.landmarks,
          this.hand,
          timestamp,
          this.movementStage,
        );
        if (res.nextMovementState) {
          this.movementStage = res.nextMovementState;
        }
        const matched = res.locationMatched ?? res.movementMatched;
        if (matched !== undefined && matched !== this.lastLocationMatch) {
          this.lastLocationMatch = matched;
          this.onLocationTargetMatch?.(matched);
        }
      } else {
        this.lastLocationMatch = null;
        this.lastOverlayRef = null;
        this.movementStage = { stage: 0, stage1AtMs: 0, stage2AtMs: 0 };
        if (this.state.landmarks && this.highlightLandmarks.length) {
          this.drawHighlightLandmarks(ctx, this.state.landmarks);
        }
      }
    } else if (this.state.landmarks) {
      this.drawLandmarks(ctx, this.state.landmarks);
      if (this.highlightLandmarks.length || this.referenceVisual) {
        this.drawFeedbackOverlay(ctx, this.state.landmarks);
      }
    }
  }

  private drawHighlightLandmarks(
    ctx: CanvasRenderingContext2D,
    lms: NormalizedLandmark[],
  ) {
    const w = this.canvas!.width;
    const h = this.canvas!.height;
    const px = (l: { x: number; y: number }) => ({
      x: (1 - l.x) * w,
      y: l.y * h,
    });
    const highlight = this.highlightLandmarks;
    if (!highlight.length) return;
    ctx.lineWidth = Math.max(3, w / 220);
    ctx.strokeStyle = HIGHLIGHT_COLOR;
    ctx.beginPath();
    for (const [a, b] of highlightSegments(highlight)) {
      const pa = px(lms[a]);
      const pb = px(lms[b]);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();
    const r = Math.max(4.5, w / 150);
    for (const i of highlight) {
      const p = px(lms[i]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = HIGHLIGHT_COLOR;
      ctx.fill();
    }
  }

  // Tô ngón sai (highlight_landmarks) và/hoặc vẽ khung xương mẫu (visual Cấp 2)
  // lên trên khung xương tay người học vừa vẽ.
  private drawFeedbackOverlay(
    ctx: CanvasRenderingContext2D,
    lms: NormalizedLandmark[],
  ) {
    const w = this.canvas!.width;
    const h = this.canvas!.height;

    if (this.referenceVisual?.landmarks?.length === 21) {
      const pts = skeletonToCanvas(lms, this.referenceVisual.landmarks, w, h);
      this.drawSkeletonPoints(ctx, pts, REFERENCE_COLOR, w, h, "Mẫu tham khảo");
    }

    this.drawHighlightLandmarks(ctx, lms);
  }

  // Khung xương mẫu: vẽ khung + điểm + nhãn phía trên bounding box.
  private drawSkeletonPoints(
    ctx: CanvasRenderingContext2D,
    pts: { x: number; y: number }[],
    color: string,
    w: number,
    _h: number,
    label?: string,
  ) {
    ctx.lineWidth = Math.max(2, w / 300);
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = pts[a];
      const pb = pts[b];
      if (!pa || !pb) continue;
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();
    const r = Math.max(3, w / 240);
    ctx.fillStyle = color;
    for (const p of pts) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (label) {
      const top = Math.min(...pts.map((p) => p.y));
      ctx.fillStyle = color;
      ctx.font = `${Math.max(12, w / 40)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(label, (pts[0].x + pts[9].x) / 2, Math.max(16, top - 10));
    }
  }

  private drawHolisticPose(
    ctx: CanvasRenderingContext2D,
    lms: NormalizedLandmark[],
    hasFace: boolean,
  ) {
    const w = this.canvas!.width;
    const h = this.canvas!.height;
    const px = (l: NormalizedLandmark) => ({ x: (1 - l.x) * w, y: l.y * h });
    const visible = (idx: number) => {
      const lm = lms[idx];
      return !!lm && (lm.visibility ?? 1) >= 0.35;
    };

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineWidth = Math.max(2.5, w / 260);
    ctx.strokeStyle = "rgba(56, 189, 248, 0.78)";
    ctx.beginPath();
    for (const { start, end } of HolisticLandmarker.POSE_CONNECTIONS) {
      if (hasFace && (start <= 10 || end <= 10)) continue;
      if (!visible(start) || !visible(end)) continue;
      const pa = px(lms[start]);
      const pb = px(lms[end]);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();

    const r = Math.max(3.5, w / 190);
    const minJointIdx = hasFace ? 11 : 0;
    for (let i = minJointIdx; i < lms.length; i++) {
      if (!visible(i)) continue;
      const p = px(lms[i]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = "#7dd3fc";
      ctx.fill();
      ctx.lineWidth = Math.max(1.2, w / 640);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawHolisticFace(
    ctx: CanvasRenderingContext2D,
    lms: NormalizedLandmark[],
  ) {
    const w = this.canvas!.width;
    const h = this.canvas!.height;
    const px = (l: NormalizedLandmark) => ({ x: (1 - l.x) * w, y: l.y * h });
    const drawConnections = (
      connections: { start: number; end: number }[],
      color: string,
      lineWidth: number,
    ) => {
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (const { start, end } of connections) {
        const a = lms[start];
        const b = lms[end];
        if (!a || !b) continue;
        const pa = px(a);
        const pb = px(b);
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
      }
      ctx.stroke();
    };

    ctx.save();
    ctx.lineCap = "round";
    const subtleWidth = Math.max(1.2, w / 520);
    const subtleColor = "rgba(45, 212, 191, 0.48)";
    for (const group of [
      HolisticLandmarker.FACE_LANDMARKS_FACE_OVAL,
      HolisticLandmarker.FACE_LANDMARKS_LEFT_EYE,
      HolisticLandmarker.FACE_LANDMARKS_RIGHT_EYE,
      HolisticLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,
      HolisticLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW,
    ]) {
      drawConnections(group, subtleColor, subtleWidth);
    }
    drawConnections(
      HolisticLandmarker.FACE_LANDMARKS_LIPS,
      "rgba(251, 191, 36, 0.8)",
      Math.max(1.8, w / 380),
    );
    ctx.restore();
  }

  private drawLandmarks(
    ctx: CanvasRenderingContext2D,
    lms: NormalizedLandmark[],
    strokeColor = "rgba(249, 168, 212, 0.85)",
    fillColor = "#fbcfe8",
  ) {
    const w = this.canvas!.width;
    const h = this.canvas!.height;
    const px = (l: NormalizedLandmark) => ({ x: (1 - l.x) * w, y: l.y * h }); // lật gương khi vẽ
    ctx.lineWidth = Math.max(2.5, w / 280);
    ctx.strokeStyle = strokeColor; // hồng pastel - khớp concept B
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
      const pa = px(lms[a]);
      const pb = px(lms[b]);
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
    }
    ctx.stroke();
    const r = Math.max(3.5, w / 190);
    for (const l of lms) {
      const p = px(l);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fillColor;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, w / 640);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
      ctx.stroke();
    }
  }

  stop(deferDisposal = false) {
    this.runSeq++;
    this.running = false;
    this.setSampling(false);
    cancelAnimationFrame(this.raf);
    this.video = null;
    this.canvas = null;
    this.landmarker = null;
    const holistic = this.holistic;
    this.holistic = null;
    if (holistic) {
      // Frame processing is already stopped. Give the route transition a
      // chance to paint before freeing the native Holistic graph.
      if (deferDisposal) closeHolisticWhenIdle(holistic, 360);
      else holistic.close();
    }
    this.lastVideoTime = -1;
    this.lastDetection = 0;
    this.lastLocationMatch = null;
    this.state = {
      landmarks: null,
      handedness: null,
      handPresent: false,
      modelReady: false,
    };
  }
}

// Ảnh "Tay bạn" ở Cấp 2 là ảnh camera CẮT VUÔNG ở giữa (cạnh = min(rộng, cao)), còn landmark
// MediaPipe tính theo cả khung. Đổi toạ độ (0..1 theo khung) sang (0..1 theo ảnh đã cắt) để
// khung xương nằm đúng lên bàn tay. Chưa lật gương - bên vẽ tự lật như ảnh.
export function toSquareCrop<T extends { x: number; y: number }>(
  p: T,
  vw: number,
  vh: number,
): T {
  const side = Math.min(vw, vh);
  const sx = (vw - side) / 2;
  const sy = (vh - side) / 2;
  return { ...p, x: (p.x * vw - sx) / side, y: (p.y * vh - sy) / side };
}

// Có lật ngang hình tay MẪU (ảnh/khung xương tay phải nhìn từ phía trước) hay không, để cùng
// chiều với tay người học trên camera chế độ gương. Tay phải -> lật (ngón cái về cùng phía);
// tay trái nhìn qua gương trông như tay phải nhìn từ trước -> giữ nguyên. Dùng chung Cấp 2 và 3.
export function flipReferenceFor(
  hand: "Left" | "Right" | null | undefined,
): boolean {
  return hand !== "Left";
}
