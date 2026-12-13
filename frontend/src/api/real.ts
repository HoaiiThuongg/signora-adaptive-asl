// API client thật gọi BE của Thương (FastAPI, prefix /api/v1).
// BE trả shape riêng (id thay vì user_id, lesson_items, steps không có param...)
// → các hàm map về types FE để pages không đổi so với mock.
//
// Giữ cache cục bộ cho tổng hợp feedback và hỗ trợ backend phiên bản cũ.
import { http, ApiError } from "./http";
import { buildFeedback, computeAdaptiveLevel } from "../lib/feedback";
import type {
  AttemptPayload,
  AttemptResponse,
  CollectorSample,
  CollectorStats,
  ErrorType,
  FeedbackMode,
  HistoryEntry,
  Lesson,
  LessonItem,
  LessonSummary,
  OverallProgress,
  RecentErrorHistory,
  User,
  Version,
} from "./types";

// ---------- Catalog cache (versions + lessons + items) ----------
let catalog: {
  versions: Version[];
  lessons: Lesson[];
  items: Record<number, LessonItem & { lesson_title: string }>;
} | null = null;

interface RawUser {
  id: number;
  email?: string;
  display_name: string;
  created_at: string;
}

interface RawVersion {
  id: number;
  code: string;
  name: string;
  description: string | null;
}

interface RawLesson {
  id: number;
  version_id: number;
  title: string;
  description: string | null;
  order_index: number;
  lesson_items?: RawItem[];
}

interface RawItem {
  id: number;
  lesson_id: number;
  sign_label: string;
  item_type: string;
  is_active?: boolean;
  difficulty: number | null;
  media: {
    demo_video?: string | null;
    ref_image?: string | null;
    anim_slow?: string | null;
  } | null;
  steps?:
    | {
        param?: string;
        text?: string;
        step_number?: number;
        instruction?: string;
      }[]
    | unknown[];
  reference_data?: {
    params?: Partial<Record<ErrorType, string>>;
    confusable_with?: string[];
    hold_ms?: number;
    trajectory_ref?: number[] | null;
  } | null;
  order_index: number;
}

const STEP_PARAM_ORDER: ErrorType[] = [
  "handshape",
  "orientation",
  "location",
  "movement",
];

function mapItem(
  raw: RawItem,
  lessonTitle: string,
): LessonItem & { lesson_title: string } {
  const itemType = raw.item_type === "dynamic" ? "dynamic" : "static";
  const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
  const ref = raw.reference_data;
  return {
    item_id: raw.id,
    lesson_id: raw.lesson_id,
    lesson_title: lessonTitle,
    sign_label: raw.sign_label,
    item_type: itemType,
    is_active: raw.is_active ?? true,
    difficulty: (raw.difficulty ?? 1) as 1 | 2 | 3,
    steps: rawSteps.map((s, i) => ({
      param: ((s as { param?: ErrorType }).param ??
        STEP_PARAM_ORDER[i] ??
        "handshape") as ErrorType,
      text:
        (s as { text?: string; instruction?: string }).text ??
        (s as { instruction?: string }).instruction ??
        String(s),
    })),
    reference: {
      params: {
        handshape: "per-sign",
        orientation: "per-sign",
        location: "per-sign",
        movement: "per-sign",
        ...(ref?.params ?? {}),
      },
      confusable_with: ref?.confusable_with ?? [],
      hold_ms: ref?.hold_ms ?? (itemType === "static" ? 1500 : 0),
      trajectory_ref: ref?.trajectory_ref ?? null,
    },
    media: {
      demo_video: raw.media?.demo_video ?? null,
      ref_image: raw.media?.ref_image ?? null,
      anim_slow: raw.media?.anim_slow ?? null,
    },
  };
}

async function ensureCatalog() {
  if (catalog) return catalog;
  const rawVersions = await http.get<RawVersion[]>("/versions");
  const versions: Version[] = rawVersions.map((v) => ({
    version_id: v.id,
    code: v.code === "v2" ? "v2" : "v1",
    name: v.name,
    description: v.description ?? "",
  }));
  const lessons: Lesson[] = [];
  const items: Record<number, LessonItem & { lesson_title: string }> = {};
  for (const v of versions) {
    const rawLessons = await http.get<RawLesson[]>(
      `/versions/${v.version_id}/lessons`,
    );
    for (const rl of rawLessons) {
      // Danh sách bài không kèm items - lấy chi tiết từng bài (số bài nhỏ, chấp nhận N+1)
      const detail = await http.get<RawLesson>(`/lessons/${rl.id}`);
      const mappedItems = (detail.lesson_items ?? []).map((ri) =>
        mapItem(ri, detail.title),
      );
      lessons.push({
        lesson_id: detail.id,
        version_id: detail.version_id,
        title: detail.title,
        description: detail.description ?? "",
        order_index: detail.order_index,
        items: mappedItems,
      });
      for (const it of mappedItems) items[it.item_id] = it;
    }
  }
  catalog = { versions, lessons, items };
  return catalog;
}

// ---------- Cache lỗi theo phiên (FE tự tính feedback - phương án B) ----------
const ERR_CACHE_KEY = "hmi_attempt_errors_v1";

interface CachedAttempt {
  attempt_id: number;
  status: string;
  is_correct: boolean | null;
  errors: ErrorType[];
  created_at: string;
}

type ErrCache = Record<number, Record<number, CachedAttempt[]>>; // userId → itemId → attempts

function loadErrCache(): ErrCache {
  try {
    return JSON.parse(localStorage.getItem(ERR_CACHE_KEY) ?? "{}") as ErrCache;
  } catch {
    return {};
  }
}

function saveErrCache(c: ErrCache) {
  localStorage.setItem(ERR_CACHE_KEY, JSON.stringify(c));
}

function pushCachedAttempt(
  userId: number,
  payload: AttemptPayload,
  attemptId: number,
) {
  const cache = loadErrCache();
  cache[userId] ??= {};
  cache[userId][payload.lesson_item_id] ??= [];
  cache[userId][payload.lesson_item_id].push({
    attempt_id: attemptId,
    status: payload.status,
    is_correct: payload.is_correct,
    errors: payload.errors.map((e) => e.type),
    created_at: new Date().toISOString(),
  });
  saveErrCache(cache);
}

function itemHistory(userId: number, itemId: number): CachedAttempt[] {
  return (loadErrCache()[userId]?.[itemId] ?? [])
    .slice()
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function computeRecentErrorHistory(
  userId: number,
  itemId: number,
): RecentErrorHistory {
  const mine = itemHistory(userId, itemId).filter(
    (a) => a.status === "recognized",
  );
  const lastN = mine.slice(-5);
  const counts: Partial<Record<ErrorType, number>> = {};
  for (const a of lastN)
    for (const e of a.errors) counts[e] = (counts[e] ?? 0) + 1;
  let consecutive = 0;
  for (let i = mine.length - 1; i >= 0; i--) {
    const errs = mine[i].errors;
    if (mine[i].is_correct || errs.length === 0) break;
    if (i === mine.length - 1 || errs[0] === mine[i + 1].errors[0])
      consecutive++;
    else break;
  }
  return {
    lesson_item_id: itemId,
    consecutive_same_error: consecutive,
    error_counts_last_n: counts,
    last_attempts: lastN.map((a, i) => ({
      attempt_no: mine.length - lastN.length + i + 1,
      status: a.status as AttemptResponse["status"],
      is_correct: a.is_correct,
      errors: a.errors,
      created_at: a.created_at,
    })),
  };
}

export function resetLocalCaches() {
  localStorage.removeItem(ERR_CACHE_KEY);
}

// ---------- Mapper attempt raw → HistoryEntry ----------
interface RawAttempt {
  errors?: { error_type: ErrorType; details?: { message?: string } | null }[];
  id: number;
  user_id: number;
  lesson_id: number;
  lesson_item_id: number;
  status: string;
  is_correct: boolean | null;
  predicted_sign: string | null;
  model_confidence: number | string | null;
  score: number | string | null;
  duration_ms: number | null;
  feedback_mode: string;
  feedback_level_shown: number | null;
  created_at: string;
}

function num(v: number | string | null): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === "string" ? Number(v) : v;
  return Number.isFinite(n) ? n : null;
}

async function mapHistoryRows(
  rows: RawAttempt[],
  userId: number,
): Promise<HistoryEntry[]> {
  const cat = await ensureCatalog();
  const cache = loadErrCache()[userId];
  return rows.map((r) => {
    const item = cat.items[r.lesson_item_id];
    const cached = cache?.[r.lesson_item_id]?.find(
      (a) => a.attempt_id === r.id,
    );
    return {
      attempt_id: r.id,
      user_id: r.user_id,
      lesson_id: r.lesson_id,
      lesson_title: item?.lesson_title ?? "",
      lesson_item_id: r.lesson_item_id,
      sign_label: item?.sign_label ?? "",
      status: r.status as HistoryEntry["status"],
      is_correct: r.is_correct,
      score: num(r.score),
      predicted_sign: r.predicted_sign,
      errors:
        r.errors?.map((error) => error.error_type) ?? cached?.errors ?? [],
      error_details: r.errors?.flatMap(({ error_type, details }) =>
        details?.message
          ? [{ type: error_type, message: details.message }]
          : [],
      ),

      feedback_mode: r.feedback_mode === "fixed" ? "fixed" : "adaptive",
      feedback_level_shown:
        (r.feedback_level_shown as 1 | 2 | 3 | null) ?? null,
      duration_ms: r.duration_ms,
      created_at: r.created_at,
    };
  });
}

// ---------- API thật (cùng interface với mockApi) ----------
export const realApi = {
  async getUsers(): Promise<User[]> {
    const raw = await http.get<RawUser[]>("/users");
    return raw.map((u) => ({
      user_id: u.id,
      display_name: u.display_name,
      created_at: u.created_at,
    }));
  },

  async createUser(display_name: string, email?: string): Promise<User> {
    // BE yêu cầu email (schema UserCreate) - dùng email người học nhập, thiếu thì sinh placeholder
    const fallback = `${
      display_name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ".") || "user"
    }.${Date.now()}@hmi.local`;
    const u = await http.post<RawUser>("/users", {
      email: email?.trim() || fallback,
      display_name: display_name.trim(),
    });
    return {
      user_id: u.id,
      display_name: u.display_name,
      created_at: u.created_at,
    };
  },

  async getVersions(): Promise<Version[]> {
    return (await ensureCatalog()).versions;
  },

  async getLessons(versionId: number): Promise<Lesson[]> {
    return (await ensureCatalog()).lessons.filter(
      (l) => l.version_id === versionId,
    );
  },

  async getLesson(lessonId: number): Promise<Lesson> {
    const cat = await ensureCatalog();
    const l = cat.lessons.find((x) => x.lesson_id === lessonId);
    if (!l)
      throw new ApiError("LESSON_NOT_FOUND", "Không tìm thấy bài học.", 404);
    return l;
  },

  async getProgress(userId: number): Promise<OverallProgress> {
    const [cat, history] = await Promise.all([
      ensureCatalog(),
      this.getHistory(userId),
    ]);
    const versionProgress = await Promise.all(
      cat.versions.map((v) =>
        http.get<{
          version_id: number;
          total_lessons: number;
          completed_lessons: number;
          completion_percentage: number;
        }>(`/users/${userId}/progress/versions/${v.version_id}`),
      ),
    );
    const lessons = cat.lessons.map((l) => {
      const mine = history.filter((a) => a.lesson_id === l.lesson_id);
      const correctItems = new Set(
        mine.filter((a) => a.is_correct).map((a) => a.lesson_item_id),
      );
      const scored = mine.filter((a) => a.score !== null);
      return {
        lesson_id: l.lesson_id,
        title: l.title,
        version_code:
          cat.versions.find((v) => v.version_id === l.version_id)?.code ?? "v1",
        total_items: l.items.length,
        completed_items: correctItems.size,
        last_score: scored.length ? scored[scored.length - 1].score : null,
        is_completed:
          l.items.length > 0 &&
          l.items.every((i) => correctItems.has(i.item_id)),
      };
    });
    const total = lessons.length;
    const completed = versionProgress.reduce(
      (s, vp) => s + vp.completed_lessons,
      0,
    );
    return {
      user_id: userId,
      overall: {
        completed_lessons: completed,
        total_lessons: total,
        completion_rate: total ? Math.round((completed / total) * 100) : 0,
      },
      versions: cat.versions.map((v) => {
        const vp = versionProgress.find((x) => x.version_id === v.version_id);
        const ls = lessons.filter((l) => l.version_code === v.code);
        return {
          version_id: v.version_id,
          code: v.code,
          name: v.name,
          completed_lessons:
            vp?.completed_lessons ?? ls.filter((l) => l.is_completed).length,
          total_lessons: vp?.total_lessons ?? ls.length,
        };
      }),
      lessons,
    };
  },

  async getHistory(userId: number): Promise<HistoryEntry[]> {
    const rows = await http.get<RawAttempt[]>(`/users/${userId}/history`);
    const mapped = await mapHistoryRows(rows, userId);
    return mapped.sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async createAttempt(p: AttemptPayload): Promise<AttemptResponse> {
    const raw = await http.post<RawAttempt>("/attempts", p);
    pushCachedAttempt(p.user_id, p, raw.id);

    const cat = await ensureCatalog();
    const item = cat.items[p.lesson_item_id];
    const errorTypes = p.errors.map((e) => e.type);
    const history = computeRecentErrorHistory(p.user_id, p.lesson_item_id);
    const level =
      p.feedback_mode === "adaptive" && errorTypes.length > 0
        ? computeAdaptiveLevel(history.consecutive_same_error)
        : null;
    const feedback = buildFeedback(
      p.feedback_mode,
      level,
      errorTypes,
      item?.sign_label ?? p.predicted_sign ?? "",
    );

    const mine = itemHistory(p.user_id, p.lesson_item_id).filter(
      (a) => a.status === "recognized",
    );
    const lessonItems =
      cat.lessons.find((l) => l.lesson_id === p.lesson_id)?.items ?? [];
    // lesson_completed: mọi ký hiệu của bài đều có ít nhất 1 attempt đúng (theo cache phiên)
    const correctPerItem = new Set<number>();
    const cache = loadErrCache()[p.user_id] ?? {};
    for (const it of lessonItems) {
      if ((cache[it.item_id] ?? []).some((a) => a.is_correct))
        correctPerItem.add(it.item_id);
    }

    return {
      attempt_id: raw.id,
      attempt_no: mine.length,
      score: p.status === "recognized" ? num(raw.score) : null,
      is_correct: p.status === "recognized" ? raw.is_correct : null,
      status: raw.status as AttemptResponse["status"],
      lesson_completed:
        lessonItems.length > 0 &&
        lessonItems.every((i) => correctPerItem.has(i.item_id)),
      recent_error_history: history,
      feedback: { ...feedback, mode: p.feedback_mode },
    };
  },

  async getSummary(userId: number, lessonId: number): Promise<LessonSummary> {
    const [cat, history] = await Promise.all([
      ensureCatalog(),
      this.getHistory(userId),
    ]);
    const mine = history
      .filter((a) => a.lesson_id === lessonId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const valid = mine.filter((a) => a.status === "recognized");
    const breakdown: Record<ErrorType, number> = {
      handshape: 0,
      orientation: 0,
      location: 0,
      movement: 0,
    };
    const cache = loadErrCache()[userId] ?? {};
    for (const a of valid) {
      const errs =
        cache[a.lesson_item_id]?.find((c) => c.attempt_id === a.attempt_id)
          ?.errors ?? [];
      for (const e of errs) breakdown[e]++;
    }
    const lesson = cat.lessons.find((l) => l.lesson_id === lessonId);
    const doneItems = new Set(
      valid.filter((a) => a.is_correct).map((a) => a.lesson_item_id),
    );
    return {
      lesson_id: lessonId,
      is_completed:
        !!lesson &&
        lesson.items.length > 0 &&
        lesson.items.every((i) => doneItems.has(i.item_id)),
      total_attempts: mine.length,
      valid_attempts: valid.length,
      total_duration_ms: mine.reduce((s, a) => s + (a.duration_ms ?? 0), 0),
      score_progression: valid.map((a) => a.score ?? 0),
      error_breakdown: breakdown,
      most_common_errors: (Object.entries(breakdown) as [ErrorType, number][])
        .sort((a, b) => b[1] - a[1])
        .filter(([, c]) => c > 0)
        .slice(0, 2)
        .map(([t]) => t),
    };
  },

  async getFeedbackMode(): Promise<FeedbackMode> {
    // BE trả nested: {"feedback_mode": {"mode": "adaptive"}}
    const r = await http.get<{ feedback_mode?: { mode?: string } | string }>(
      "/settings/feedback-mode",
    );
    const mode =
      typeof r.feedback_mode === "string"
        ? r.feedback_mode
        : r.feedback_mode?.mode;
    return mode === "fixed" ? "fixed" : "adaptive";
  },

  async setFeedbackMode(mode: FeedbackMode): Promise<FeedbackMode> {
    await http.put<{ status: string; mode: string }>(
      "/settings/feedback-mode",
      { mode },
    );
    return mode;
  },

  async addCollectorSamples(
    samples: Omit<CollectorSample, "sample_id" | "created_at">[],
  ): Promise<{ success: number; failed: number }> {
    // BE khai báo landmarks là dict - gói {frames: [...]} (issue #8: đề xuất nhận list)
    const body = {
      samples: samples.map((s) => ({
        lesson_item_id: s.lesson_item_id,
        user_id: s.user_id,
        label: s.label,
        landmarks: { frames: s.landmarks },
        metadata: s.metadata ?? {},
      })),
    };
    const r = await http.post<{ status: string; count: number }>(
      "/collector/samples/batch",
      body,
    );
    return {
      success: r.count ?? samples.length,
      failed: samples.length - (r.count ?? samples.length),
    };
  },

  async getCollectorStats(): Promise<CollectorStats> {
    const [stats, queries] = await Promise.all([
      http.get<{ total_samples: number }>("/collector/statistics"),
      http
        .get<{ label: string; total_samples: number }[]>("/collector/queries")
        .catch(() => [] as { label: string; total_samples: number }[]),
    ]);
    return {
      total_samples: stats.total_samples,
      by_label: queries.map((q) => ({
        label: q.label,
        count: q.total_samples,
      })),
    };
  },
};
