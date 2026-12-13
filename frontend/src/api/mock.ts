// Mock DB khớp ERD/API đề xuất trong API_ERD_Review_ChauAnh.md.
// Lưu localStorage để demo reload không mất; khi BE thật sẵn sàng, client.ts chuyển sang fetch.
import type {
  AttemptPayload,
  AttemptResponse,
  CollectorSample,
  CollectorStats,
  ErrorType,
  FeedbackMode,
  HistoryEntry,
  Lesson,
  LessonSummary,
  OverallProgress,
  RecentErrorHistory,
  User,
  Version,
} from "./types";
import {
  buildFeedback,
  computeAdaptiveLevel,
  pickMockErrorType,
} from "../lib/feedback";
import { ApiError } from "./http";
import { PUBLIC_PREVIEW } from "./config";
import { realApi } from "./real";

export { ApiError };

interface MockDB {
  users: User[];
  versions: Version[];
  lessons: Omit<Lesson, "items">[];
  items: Lesson["items"];
  attempts: HistoryEntry[];
  collector: CollectorSample[];
  settings: { feedback_mode: FeedbackMode };
  nextIds: { user: number; attempt: number; sample: number };
}

const LS_KEY = PUBLIC_PREVIEW ? "signora_public_practice_v1" : "hmi_mock_db_v1";

function seedDB(): MockDB {
  const now = new Date().toISOString();
  const item = (
    item_id: number,
    lesson_id: number,
    sign_label: string,
    item_type: "static" | "dynamic",
    difficulty: 1 | 2 | 3,
    confusable_with: string[],
    steps: { param: ErrorType; text: string }[],
  ): Lesson["items"][number] => ({
    item_id,
    lesson_id,
    sign_label,
    item_type,
    is_active: true,
    difficulty,
    steps,
    reference: {
      params:
        item_type === "static"
          ? {
              handshape: "per-sign",
              orientation: "palm_in",
              location: "neutral_space",
              movement: "none",
            }
          : {
              handshape: "per-sign",
              orientation: "per-sign",
              location: "per-sign",
              movement: "per-sign",
            },
      confusable_with,
      hold_ms: item_type === "static" ? 1500 : 0,
      trajectory_ref: null,
    },
    media: { demo_video: null, ref_image: null, anim_slow: null },
  });

  const lessons: MockDB["lessons"] = [
    {
      lesson_id: 1,
      version_id: 1,
      title: "Nhóm A–E",
      description: "5 chữ cái tĩnh đầu tiên của bảng chữ cái ASL",
      order_index: 1,
    },
    {
      lesson_id: 2,
      version_id: 2,
      title: "Chào hỏi",
      description: "Các từ chào hỏi giao tiếp hằng ngày",
      order_index: 1,
    },
    {
      lesson_id: 3,
      version_id: 2,
      title: "Câu lịch sự",
      description: "Từ lịch sự trong giao tiếp",
      order_index: 2,
    },
  ];

  const items: Lesson["items"] = [
    item(
      11,
      1,
      "A",
      "static",
      1,
      ["S", "T", "M", "N"],
      [
        {
          param: "handshape",
          text: "Nắm bàn tay, 4 ngón cuộn tròn, ngón cái áp thẳng bên hông bàn tay",
        },
        {
          param: "orientation",
          text: "Lòng bàn tay hướng vào trong (thấy mu bàn tay từ trước)",
        },
      ],
    ),
    // Không dùng chữ số (4, 1...) làm cặp dễ nhầm: model không nhận chữ số,
    // hiển thị "dễ nhầm: 4" cho người học là sai.
    item(
      12,
      1,
      "B",
      "static",
      1,
      ["D"],
      [
        {
          param: "handshape",
          text: "Duỗi thẳng 4 ngón, khép sát nhau, ngón cái gập vào lòng bàn tay",
        },
        { param: "orientation", text: "Lòng bàn tay hướng ra trước" },
      ],
    ),
    item(
      13,
      1,
      "C",
      "static",
      1,
      ["O"],
      [
        {
          param: "handshape",
          text: "Cong cả bàn tay thành hình chữ C, các ngón giữ độ cong đều",
        },
        {
          param: "orientation",
          text: "Lòng bàn tay hướng sang phải (người đối diện thấy hình C) ",
        },
      ],
    ),
    item(
      14,
      1,
      "D",
      "static",
      2,
      ["B"],
      [
        {
          param: "handshape",
          text: "Duỗi ngón trỏ hướng lên, 3 ngón còn lại chạm ngón cái thành vòng tròn",
        },
        { param: "orientation", text: "Lòng bàn tay hướng vào trong" },
      ],
    ),
    item(
      15,
      1,
      "E",
      "static",
      2,
      ["S", "M", "N"],
      [
        {
          param: "handshape",
          text: "4 ngón gập xuống chạm nhẹ ngón cái, tạo hình vuông nhỏ giữa các ngón",
        },
        { param: "orientation", text: "Lòng bàn tay hướng vào trong" },
      ],
    ),
    item(
      21,
      2,
      "HELLO",
      "dynamic",
      2,
      ["GOODBYE"],
      [
        { param: "handshape", text: "Duỗi bàn tay kiểu B (như chữ B)" },
        {
          param: "location",
          text: "Đặt cạnh trán, ngón tay chạm nhẹ thái dương",
        },
        { param: "movement", text: "Vung tay ra trước và ra ngoài khỏi trán" },
      ],
    ),
    item(
      22,
      2,
      "THANK YOU",
      "dynamic",
      2,
      ["GOOD"],
      [
        {
          param: "handshape",
          text: "Duỗi bàn tay phẳng, các ngón khép (kiểu B)",
        },
        { param: "location", text: "Bắt đầu từ gần cằm" },
        {
          param: "movement",
          text: "Đưa tay ra trước và hơi xuống về phía người đối diện",
        },
      ],
    ),
    item(
      23,
      2,
      "YES",
      "dynamic",
      1,
      ["NO"],
      [
        { param: "handshape", text: "Nắm bàn tay thành nắm đấm kiểu S" },
        { param: "location", text: "Đặt trước ngực, cao hơn vai một chút" },
        {
          param: "movement",
          text: "Gập cổ tay xuống rồi nâng lên như gật đầu",
        },
      ],
    ),
    item(
      24,
      2,
      "NO",
      "dynamic",
      1,
      ["YES"],
      [
        {
          param: "handshape",
          text: "Duỗi ngón trỏ và ngón giữa, khép lại như chữ U",
        },
        { param: "location", text: "Trước ngực" },
        {
          param: "movement",
          text: "Gập 2 ngón chạm ngón cái rồi mở ra lại (như mỏ chim)",
        },
      ],
    ),
    item(
      31,
      3,
      "PLEASE",
      "dynamic",
      3,
      ["SORRY"],
      [
        { param: "handshape", text: "Bàn tay phẳng duỗi (kiểu B)" },
        { param: "location", text: "Đặt trước ngực" },
        {
          param: "movement",
          text: "Xoay tròn bàn tay vài vòng trên ngực theo chiều kim đồng hồ",
        },
      ],
    ),
    item(
      32,
      3,
      "SORRY",
      "dynamic",
      3,
      ["PLEASE"],
      [
        { param: "handshape", text: "Nắm bàn tay kiểu A" },
        { param: "location", text: "Đặt trước ngực" },
        { param: "movement", text: "Xoay nắm đấm vài vòng trên ngực" },
      ],
    ),
  ];

  const users: User[] = [
    { user_id: 1, display_name: "Châu Anh", created_at: now },
    { user_id: 2, display_name: "Người tham gia 1", created_at: now },
  ];

  // Seed vài attempts cho user 2 để S4/S5 có dữ liệu xem ngay
  const attempts: HistoryEntry[] = [];
  const mk = (
    id: number,
    uid: number,
    itemId: number,
    correct: boolean,
    errs: ErrorType[],
    score: number,
    daysAgo: number,
  ) => {
    const it = items.find((x) => x.item_id === itemId)!;
    const lesson = lessons.find((l) => l.lesson_id === it.lesson_id)!;
    attempts.push({
      attempt_id: id,
      user_id: uid,
      lesson_id: it.lesson_id,
      lesson_title: lesson.title,
      lesson_item_id: itemId,
      sign_label: it.sign_label,
      status: "recognized",
      is_correct: correct,
      score,
      predicted_sign: correct
        ? it.sign_label
        : (it.reference.confusable_with[0] ?? it.sign_label),
      errors: errs,
      feedback_mode: "adaptive",
      feedback_level_shown: correct ? null : (((id % 3) + 1) as 1 | 2 | 3),
      duration_ms: 3000 + (id % 5) * 800,
      created_at: new Date(Date.now() - daysAgo * 86400000).toISOString(),
    });
  };
  mk(1, 2, 11, true, [], 95, 2);
  mk(2, 2, 11, true, [], 92, 2);
  mk(3, 2, 12, false, ["orientation"], 48, 1);
  mk(4, 2, 12, false, ["orientation"], 55, 1);
  mk(5, 2, 12, true, [], 88, 1);
  mk(6, 2, 13, true, [], 90, 0);
  mk(7, 2, 13, false, ["handshape"], 60, 0);
  mk(8, 2, 13, true, [], 93, 0);

  return {
    users,
    versions: [
      {
        version_id: 1,
        code: "v1",
        name: "Bảng chữ cái (V1 - tĩnh)",
        description: "Chữ cái ASL, giữ tay ổn định",
      },
      {
        version_id: 2,
        code: "v2",
        name: "Từ giao tiếp (V2 - động)",
        description: "Từ vựng ASL có chuyển động",
      },
    ],
    lessons,
    items,
    attempts,
    collector: [],
    settings: { feedback_mode: "adaptive" },
    nextIds: { user: 3, attempt: 9, sample: 1 },
  };
}

function load(): MockDB {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) return JSON.parse(raw) as MockDB;
  } catch {
    /* ignore corrupt storage */
  }
  const db = PUBLIC_PREVIEW
    ? {
        users: [],
        versions: [],
        lessons: [],
        items: [],
        attempts: [],
        collector: [],
        settings: { feedback_mode: "adaptive" as const },
        nextIds: { user: 1, attempt: 1, sample: 1 },
      }
    : seedDB();
  save(db);
  return db;
}

async function loadWithCatalog(): Promise<MockDB> {
  if (!PUBLIC_PREVIEW) return load();
  const versions = await realApi.getVersions();
  const lessons = (
    await Promise.all(
      versions.map(({ version_id }) => realApi.getLessons(version_id)),
    )
  ).flat();
  return {
    ...load(),
    versions,
    lessons: lessons.map(({ items: _items, ...lesson }) => lesson),
    items: lessons.flatMap(({ items }) => items),
  };
}

function save(db: MockDB) {
  localStorage.setItem(LS_KEY, JSON.stringify(db));
}

export function resetMockDB() {
  localStorage.removeItem(LS_KEY);
}

// ---------- Mock API implementations ----------

export const mockApi = {
  async getUsers(): Promise<User[]> {
    return load().users;
  },

  async createUser(display_name: string, _email?: string): Promise<User> {
    const db = load();
    const existing = db.users.find(
      (u) => u.display_name.toLowerCase() === display_name.trim().toLowerCase(),
    );
    if (existing)
      throw new ApiError(
        "USER_ALREADY_EXISTS",
        "Hồ sơ đã tồn tại - hãy chọn tên trong danh sách.",
      );
    const user: User = {
      user_id: db.nextIds.user++,
      display_name: display_name.trim(),
      created_at: new Date().toISOString(),
    };
    db.users.push(user);
    save(db);
    return user;
  },

  async getVersions(): Promise<Version[]> {
    return PUBLIC_PREVIEW ? realApi.getVersions() : load().versions;
  },

  async getLessons(versionId: number): Promise<Lesson[]> {
    if (PUBLIC_PREVIEW) return realApi.getLessons(versionId);
    const db = load();
    return db.lessons
      .filter((l) => l.version_id === versionId)
      .map((l) => ({
        ...l,
        items: db.items.filter((i) => i.lesson_id === l.lesson_id),
      }));
  },

  async getLesson(lessonId: number): Promise<Lesson> {
    if (PUBLIC_PREVIEW) return realApi.getLesson(lessonId);
    const db = load();
    const l = db.lessons.find((x) => x.lesson_id === lessonId);
    if (!l) throw new ApiError("LESSON_NOT_FOUND", "Không tìm thấy bài học.");
    return { ...l, items: db.items.filter((i) => i.lesson_id === lessonId) };
  },

  async getProgress(userId: number): Promise<OverallProgress> {
    const db = await loadWithCatalog();
    const lessons = db.lessons.map((l) => {
      const items = db.items.filter((i) => i.lesson_id === l.lesson_id);
      const myAttempts = db.attempts.filter(
        (a) => a.user_id === userId && a.lesson_id === l.lesson_id,
      );
      const completedItems = new Set(
        myAttempts.filter((a) => a.is_correct).map((a) => a.lesson_item_id),
      ).size;
      const scores = myAttempts
        .filter((a) => a.score !== null)
        .map((a) => a.score!);
      return {
        lesson_id: l.lesson_id,
        title: l.title,
        version_code: db.versions.find((v) => v.version_id === l.version_id)!
          .code,
        total_items: items.length,
        completed_items: completedItems,
        last_score: scores.length ? scores[scores.length - 1] : null,
        is_completed: items.length > 0 && completedItems === items.length,
      };
    });
    const total = lessons.length;
    const completed = lessons.filter((l) => l.is_completed).length;
    return {
      user_id: userId,
      overall: {
        completed_lessons: completed,
        total_lessons: total,
        completion_rate: total ? Math.round((completed / total) * 100) : 0,
      },
      versions: db.versions.map((v) => {
        const ls = lessons.filter((l) => l.version_code === v.code);
        return {
          version_id: v.version_id,
          code: v.code,
          name: v.name,
          completed_lessons: ls.filter((l) => l.is_completed).length,
          total_lessons: ls.length,
        };
      }),
      lessons,
    };
  },

  async getHistory(userId: number): Promise<HistoryEntry[]> {
    return load()
      .attempts.filter((a) => a.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  },

  async createAttempt(p: AttemptPayload): Promise<AttemptResponse> {
    const db = await loadWithCatalog();
    const item = db.items.find((i) => i.item_id === p.lesson_item_id);
    if (!item)
      throw new ApiError("LESSON_ITEM_NOT_FOUND", "Không tìm thấy ký hiệu.");
    const mode = db.settings.feedback_mode;

    const id = db.nextIds.attempt++;
    const entry: HistoryEntry = {
      attempt_id: id,
      user_id: p.user_id,
      lesson_id: p.lesson_id,
      lesson_title:
        db.lessons.find((l) => l.lesson_id === p.lesson_id)?.title ?? "",
      lesson_item_id: p.lesson_item_id,
      sign_label: item.sign_label,
      status: p.status,
      is_correct: p.status === "recognized" ? p.is_correct : null,
      score: p.status === "recognized" ? p.score : null,
      predicted_sign: p.predicted_sign,
      errors: p.errors.map((e) => e.type),
      feedback_mode: p.feedback_mode,
      feedback_level_shown: p.client_feedback_level ?? null,
      duration_ms: p.duration_ms,
      created_at: new Date().toISOString(),
    };
    db.attempts.push(entry);
    save(db);

    // recent_error_history: đếm theo (user, ký hiệu) - số attempt hợp lệ gần nhất
    const mine = db.attempts
      .filter(
        (a) =>
          a.user_id === p.user_id &&
          a.lesson_item_id === p.lesson_item_id &&
          a.status === "recognized",
      )
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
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

    const history: RecentErrorHistory = {
      lesson_item_id: p.lesson_item_id,
      consecutive_same_error: consecutive,
      error_counts_last_n: counts,
      last_attempts: lastN.map((a, i) => ({
        attempt_no: mine.length - lastN.length + i + 1,
        status: a.status,
        is_correct: a.is_correct,
        errors: a.errors,
        created_at: a.created_at,
      })),
    };

    const level =
      p.feedback_mode === "adaptive" && p.errors.length > 0
        ? computeAdaptiveLevel(consecutive)
        : null;
    const feedback = buildFeedback(
      p.feedback_mode,
      level,
      p.errors.map((e) => e.type),
      item.sign_label,
    );

    const itemAttempts = mine.length;
    const lessonItems = db.items.filter((i) => i.lesson_id === p.lesson_id);
    const doneItems = new Set(
      db.attempts
        .filter(
          (a) =>
            a.user_id === p.user_id &&
            a.lesson_id === p.lesson_id &&
            a.is_correct,
        )
        .map((a) => a.lesson_item_id),
    );

    return {
      attempt_id: id,
      attempt_no: itemAttempts,
      score: entry.score,
      is_correct: entry.is_correct,
      status: entry.status,
      lesson_completed: lessonItems.every((i) => doneItems.has(i.item_id)),
      recent_error_history: history,
      feedback: { ...feedback, mode },
    };
  },

  async getSummary(userId: number, lessonId: number): Promise<LessonSummary> {
    const db = await loadWithCatalog();
    const mine = db.attempts
      .filter((a) => a.user_id === userId && a.lesson_id === lessonId)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const valid = mine.filter((a) => a.status === "recognized");
    const breakdown: Record<ErrorType, number> = {
      handshape: 0,
      orientation: 0,
      location: 0,
      movement: 0,
    };
    for (const a of valid) for (const e of a.errors) breakdown[e]++;
    const items = db.items.filter((i) => i.lesson_id === lessonId);
    const doneItems = new Set(
      valid.filter((a) => a.is_correct).map((a) => a.lesson_item_id),
    );
    return {
      lesson_id: lessonId,
      is_completed:
        items.length > 0 && items.every((i) => doneItems.has(i.item_id)),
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
    return load().settings.feedback_mode;
  },

  async setFeedbackMode(mode: FeedbackMode): Promise<FeedbackMode> {
    const db = load();
    db.settings.feedback_mode = mode;
    save(db);
    return mode;
  },

  async addCollectorSamples(
    samples: Omit<CollectorSample, "sample_id" | "created_at">[],
  ): Promise<{ success: number; failed: number }> {
    const db = load();
    for (const s of samples) {
      db.collector.push({
        ...s,
        sample_id: db.nextIds.sample++,
        created_at: new Date().toISOString(),
      });
    }
    save(db);
    return { success: samples.length, failed: 0 };
  },

  async getCollectorStats(): Promise<CollectorStats> {
    const db = load();
    const byLabel = new Map<string, number>();
    for (const s of db.collector)
      byLabel.set(s.label, (byLabel.get(s.label) ?? 0) + 1);
    return {
      total_samples: db.collector.length,
      by_label: [...byLabel.entries()].map(([label, count]) => ({
        label,
        count,
      })),
    };
  },
};

// Mock classifier - thay model thật của Chi. Nhiệm vụ: từ item mục tiêu, trả prediction.
export function mockClassify(
  signLabel: string,
  itemType: "static" | "dynamic",
  confusable: string[],
): { predicted: string; confidence: number } {
  const hitRate = itemType === "static" ? 0.55 : 0.45;
  if (Math.random() < hitRate) {
    return { predicted: signLabel, confidence: 0.78 + Math.random() * 0.19 };
  }
  const wrong = confusable.length
    ? confusable[Math.floor(Math.random() * confusable.length)]
    : pickMockErrorType(signLabel, itemType).toUpperCase();
  return { predicted: wrong, confidence: 0.62 + Math.random() * 0.25 };
}
