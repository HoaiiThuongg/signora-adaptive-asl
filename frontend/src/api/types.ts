// Types khớp response mẫu trong API_ERD_Review_ChauAnh.md (mock data dùng cùng shape
// để khi BE của Thương xong chỉ cần đổi client.ts sang fetch thật)

export type FeedbackMode = "fixed" | "adaptive";

export type ErrorType = "handshape" | "orientation" | "location" | "movement";

export type AttemptStatus =
  | "recognized"
  | "uncertain"
  | "no_hand"
  | "invalid_landmarks"
  | "unsupported_target";

export type ItemType = "static" | "dynamic";

export interface User {
  user_id: number;
  display_name: string;
  created_at: string;
}

export interface Version {
  version_id: number;
  code: "v1" | "v2";
  name: string;
  description: string;
}

export interface ItemReference {
  params: Record<ErrorType, string>;
  confusable_with: string[];
  hold_ms: number;
  trajectory_ref: number[] | null;
}

export interface ItemMedia {
  demo_video: string | null;
  ref_image: string | null;
  anim_slow: string | null;
}

export interface LessonItem {
  item_id: number;
  lesson_id: number;
  sign_label: string;
  item_type: ItemType;
  difficulty: 1 | 2 | 3;
  steps: { param: ErrorType; text: string }[];
  reference: ItemReference;
  media: ItemMedia;
  is_active: boolean;
}

export interface Lesson {
  lesson_id: number;
  version_id: number;
  title: string;
  description: string;
  order_index: number;
  items: LessonItem[];
}

export interface AttemptErrorPayload {
  type: ErrorType;
  severity: "low" | "medium" | "high";
  details?: string;
}

export interface AttemptPayload {
  user_id: number;
  lesson_id: number;
  lesson_item_id: number;
  status: AttemptStatus;
  predicted_sign: string | null;
  model_confidence: number | null;
  is_correct: boolean | null;
  score: number | null;
  duration_ms: number | null;
  feedback_mode: FeedbackMode;
  errors: AttemptErrorPayload[];
  client_feedback_level?: 1 | 2 | 3 | null;
}

export interface RecentErrorHistory {
  lesson_item_id: number;
  consecutive_same_error: number;
  error_counts_last_n: Partial<Record<ErrorType, number>>;
  last_attempts: {
    attempt_no: number;
    status: AttemptStatus;
    is_correct: boolean | null;
    errors: ErrorType[];
    created_at: string;
  }[];
}

export interface FeedbackPayload {
  mode: FeedbackMode;
  level: 1 | 2 | 3 | null;
  message: string;
  priority_errors: ErrorType[];
  suggested_action: string;
}

export interface AttemptResponse {
  attempt_id: number;
  attempt_no: number;
  score: number | null;
  is_correct: boolean | null;
  status: AttemptStatus;
  lesson_completed: boolean;
  recent_error_history: RecentErrorHistory;
  feedback: FeedbackPayload;
}

export interface OverallProgress {
  user_id: number;
  overall: {
    completed_lessons: number;
    total_lessons: number;
    completion_rate: number;
  };
  versions: {
    version_id: number;
    code: string;
    name: string;
    completed_lessons: number;
    total_lessons: number;
  }[];
  lessons: {
    lesson_id: number;
    title: string;
    version_code: string;
    total_items: number;
    completed_items: number;
    last_score: number | null;
    is_completed: boolean;
  }[];
}

export interface HistoryEntry {
  attempt_id: number;
  user_id: number;
  lesson_id: number;
  lesson_title: string;
  lesson_item_id: number;
  sign_label: string;
  status: AttemptStatus;
  is_correct: boolean | null;
  score: number | null;
  predicted_sign: string | null;
  errors: ErrorType[];
  error_details?: { type: ErrorType; message: string }[];
  feedback_mode: FeedbackMode;
  feedback_level_shown: 1 | 2 | 3 | null;
  duration_ms: number | null;
  created_at: string;
}

export interface LessonSummary {
  lesson_id: number;
  is_completed: boolean;
  total_attempts: number;
  valid_attempts: number;
  total_duration_ms: number;
  score_progression: number[];
  error_breakdown: Record<ErrorType, number>;
  most_common_errors: ErrorType[];
}

export interface CollectorSample {
  sample_id: number;
  lesson_item_id: number;
  user_id: number;
  label: string;
  landmarks: number[][][];
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface CollectorStats {
  total_samples: number;
  by_label: { label: string; count: number }[];
}
