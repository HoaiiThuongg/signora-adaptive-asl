import { AI_TIMEOUT_MS, AI_URL } from "./config";
import { ApiError } from "./http";
import type { AttemptErrorPayload } from "./types";

export type AiStatus =
  | "recognized"
  | "uncertain"
  | "no_hand"
  | "invalid_landmarks"
  | "unsupported_target";

export interface AiFrame {
  handedness: "Left" | "Right" | null;
  timestamp_ms: number;
  landmarks: [number, number, number][] | null;
  landmark_confidence?: number;
}

export interface AiWordFrame {
  left_hand: AiFrame["landmarks"];
  right_hand: AiFrame["landmarks"];
  pose: AiFrame["landmarks"];
  face: AiFrame["landmarks"];
}

export interface WordCapabilities {
  model_version: string;
  feature_version: string;
  supported_targets: string[];
  calibrated_templates: string[];
  word_error_endpoint?: string;
  word_feedback_endpoint?: string;
  max_duration_ms?: number;
}

let wordCapabilitiesPromise: Promise<WordCapabilities> | null = null;

export function getWordCapabilities(): Promise<WordCapabilities> {
  if (!wordCapabilitiesPromise) {
    wordCapabilitiesPromise = (async () => {
      const res = await fetch(`${AI_URL}/api/v1/ai/words/capabilities`, {
        signal: AbortSignal.timeout(AI_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new ApiError(
          "AI_ERROR",
          "Không tải được danh sách từ model hỗ trợ.",
          res.status,
        );
      }
      return (await res.json()) as WordCapabilities;
    })().catch((error: unknown) => {
      wordCapabilitiesPromise = null;
      throw error;
    });
  }
  return wordCapabilitiesPromise;
}

export async function getWordTargets(): Promise<string[]> {
  const data = await getWordCapabilities();
  return data.supported_targets;
}

const wordReferenceCache = new Map<
  string,
  Promise<WordReferenceVisual | null>
>();

export function getWordReference(
  targetLabel: string,
): Promise<WordReferenceVisual | null> {
  const key = targetLabel
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "");
  if (!key) return Promise.resolve(null);
  const existing = wordReferenceCache.get(key);
  if (existing) return existing;
  const req = (async () => {
    try {
      const res = await fetch(
        `${AI_URL}/api/v1/ai/words/reference/${encodeURIComponent(key)}`,
        {
          signal: AbortSignal.timeout(AI_TIMEOUT_MS),
        },
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { visual?: WordReferenceVisual };
      return data.visual?.type === "reference_word_sequence"
        ? data.visual
        : null;
    } catch {
      wordReferenceCache.delete(key);
      return null;
    }
  })();
  wordReferenceCache.set(key, req);
  return req;
}

export function predictWord(
  targetLabel: string,
  fps: number,
  frames: AiWordFrame[],
) {
  return requestPrediction("word", {
    client_attempt_id: crypto.randomUUID(),
    target_label: targetLabel,
    fps,
    frames,
    coordinate_space: "mediapipe_holistic_image_normalized_v1",
    mirrored: false,
  });
}

export interface AiPrediction {
  status: AiStatus;
  predicted_label: string | null;
  matches_target: boolean | null;
  confidence: number | null;
  stability: number | null;
  top_labels: string[];
}

/**
 * Payload chung cho cả predict/attempt và feedback.
 * Phần này tương ứng với schema AttemptRequest của AI.
 */
export interface PredictAttemptRequest {
  targetLabel: string;
  width: number;
  height: number;
  frames: AiFrame[];
}

interface RawPrediction {
  status: AiStatus;
  predicted_label: string | null;
  predicted_sign: string | null;
  model_confidence: number | null;
  score: number | null;
  matches_target: boolean | null;
  stability?: number | null;
  top3?: { label: string; score: number }[];
}

/**
 * Chuẩn hóa payload dùng chung cho hai endpoint.
 */
function buildAttemptBody(input: PredictAttemptRequest) {
  if (input.frames.length < 4) {
    throw new ApiError(
      "AI_INVALID_INPUT",
      "Chưa đủ khung hình để nhận dạng - giữ tư thế lâu hơn rồi bấm Chấm.",
    );
  }

  return {
    client_attempt_id: crypto.randomUUID(),
    target_label: input.targetLabel,
    image_width: Math.round(input.width),
    image_height: Math.round(input.height),
    coordinate_space: "mediapipe_image_normalized_v1",
    mirrored: false,
    frames: input.frames.map((f) => ({
      handedness: f.handedness,
      timestamp_ms: f.timestamp_ms,
      landmarks: f.landmarks,
      landmark_confidence: f.landmark_confidence,
    })),
  };
}

/**
 * API nhận diện ký hiệu thông thường.
 */
export async function predictAttempt(
  input: PredictAttemptRequest,
): Promise<AiPrediction> {
  return requestPrediction("attempt", buildAttemptBody(input));
}

async function requestPrediction(
  endpoint: "attempt" | "word",
  body: object,
): Promise<AiPrediction> {
  const res = await fetch(`${AI_URL}/api/v1/ai/predict/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
  });

  if (!res.ok) {
    let detail = "";

    try {
      const j = (await res.json()) as { detail?: unknown };

      if (Array.isArray(j.detail)) {
        detail = "Dữ liệu khung hình chưa hợp lệ.";
      } else if (typeof j.detail === "object" && j.detail !== null) {
        detail = String((j.detail as { message?: unknown }).message ?? "");
      } else {
        detail = String(j.detail ?? "");
      }
    } catch {
      // Ignore JSON parsing errors.
    }

    throw new ApiError(
      "AI_ERROR",
      `ML API trả lỗi ${res.status}${detail ? `: ${detail}` : ""}.`,
      res.status,
    );
  }

  const raw = (await res.json()) as RawPrediction;

  return {
    status: raw.status,
    predicted_label: raw.predicted_label ?? raw.predicted_sign ?? null,
    matches_target: raw.matches_target,
    confidence: raw.model_confidence ?? raw.score ?? null,
    stability: raw.stability ?? null,
    top_labels: (raw.top3 ?? []).map((c) => c.label),
  };
}

// ==================== FEEDBACK API ====================

// Cấp 2: khung xương mẫu (11 người) để vẽ chồng lên tay người học.
// Cổ tay ở gốc, đơn vị = chiều dài lòng bàn tay; FE nhân với độ dài tay và
// đặt tại cổ tay người học, lật x lúc vẽ (xem HANDOFF_FEEDBACK.md).
export type StaticReferenceVisual = {
  type: "reference_skeleton";
  unit: "palm_length";
  landmarks: number[][];
};

export type WordReferenceFrame = {
  dominant_hand: [number, number][];
  other_hand: [number, number][] | null;
  shoulders: {
    left: [number, number];
    right: [number, number];
    nose: [number, number];
  };
};

export type WordReferenceVisual = {
  type: "reference_word_sequence";
  unit: "shoulder_width";
  frames: WordReferenceFrame[];
};

export type FeedbackVisual = StaticReferenceVisual | WordReferenceVisual;

export function isStaticReferenceVisual(
  visual: FeedbackVisual | null | undefined,
): visual is StaticReferenceVisual {
  return (
    !!visual &&
    visual.type === "reference_skeleton" &&
    Array.isArray(visual.landmarks)
  );
}

export function isWordReferenceVisual(
  visual: FeedbackVisual | null | undefined,
): visual is WordReferenceVisual {
  return (
    !!visual &&
    visual.type === "reference_word_sequence" &&
    Array.isArray(visual.frames)
  );
}

export type FeedbackItem = {
  component: "H" | "L" | "O" | "M";
  message: string;
  hint: string | null;
  level: number;
  error_type: string | null;
  details: Record<string, unknown> | null;
  hint_source: "deviation" | "pair_library" | "sign_library" | "generic";
  highlight_landmarks: number[];
  visual: FeedbackVisual | null;
  steps: string[] | null;
};

export type FeedbackHistory = Record<string, unknown>;

export type ComponentStatus = "ok" | "warn" | "error";

type PracticeFeature = {
  finger: "thumb" | "index" | "middle" | "ring" | "pinky";
  phase: "start" | "middle" | "end";
};

export type PracticeSuggestion = {
  target: string;
  reason: "similar_sign" | "easier_warmup";
  suggested_signs: string[];
  suggestions: { sign: string; similarity: string | null }[];
  practice_features: string[];
  shared_feature: PracticeFeature | null;
  return_cue:
    | (PracticeFeature & { direction: "more_curved" | "less_curved" })
    | null;
};

export type FeedbackResponse = {
  status: "correct" | "has_errors" | "not_evaluated";
  reason?: string | null;
  is_correct: boolean | null;

  recognition: {
    status: AiStatus;
    predicted_label: string | null;
    model_confidence: number | null;
    stability: number | null;
  };

  component_statuses?: Partial<
    Record<"H" | "L" | "O" | "M", ComponentStatus>
  > | null;
  feedbacks: FeedbackItem[];
  feedback_level: number | null;
  errors: AttemptErrorPayload[];
  history: FeedbackHistory;

  diagnosis_source:
    | "feature_templates"
    | "dynamic_templates"
    | "safe_fallback"
    | "classifier_only"
    | "none";
  detection?: unknown;
  similar_sign?: { label: string; confidence: number; message: string } | null;
  practice_suggestion?: PracticeSuggestion | null;
  feedback_version?: string;
  jz_feedback?: {
    status: "ok" | "retry" | "unavailable";
    message?: string | null;
    notes: string[];
  } | null;
};

/**
 * Gọi API đánh giá và sinh feedback cho một lượt luyện tập.
 *
 * AI nhận:
 * - Thông tin target và frames.
 * - Chế độ feedback: adaptive hoặc fixed.
 * - History của người học.
 *
 * AI trả về:
 * - Kết quả nhận diện.
 * - Đúng/sai.
 * - Danh sách lỗi.
 * - Feedback theo cấp độ.
 * - History đã cập nhật.
 */
export async function getFeedback(
  input: PredictAttemptRequest,
  mode: "adaptive" | "fixed",
  history: FeedbackHistory,
  signal?: AbortSignal,
): Promise<FeedbackResponse> {
  const body = {
    ...buildAttemptBody(input),
    mode,
    history,
  };

  const res = await fetch(`${AI_URL}/api/v1/ai/feedback`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(AI_TIMEOUT_MS)])
      : AbortSignal.timeout(AI_TIMEOUT_MS),
  });

  let data: FeedbackResponse | { detail?: unknown };

  try {
    data = await res.json();
  } catch {
    throw new ApiError(
      "AI_ERROR",
      `ML API trả về dữ liệu không hợp lệ (HTTP ${res.status}).`,
      res.status,
    );
  }

  if (!res.ok) {
    const detail = (data as { detail?: unknown }).detail;

    let message = "";

    if (typeof detail === "object" && detail !== null) {
      message = String((detail as { message?: unknown }).message ?? "");
    } else {
      message = String(detail ?? "");
    }

    throw new ApiError(
      "AI_ERROR",
      `Feedback API trả lỗi ${res.status}${message ? `: ${message}` : ""}.`,
      res.status,
    );
  }

  return data as FeedbackResponse;
}

export interface WordFeedbackInput {
  targetLabel: string;
  fps: number;
  width: number;
  height: number;
  frames: AiWordFrame[];
}

export async function getWordFeedback(
  input: WordFeedbackInput,
  mode: "adaptive" | "fixed",
  history: FeedbackHistory,
  signal?: AbortSignal,
): Promise<FeedbackResponse> {
  if (input.frames.length < 4) {
    throw new ApiError(
      "AI_INVALID_INPUT",
      "Chưa đủ khung hình chuyển động. Hãy thực hiện trọn động tác rồi thử lại.",
    );
  }

  let safeFps = Number.isFinite(input.fps)
    ? Math.min(120, Math.max(1, input.fps))
    : 15;
  if ((input.frames.length - 1) / safeFps > 5.0) {
    safeFps = Math.min(120, Math.max(1, (input.frames.length - 1) / 4.9));
  }
  const imageWidth = Math.max(
    1,
    Math.min(8192, Math.round(input.width || 640)),
  );
  const imageHeight = Math.max(
    1,
    Math.min(8192, Math.round(input.height || 480)),
  );

  const body = {
    client_attempt_id: crypto.randomUUID(),
    target_label: input.targetLabel,
    fps: safeFps,
    image_width: imageWidth,
    image_height: imageHeight,
    coordinate_space: "mediapipe_holistic_image_normalized_v1",
    mirrored: false,
    frames: input.frames,
    mode,
    history,
  };

  const WORD_FEEDBACK_TIMEOUT_MS = Math.max(AI_TIMEOUT_MS, 15_000);
  const res = await fetch(`${AI_URL}/api/v1/ai/words/feedback`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(WORD_FEEDBACK_TIMEOUT_MS)])
      : AbortSignal.timeout(WORD_FEEDBACK_TIMEOUT_MS),
  });

  let data: FeedbackResponse | { detail?: unknown };

  try {
    data = await res.json();
  } catch {
    throw new ApiError(
      "AI_ERROR",
      `ML API trả về dữ liệu không hợp lệ (HTTP ${res.status}).`,
      res.status,
    );
  }

  if (!res.ok) {
    const detail = (data as { detail?: unknown }).detail;
    let message = "";

    if (typeof detail === "object" && detail !== null) {
      message = String((detail as { message?: unknown }).message ?? "");
    } else {
      message = String(detail ?? "");
    }

    throw new ApiError(
      "AI_ERROR",
      `Word Feedback API trả lỗi ${res.status}${message ? `: ${message}` : ""}.`,
      res.status,
    );
  }

  return data as FeedbackResponse;
}

// ==================== HEALTH CHECK ====================

export async function aiHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${AI_URL}/health`, {
      signal: AbortSignal.timeout(2500),
    });

    return res.ok;
  } catch {
    return false;
  }
}
