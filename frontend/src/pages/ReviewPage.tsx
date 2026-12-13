import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { HistoryEntry, User } from "../api/types";
import LearnerProfile from "../components/LearnerProfile";
import StudyShell, {
  studyButton,
  studyPanel,
  studySecondary,
} from "../components/StudyShell";
import { getLocalUser, saveLocalUser } from "../lib/learnerProfile";
import { errorLabels, summarizeReview } from "../lib/reviewHistory";
import { useLearningCatalog } from "../lib/useLearningCatalog";

const date = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short",
  timeStyle: "short",
});

export default function ReviewPage() {
  const [user, setUser] = useState(getLocalUser);
  const catalog = useLearningCatalog();
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{
    id: number;
    retry: number;
    history?: HistoryEntry[];
    error?: string;
  }>();
  const id = user?.user_id;
  useEffect(() => {
    if (id === undefined) return;
    let active = true;
    void api.getHistory(id).then(
      (history) => {
        if (active) setLoaded({ id, retry, history });
      },
      (error: unknown) => {
        if (active)
          setLoaded({
            id,
            retry,
            error:
              error instanceof Error
                ? error.message
                : "Chưa tải được lịch sử luyện tập.",
          });
      },
    );
    return () => {
      active = false;
    };
  }, [id, retry]);

  function chooseUser(selected: User) {
    setUser(selected);
    saveLocalUser(selected);
  }

  const current =
    id !== undefined && loaded?.id === id && loaded.retry === retry
      ? loaded
      : undefined;
  const history = current?.history;
  const review = useMemo(
    () => (history ? summarizeReview(history, catalog.items ?? []) : null),
    [history, catalog.items],
  );

  return (
    <StudyShell back={{ to: "/trai-nghiem?view=explore", label: "Chế độ học" }}>
      <div className="space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="mt-2 text-3xl font-bold text-amber-100 sm:text-4xl">
              Ôn lỗi hay gặp
            </h1>
          </div>
          <Link to="/trai-nghiem?view=explore" className={studySecondary}>
            Chọn bài học
          </Link>
        </header>

        <div
          className={`${studyPanel} max-w-xl [&>section]:mt-0 [&>section]:border-0 [&>section]:pt-0`}
        >
          <LearnerProfile user={user} onChange={chooseUser} />
        </div>

        {!user && (
          <p className={studyPanel}>
            Chọn hoặc tạo hồ sơ để xem lịch sử. Khi luyện tập với hồ sơ này, kết
            quả sẽ được lưu để gợi ý ôn bài.
          </p>
        )}
        {user && !current && (
          <p role="status" className={studyPanel}>
            Đang tải lịch sử luyện tập…
          </p>
        )}
        {current?.error && (
          <section className={studyPanel}>
            <p role="alert" className="text-rose-200">
              {current.error}
            </p>
            <button
              className={`${studySecondary} mt-3`}
              onClick={() => setRetry((value) => value + 1)}
            >
              Tải lại lịch sử
            </button>
          </section>
        )}
        {history?.length === 0 && (
          <section className={studyPanel}>
            <h2 className="text-xl font-semibold">Chưa có lịch sử luyện tập</h2>
            <p className="mt-2 text-slate-300">
              Luyện một ký hiệu với hồ sơ {user?.display_name} để bắt đầu nhận
              gợi ý ôn tập.
            </p>
            <Link
              className={`${studyButton} mt-4`}
              to="/hoc/static?from=review"
            >
              Luyện ký hiệu tĩnh
            </Link>
          </section>
        )}

        {!!history?.length && review && (
          <>
            <section
              aria-label="Thống kê các lượt gần đây"
              className="grid grid-cols-2 gap-3 sm:grid-cols-4"
            >
              {(
                [
                  ["Lượt gần đây", history.length],
                  ["Đúng", review.correct],
                  ["Sai", review.wrong],
                  ["AI chưa chấm", review.ungraded],
                ] as const
              ).map(([label, value]) => (
                <div className={studyPanel} key={label}>
                  <p className="text-sm text-slate-300">{label}</p>
                  <p className="mt-1 text-3xl font-bold tabular-nums text-amber-100">
                    {value}
                  </p>
                </div>
              ))}
            </section>
            {review.errors.length > 0 && (
              <section className={studyPanel}>
                <h2 className="text-xl font-semibold">Lỗi hay gặp</h2>
                <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {review.errors.map(([error, count]) => (
                    <div
                      key={error}
                      className="rounded-xl border border-slate-700 bg-slate-950/55 p-3"
                    >
                      <dt className="text-sm text-slate-300">
                        {errorLabels[error]}
                      </dt>
                      <dd className="mt-1 font-semibold text-amber-100">
                        {count} lượt
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {catalog.error ? (
              <section className={studyPanel}>
                <p role="alert">{catalog.error}</p>
                <button
                  className={`${studySecondary} mt-3`}
                  onClick={catalog.retry}
                >
                  Tải lại bài học
                </button>
              </section>
            ) : !catalog.items ? (
              <p role="status">Đang đối chiếu lịch sử với bài học…</p>
            ) : (
              <section>
                <h2 className="text-xl font-semibold text-amber-100">
                  {review.suggestions.length
                    ? `Ôn ${review.suggestions.length} ký hiệu bạn hay nhầm`
                    : "Gợi ý ôn tập"}
                </h2>
                {review.suggestions.length === 0 ? (
                  <p className="mt-2 text-slate-300">
                    {review.wrong
                      ? "Chưa có bài luyện tương ứng với các ký hiệu làm sai trong lịch sử gần đây."
                      : "Chưa có ký hiệu làm sai trong các lượt gần đây."}
                  </p>
                ) : (
                  <div className="mt-3 grid gap-3 md:grid-cols-3">
                    {review.suggestions.map((item) => (
                      <article
                        key={item.href}
                        className={`${studyPanel} flex min-w-0 flex-col gap-3`}
                      >
                        <div>
                          <h3 className="text-xl font-bold text-amber-100">
                            {item.name}
                          </h3>
                          <p className="mt-1 text-slate-200">
                            {item.error ?? "Ký hiệu cần luyện thêm"}
                          </p>
                          <p className="mt-1 text-sm text-slate-400">
                            Sai {item.wrong}/{item.total} lượt chấm gần đây
                          </p>
                        </div>
                        {item.detail && (
                          <p className="text-sm text-slate-300">
                            {item.detail}
                          </p>
                        )}
                        {!!item.related.length && (
                          <div>
                            <p className="mb-2 text-sm text-slate-300">
                              Ký hiệu dễ nhầm
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {item.related.map((related) => (
                                <Link
                                  to={`${related.href}?from=review`}
                                  className={studySecondary}
                                  key={related.href}
                                >
                                  {related.name}
                                </Link>
                              ))}
                            </div>
                          </div>
                        )}
                        <Link
                          to={`${item.href}?from=review`}
                          className={`${studyButton} mt-auto self-start`}
                        >
                          Luyện lại {item.name.toLowerCase()}
                        </Link>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}

            <section className={studyPanel}>
              <h2 className="text-xl font-semibold">Lịch sử luyện tập</h2>
              <ul className="mt-3 divide-y divide-white/10">
                {history.slice(0, 10).map((entry) => {
                  const target = review.historyLinks.get(entry.lesson_item_id);
                  return (
                    <li
                      key={entry.attempt_id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3"
                    >
                      <div>
                        {target ? (
                          <Link
                            className="font-semibold hover:text-amber-200"
                            to={`${target.href}?from=review`}
                          >
                            {target.name}
                          </Link>
                        ) : (
                          <strong>
                            {entry.sign_label ||
                              entry.lesson_title ||
                              "Ký hiệu"}
                          </strong>
                        )}
                        {!!entry.errors.length && (
                          <p className="text-sm text-slate-300">
                            {[...new Set(entry.errors)]
                              .map((type) => errorLabels[type])
                              .join(" · ")}
                          </p>
                        )}
                      </div>
                      <div className="text-sm text-slate-300">
                        {entry.is_correct === true
                          ? "Đúng"
                          : entry.is_correct === false
                            ? "Sai"
                            : "Chưa chấm"}
                        {" · "}
                        {Number.isNaN(Date.parse(entry.created_at))
                          ? "-"
                          : date.format(new Date(entry.created_at))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </>
        )}
      </div>
    </StudyShell>
  );
}
