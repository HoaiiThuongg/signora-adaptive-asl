import { useEffect, useState } from "react";
import {
  adminStudy,
  type StudyCatalogItem,
  type StudyOverview,
} from "../api/study";
import StudyQuestionnaireStats from "../components/StudyQuestionnaireStats";
import { ApiError } from "../api/http";
import StudyShell, {
  studyButton,
  studyInput,
  studyPanel,
  studySecondary,
} from "../components/StudyShell";
import { makeStudySets } from "../lib/studySets";
import { getWordCapabilities } from "../api/ai";
import {
  dynamicLabelKey,
  isMotionLetter,
  isStudyDynamicLabel,
  studyDynamicLessonOptions,
} from "../lib/learning";

const conditionName = { fixed: "Fixed", adaptive: "Adaptive" };
const dynamicNames = new Map(studyDynamicLessonOptions.map(({ label, name }) => [label, name]));
const incidentNames: Record<string, string> = {
  uncertain: "Nhận diện chưa rõ",
  no_hand: "Không thấy tay",
  invalid_landmarks: "Thiếu hoặc lỗi khung hình",
  unsupported_target: "AI chưa hỗ trợ ký hiệu",
  ai_request_failed: "Dịch vụ AI không phản hồi",
  camera_error: "Lỗi camera",
  observation_rejected: "Backend từ chối dữ liệu lượt chấm",
  save_conflict: "Xung đột khi lưu lượt chấm",
  save_failed: "Lỗi lưu lượt chấm khác",
  outside_lesson_catalog: "Hệ thống loại ký hiệu ngoài danh sách bài học",
  excluded_study_letter: "Hệ thống loại chữ J, Z hoặc P khỏi bộ thử nghiệm",
  disabled_study_sign: "Hệ thống bỏ qua ký hiệu admin đã tắt",
};
const number = (value: number | null, fraction = 1) =>
  value === null
    ? "-"
    : value.toLocaleString("vi-VN", { maximumFractionDigits: fraction });
const message = (error: unknown) =>
  error instanceof Error ? error.message : "Thao tác chưa hoàn tất.";

export default function StudyAdminPage() {
  const [username, setUsername] = useState<string | null | undefined>();
  const [loginName, setLoginName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void adminStudy.session().then(
      ({ username: name }) => {
        if (active) setUsername(name);
      },
      (problem: unknown) => {
        if (!active) return;
        setUsername(null);
        if (!(problem instanceof ApiError) || problem.status !== 401)
          setError(message(problem));
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      const session = await adminStudy.login(loginName, password);
      setPassword("");
      setUsername(session.username);
    } catch (problem) {
      setError(message(problem));
    } finally {
      setBusy(false);
    }
  }

  return (
    <StudyShell>
      {username === undefined && (
        <p role="status">Đang kiểm tra phiên đăng nhập…</p>
      )}
      {username === null && (
        <form
          className={`${studyPanel} mx-auto grid max-w-md gap-4`}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <h1 className="text-2xl font-bold text-amber-100">
            Điều phối nghiên cứu
          </h1>
          <label>
            Tên đăng nhập
            <input
              className={studyInput}
              autoComplete="username"
              required
              value={loginName}
              onChange={(event) => setLoginName(event.target.value)}
            />
          </label>
          <label>
            Mật khẩu
            <input
              type="password"
              className={studyInput}
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-rose-200">
              {error}
            </p>
          )}
          <button className={studyButton} disabled={busy}>
            Đăng nhập
          </button>
        </form>
      )}
      {username && <Dashboard onLogout={() => setUsername(null)} />}
    </StudyShell>
  );
}

function Dashboard({ onLogout }: { onLogout: () => void }) {
  const [overview, setOverview] = useState<StudyOverview | null>(null);
  const [catalog, setCatalog] = useState<StudyCatalogItem[]>([]);
  const [size, setSize] = useState(5);
  const [dynamicSize, setDynamicSize] = useState(0);
  const [wordLabels, setWordLabels] = useState<string[]>([]);
  const [calibrated, setCalibrated] = useState<string[]>([]);
  const [lessonType, setLessonType] = useState<"static" | "dynamic">("dynamic");
  const [scope, setScope] = useState<"all" | "static" | "dynamic" | "mixed">(
    "all",
  );
  const [includeUncalibrated, setIncludeUncalibrated] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [sets, setSets] = useState<ReturnType<typeof makeStudySets> | null>(
    null,
  );
  const [issued, setIssued] = useState<{ code: string; access_code: string }[]>(
    [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<"codes" | "statistics" | "library">("codes");

  useEffect(() => {
    let active = true;
    void Promise.all([adminStudy.overview(), adminStudy.catalog()]).then(
      ([data, items]) => {
        if (!active) return;
        setOverview(data);
        setCatalog(items);
      },
      (problem: unknown) => {
        if (active) setError(message(problem));
      },
    );
    void getWordCapabilities().then(
      (caps) => {
        if (active) {
          setWordLabels(caps.supported_targets);
          setCalibrated(caps.calibrated_templates ?? []);
        }
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, []);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (problem) {
      setError(message(problem));
    } finally {
      setBusy(false);
    }
  }

  async function provision() {
    if (!sets || !Number.isInteger(quantity) || quantity < 1 || quantity > 20)
      return;
    let data = await adminStudy.overview();
    for (let i = 0; i < quantity; i++) {
      const created = await adminStudy.provision(
        data.suggested_id,
        data.suggested_assignment,
        sets.a.map(({ id }) => id),
        sets.b.map(({ id }) => id),
      );
      setIssued((current) => [...current, created]);
      data = await adminStudy.overview();
      setOverview(data);
    }
    setNotice(`Đã cấp ${quantity} mã.`);
  }

  function randomize() {
    setError("");
    try {
      const labels = new Set(
        (includeUncalibrated ? wordLabels : calibrated).map(dynamicLabelKey),
      );
      setSets(
        makeStudySets(
          catalog.filter(
            (item) => {
              const key = dynamicLabelKey(item.label);
              return item.study_enabled !== false &&
                (item.item_type !== "dynamic" ||
                  (isStudyDynamicLabel(item.label) && (isMotionLetter(item.label) || labels.has(key))));
            },
          ),
          size,
          dynamicSize,
        ),
      );
    } catch (problem) {
      setSets(null);
      setError(message(problem));
    }
  }

  function toggleSign(item: StudyCatalogItem) {
    void run(async () => {
      const changed = await adminStudy.setAvailability(item.id, item.study_enabled === false);
      setCatalog((current) => current.map((entry) =>
        entry.canonical_label === changed.canonical_label || entry.id === item.id
          ? { ...entry, study_enabled: changed.study_enabled } : entry,
      ));
      setSets(null);
      setNotice(`${changed.study_enabled ? "Đã bật" : "Đã tắt"} ${dynamicNames.get(changed.canonical_label) ?? item.label} cho bộ thử nghiệm.`);
    });
  }

  function toggleParticipantStatistics(code: string, enable: boolean) {
    void run(async () => {
      await adminStudy.setParticipantStatistics(code, enable);
      setOverview(await adminStudy.overview());
      setNotice(enable ? `Đã đưa ${code} vào thống kê.` : `Đã loại ${code} khỏi thống kê.`);
    });
  }

  const comparison =
    overview &&
    (scope === "all"
      ? overview
      : scope === "mixed"
        ? overview.mixed_analysis
        : overview.analysis_by_type[scope]);
  const wholeRun = scope === "all" || scope === "mixed";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-bold text-amber-100">
          Điều phối nghiên cứu
        </h1>
        <button
          type="button"
          disabled={busy}
          className={studySecondary}
          onClick={() =>
            void run(async () => {
              await adminStudy.logout();
              onLogout();
            })
          }
        >
          Đăng xuất
        </button>
      </div>
      <nav aria-label="Điều phối" className="flex flex-wrap gap-2">
        <button
          className={tab === "codes" ? studyButton : studySecondary}
          onClick={() => setTab("codes")}
        >
          Bộ test và mã
        </button>
        <button
          className={tab === "library" ? studyButton : studySecondary}
          onClick={() => setTab("library")}
        >
          Thư viện bài học
        </button>
        <button
          className={tab === "statistics" ? studyButton : studySecondary}
          onClick={() => setTab("statistics")}
        >
          Thống kê
        </button>
        <button
          className={studySecondary}
          disabled={busy}
          onClick={() =>
            void run(async () => setOverview(await adminStudy.overview()))
          }
        >
          Cập nhật tiến độ
        </button>
      </nav>
      {error && (
        <p role="alert" className="text-rose-200">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-emerald-200">
          {notice}
        </p>
      )}

      {tab === "codes" && (
        <>
          <section className={studyPanel}>
            <h2 className="text-xl font-semibold">Tạo bộ thử nghiệm</h2>
            <p className="mt-1 text-sm text-slate-300">
              Hai bộ cân bằng theo loại và độ khó. Có thể tạo bộ tĩnh, động hoặc
              hỗn hợp.
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <label className="text-sm">
                Ký hiệu tĩnh mỗi bộ
                <input
                  type="number"
                  min={0}
                  max={26}
                  value={size}
                  onChange={(event) => {
                    setSize(event.target.valueAsNumber || 0);
                    setSets(null);
                  }}
                  className={studyInput}
                />
              </label>
              <label className="text-sm">
                Ký hiệu động mỗi bộ
                <input
                  type="number"
                  min={0}
                  max={26}
                  value={dynamicSize}
                  onChange={(event) => {
                    setDynamicSize(event.target.valueAsNumber || 0);
                    setSets(null);
                  }}
                  className={studyInput}
                />
              </label>
              <button
                className={studySecondary}
                onClick={randomize}
                disabled={!catalog.length || busy}
              >
                Tạo ngẫu nhiên
              </button>
            </div>
            {dynamicSize > 0 && (
              <label className="mt-3 flex items-start gap-2 text-sm text-slate-300">
                <input
                  type="checkbox"
                  className="mt-1 accent-amber-200"
                  checked={includeUncalibrated}
                  onChange={(event) => {
                    setIncludeUncalibrated(event.target.checked);
                    setSets(null);
                  }}
                />
                Cho phép thêm từ AI nhận diện được nhưng chưa có mẫu phân tích
                lỗi
              </label>
            )}
            {sets && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["A", sets.a],
                    ["B", sets.b],
                  ] as const
                ).map(([label, items]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-white/10 bg-slate-950/65 p-3"
                  >
                    <h3 className="font-semibold text-amber-100">Bộ {label}</h3>
                    <p className="mt-1 text-sm">
                      Tĩnh:{" "}
                      {items
                        .filter((item) => item.item_type !== "dynamic")
                        .map(({ label }) => label)
                        .join(" · ") || "-"}
                    </p>
                    <p className="mt-1 text-sm">
                      Động:{" "}
                      {items
                        .filter((item) => item.item_type === "dynamic")
                        .map(({ label }) => label)
                        .join(" · ") || "-"}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {sets && (
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <label className="text-sm">
                  Số người tham gia
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={quantity}
                    onChange={(event) =>
                      setQuantity(event.target.valueAsNumber || 0)
                    }
                    className={studyInput}
                  />
                </label>
                <button
                  className={studyButton}
                  disabled={busy || quantity < 1 || quantity > 20}
                  onClick={() => void run(provision)}
                >
                  Cấp mã
                </button>
              </div>
            )}
          </section>
          {issued.length > 0 && (
            <section className={studyPanel}>
              <h2 className="text-lg font-semibold">Mã vừa cấp</h2>
              <p className="mt-1 text-sm text-slate-300">
                Sao chép và gửi mã truy cập cho đúng người. Mã truy cập chỉ hiển
                thị tại đây khi vừa cấp.
              </p>
              <ul className="mt-3 divide-y divide-white/10">
                {issued.map(({ code, access_code }) => (
                  <li
                    key={code}
                    className="flex flex-wrap items-center gap-3 py-2"
                  >
                    <strong>{code}</strong>
                    <code className="break-all text-amber-100">
                      {access_code}
                    </code>
                    <button
                      className={studySecondary}
                      onClick={() =>
                        void navigator.clipboard.writeText(access_code).then(
                          () => setNotice(`Đã sao chép mã của ${code}.`),
                          () =>
                            setError(
                              "Không sao chép tự động được. Bạn có thể bôi đen mã để sao chép.",
                            ),
                        )
                      }
                    >
                      Sao chép
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {tab === "library" && (
        <section className={studyPanel}>
          <h2 className="text-xl font-semibold">Ký hiệu trong bộ thử nghiệm</h2>
          <p className="mt-1 text-sm text-slate-300">Bật ký hiệu muốn đưa vào danh sách tạo bộ. Mã đã cấp sẽ bỏ qua các ký hiệu đang tắt khi tới lượt.</p>
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            {(["static", "dynamic"] as const).map((kind) => {
              const items = catalog.filter((item) => (item.item_type ?? "static") === kind);
              const enabled = items.filter((item) => item.study_enabled !== false).length;
              return (
                <section key={kind}>
                  <h3 className="font-semibold text-amber-100">
                    {kind === "static" ? "Ký hiệu tĩnh" : "Ký hiệu động"} <span className="text-sm font-normal text-slate-300">· {enabled}/{items.length} đang bật</span>
                  </h3>
                  <ul className="mt-2 divide-y divide-white/10 rounded-xl border border-white/10">
                    {items.map((item) => {
                      const active = item.study_enabled !== false;
                      const name = kind === "dynamic" ? dynamicNames.get(item.canonical_label ?? item.label) ?? item.label : `Chữ ${item.label}`;
                      return (
                        <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                          <div>
                            <span className="font-medium">{name}</span>
                            <p className="text-xs text-slate-300">
                              Độ khó {item.difficulty ?? 1}
                              {kind === "dynamic" && !isMotionLetter(item.label) &&
                                calibrated.some((label) => dynamicLabelKey(label) === dynamicLabelKey(item.label)) &&
                                " · Có mẫu phân tích lỗi"}
                            </p>
                          </div>
                          <button type="button" role="switch" aria-label={`Dùng ${name} trong bộ thử nghiệm`}
                            aria-checked={active} className={active ? studyButton : studySecondary}
                            disabled={busy} onClick={() => toggleSign(item)}>
                            {active ? "Đang bật" : "Đang tắt"}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
          <h2 className="mt-6 border-t border-white/10 pt-5 text-xl font-semibold">Tạo bài học</h2>
          <form
            className="mt-4 grid max-w-2xl gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const element = event.currentTarget;
              void run(async () => {
                await adminStudy.createLesson({
                  title: String(form.get("title")),
                  label: String(form.get("label")),
                  item_type: lessonType,
                  difficulty: Number(form.get("difficulty")),
                  video: String(form.get("video")).trim() || null,
                  instructions: String(form.get("instructions")),
                });
                setCatalog(await adminStudy.catalog());
                element.reset();
                setNotice("Đã thêm bài học vào danh mục tạo bộ.");
              });
            }}
          >
            <label>
              Tên bài
              <input
                name="title"
                required
                maxLength={200}
                className={studyInput}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label>
                Loại ký hiệu
                <select
                  value={lessonType}
                  className={studyInput}
                  onChange={(event) =>
                    setLessonType(
                      event.target.value === "static" ? "static" : "dynamic",
                    )
                  }
                >
                  <option value="dynamic">Động</option>
                  <option value="static">Tĩnh</option>
                </select>
              </label>
              <label>
                {lessonType === "dynamic" ? "Ký hiệu trong bài học" : "Nhãn AI"}
                {lessonType === "dynamic" ? (
                  <select
                    name="label"
                    required
                    className={studyInput}
                    defaultValue=""
                  >
                    <option value="" disabled>
                      Chọn ký hiệu
                    </option>
                    {studyDynamicLessonOptions.map(({ label, name }) => (
                      <option key={label} value={label}>
                        {name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    name="label"
                    required
                    maxLength={1}
                    className={studyInput}
                  />
                )}
              </label>
              <label>
                Độ khó
                <select name="difficulty" className={studyInput}>
                  <option value="1">Dễ</option>
                  <option value="2">Vừa</option>
                  <option value="3">Khó</option>
                </select>
              </label>
            </div>
            <label>
              URL video mẫu
              <input name="video" type="url" className={studyInput} />
            </label>
            <label>
              Các bước hướng dẫn, mỗi bước một dòng
              <textarea
                name="instructions"
                rows={3}
                maxLength={2000}
                className={studyInput}
              />
            </label>
            <button className={studyButton} disabled={busy}>
              Lưu bài học
            </button>
          </form>
        </section>
      )}

      {tab === "statistics" && overview?.practice_incidents && (
        <section className={studyPanel}>
          <h2 className="text-xl font-semibold">Bỏ qua và sự cố luyện tập</h2>
          <p className="mt-1 text-sm text-slate-300">Tổng hợp từ tất cả lượt thử nghiệm, kể cả lượt đang diễn ra.</p>
          <dl className="mt-3 divide-y divide-white/10 text-sm">
            <div className="flex justify-between gap-3 py-2">
              <dt>Ký hiệu đã bỏ qua</dt><dd>{overview.practice_incidents.skipped}</dd>
            </div>
            {Object.entries(overview.practice_incidents.counts).sort((a, b) => b[1] - a[1]).map(([code, count]) => (
              <div key={code} className="flex justify-between gap-3 py-2">
                <dt>{incidentNames[code] ?? code}</dt><dd>{count}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {tab === "statistics" && overview?.feedback_ratings && (
        <section className={studyPanel}>
          <h2 className="text-xl font-semibold">Đánh giá sau mỗi bộ ký hiệu</h2>
          <p className="mt-1 text-sm text-slate-300">Điểm trung bình trên 5. n là số người trả lời từng câu.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/15 text-amber-100">
                <tr>
                  <th scope="col" className="p-2">Chế độ</th>
                  <th scope="col" className="p-2">Loại ký hiệu</th>
                  <th scope="col" className="p-2">Mức dễ làm</th>
                  <th scope="col" className="p-2">Mức hữu ích của phản hồi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {(["fixed", "adaptive"] as const).flatMap((condition) =>
                  (["static", "dynamic"] as const).map((kind) => {
                    const ratings = overview.feedback_ratings?.[condition][kind];
                    return (
                      <tr key={`${condition}-${kind}`}>
                        <th scope="row" className="p-2 font-medium">{conditionName[condition]}</th>
                        <td className="p-2">{kind === "static" ? "Tĩnh" : "Động"}</td>
                        {[ratings?.ease, ratings?.helpfulness].map((rating, index) => (
                          <td key={index} className="p-2">{rating?.count ? `${number(rating.mean)}/5 (n=${rating.count})` : "—"}</td>
                        ))}
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === "statistics" && !!overview?.practice_comments?.length && (
        <section className={studyPanel}>
          <h2 className="text-xl font-semibold">Góp ý từ người tham gia</h2>
          <ul className="mt-3 divide-y divide-white/10">
            {overview.practice_comments.map(({ participant, comment }) => (
              <li key={participant} className="py-3 text-sm">
                <strong className="text-amber-100">{participant}</strong>
                <p className="mt-1 whitespace-pre-wrap break-words text-slate-200">{comment}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {tab === "statistics" && overview && comparison && (
        <section className={studyPanel}>
          <h2 className="text-xl font-semibold">Kết quả so sánh</h2>
          <div className="mt-3 flex flex-wrap gap-2" aria-label="Loại ký hiệu">
            {(
              [
                ["all", "Tất cả"],
                ["static", "Tĩnh"],
                ["dynamic", "Động"],
                ["mixed", "Chỉ bộ hỗn hợp"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={scope === key ? studyButton : studySecondary}
                aria-pressed={scope === key}
                onClick={() => setScope(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-slate-300">
            {comparison.paired_count} người có lượt hoàn thành ở cả hai chế độ
            trong phạm vi này.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/15 text-amber-100">
                <tr>
                  <th className="p-2">Chỉ số</th>
                  <th className="p-2">Fixed</th>
                  <th className="p-2">Adaptive</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {(
                  [
                    [
                      "Tỷ lệ sửa lỗi",
                      (row: StudyOverview["analysis"]["fixed"]) =>
                        row.initial_errors
                          ? `${number((row.corrected * 100) / row.initial_errors)}% (${row.corrected}/${row.initial_errors})`
                          : "-",
                    ],
                    [
                      "Trung vị lượt cần thêm để sửa",
                      (row: StudyOverview["analysis"]["fixed"]) =>
                        number(row.median_correction_attempts),
                    ],
                    [
                      wholeRun
                        ? "Trung vị thời gian mỗi bộ (giây)"
                        : "Trung vị tổng thời gian thu động tác (giây)",
                      (row: StudyOverview["analysis"]["fixed"]) =>
                        number(row.median_duration_seconds),
                    ],
                    [
                      "Ký hiệu đúng / được giao",
                      (row: StudyOverview["analysis"]["fixed"]) =>
                        row.signs_assigned
                          ? `${row.signs_correct}/${row.signs_assigned}`
                          : "-",
                    ],
                    [
                      "Tỷ lệ lượt chưa chấm được",
                      (row: StudyOverview["analysis"]["fixed"]) =>
                        row.ungraded_rate === null
                          ? "-"
                          : `${number(row.ungraded_rate * 100)}%`,
                    ],
                    ...(wholeRun
                      ? [
                          [
                            "Điểm hữu ích trung bình",
                            (row: StudyOverview["analysis"]["fixed"]) =>
                              row.survey_count
                                ? `${number(row.helpfulness)}/5 (n=${row.survey_count})`
                                : "-",
                          ] as const,
                        ]
                      : []),
                  ] as const
                ).map(([label, format]) => (
                  <tr key={label}>
                    <th className="p-2 font-medium">{label}</th>
                    <td className="p-2">{format(comparison.analysis.fixed)}</td>
                    <td className="p-2">
                      {format(comparison.analysis.adaptive)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <StudyQuestionnaireStats
            versions={overview.questionnaire_by_version}
          />
          <div className="mt-5 flex flex-wrap gap-2">
            <a className={studyButton} href={adminStudy.exportUrl("paired")}>
              Tải CSV ca đủ hai bộ
            </a>
            <a
              className={studySecondary}
              href={adminStudy.exportUrl("summary")}
            >
              Tải CSV tổng hợp
            </a>
            <a className={studySecondary} href={adminStudy.exportUrl("detail")}>
              Tải CSV lượt thử
            </a>
            <a
              className={studySecondary}
              href={adminStudy.exportUrl("questionnaire")}
            >
              Tải CSV khảo sát HCI
            </a>
          </div>
        </section>
      )}

      {overview && (
        <section className={studyPanel}>
          <h2 className="text-xl font-semibold">Tiến độ theo mã</h2>
          <p className="mt-1 text-sm text-slate-300">
            {overview.statistics_excluded_count ?? 0} người đang được loại khỏi thống kê và CSV. Mã tham gia vẫn sử dụng được.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[42rem] text-left text-sm">
              <thead className="border-b border-white/15 text-amber-100">
                <tr>
                  <th className="p-2">Mã / người tham gia</th>
                  <th className="p-2">Lượt 1</th>
                  <th className="p-2">Lượt 2</th>
                  <th className="p-2">Kết quả</th>
                  <th className="p-2">Thống kê</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {overview.participants.map((participant) => {
                  const completed =
                    participant.runs.length === 2 &&
                    participant.runs.every((run) => run.practice_done);
                  const included = participant.statistics_enabled !== false;
                  return (
                    <tr key={participant.code}>
                      <th className="p-2 font-semibold">
                        {participant.code}
                        {participant.profile && (
                          <span className="block font-normal text-slate-300">
                            {participant.profile.name},{" "}
                            {participant.profile.age} tuổi
                          </span>
                        )}
                      </th>
                      {[1, 2].map((order) => {
                        const run = participant.runs.find((entry) => entry.run_order === order);
                        return (
                          <td key={order} className="p-2">
                            {run ? <>
                              {conditionName[run.condition]} · Bộ {run.sign_set}
                              <span className="block text-slate-300">
                                {run.items_finished}/{run.item_ids.length} ký tự
                              </span>
                              {tab === "statistics" && run.practice_done && (
                                <span className="block text-xs text-slate-400">
                                  Sửa được {run.corrected}/{run.initial_errors} ·{" "}
                                  {number(run.duration_seconds)} giây
                                </span>
                              )}
                            </> : <span className="text-slate-400">—</span>}
                          </td>
                        );
                      })}
                      <td className="p-2">
                        {completed ? "Đủ hai bộ" : "Chưa đủ"}
                        <span className="block text-slate-300">
                          {participant.questionnaire
                            ? "Có khảo sát"
                            : "Chưa có khảo sát"}
                        </span>
                      </td>
                      <td className="p-2">
                        <button
                          type="button"
                          role="switch"
                          aria-label={`Đưa ${participant.code} vào thống kê`}
                          aria-checked={included}
                          className={included ? studyButton : studySecondary}
                          disabled={busy}
                          onClick={() => toggleParticipantStatistics(participant.code, !included)}
                        >
                          {included ? "Đang tính" : "Đang loại"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!overview.participants.length && (
              <p className="mt-3 text-slate-300">Chưa có người tham gia.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
