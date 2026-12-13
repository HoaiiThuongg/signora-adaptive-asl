import { useState } from "react";
import {
  ADAPTIVE_QUESTIONS,
  USABILITY_QUESTIONS,
  type QuestionnaireStats,
} from "../api/study";
import { adaptiveQuestions, usabilityQuestions } from "../lib/studyQuestions";

const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const findings = [
  ["Dễ làm quen và thao tác", ["learnability", "efficiency"]],
  ["Theo dõi bài luyện", ["effectiveness", "clarity"]],
  ["Hình thức và độ cuốn hút", ["appearance", "engagement"]],
  [
    "Phản hồi thích ứng",
    ["adaptive_actionable", "adaptive_timing", "adaptive_detail"],
  ],
] as const;

export default function StudyQuestionnaireStats({
  versions,
}: {
  versions: Record<"1" | "2", QuestionnaireStats>;
}) {
  const [selected, setSelected] = useState<"1" | "2" | null>(null);
  const version =
    selected ??
    (versions["2"].responses || !versions["1"].responses ? "2" : "1");
  const stats = versions[version];
  const groups = [
    {
      title: "Trải nghiệm giao diện (HCI)",
      icon: "◇",
      current: usabilityQuestions,
      legacy: USABILITY_QUESTIONS,
    },
    {
      title: "Phản hồi thích ứng",
      icon: "✦",
      current: adaptiveQuestions,
      legacy: ADAPTIVE_QUESTIONS,
    },
  ];
  const metrics = new Map(
    [...usabilityQuestions, ...adaptiveQuestions].map((question) => [
      question.key,
      question.metric,
    ]),
  );
  if (version === "1") {
    // The earlier survey asked about different aspects under these keys.
    metrics.set("effectiveness", "Biết các ký hiệu còn lại");
    metrics.set("clarity", "Độ rõ của hướng dẫn và phản hồi");
    metrics.set("adaptive_detail", "Mức chi tiết phù hợp");
  }

  return (
    <section
      className="mt-7 space-y-5 border-t border-white/10 pt-5"
      aria-labelledby="questionnaire-results"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3
            id="questionnaire-results"
            className="text-lg font-semibold text-amber-100"
          >
            Kết quả thử nghiệm ban đầu
          </h3>
          <p className="mt-1 text-sm text-slate-300">
            {stats.responses} phiếu · n là số người chấm điểm cho từng câu.
          </p>
        </div>
        <label className="text-sm text-slate-200">
          Phiên bản khảo sát
          <select
            className="ml-2 rounded-lg border border-slate-600 bg-slate-950 px-2 py-1.5"
            value={version}
            onChange={(event) =>
              setSelected(event.target.value === "1" ? "1" : "2")
            }
          >
            <option value="2">Bản mới ({versions["2"].responses})</option>
            <option value="1">Bản cũ ({versions["1"].responses})</option>
          </select>
        </label>
      </div>
      {stats.responses === 0 ? (
        <p className="text-sm text-slate-300">
          Chưa có phản hồi cho phiên bản này.
        </p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            {findings.map(([title, keys]) => {
              const measured = keys.flatMap((key) => {
                const stat = stats.items[key];
                return stat?.mean == null
                  ? []
                  : [
                      {
                        metric: metrics.get(key),
                        mean: stat.mean,
                        count: stat.count,
                      },
                    ];
              });
              if (!measured.length) return null;
              const allHigh = measured.every(({ mean }) => mean >= 4);
              return (
                <div
                  key={title}
                  className="rounded-xl border border-white/10 bg-slate-950/45 p-3"
                >
                  <h4 className="font-semibold">
                    {title}
                    {allHigh && (
                      <span className="ml-2 text-xs font-normal text-emerald-200">
                        Điểm từ 4/5 trở lên
                      </span>
                    )}
                  </h4>
                  <p className="mt-1 text-sm text-slate-300">
                    {measured
                      .map(
                        ({ metric, mean, count }) =>
                          `${metric} ${number.format(mean)}/5 (n=${count})`,
                      )
                      .join(" · ")}
                    .
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-sm text-slate-300">
            Các điểm phản ánh cảm nhận của người trả lời. Kết quả sửa ký hiệu
            nằm ở bảng Fixed và Adaptive phía trên.
          </p>
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {groups.map(({ title, icon, current, legacy }) => {
              const questions =
                version === "2"
                  ? current
                  : legacy.map(([key, prompt]) => ({ key, prompt }));
              return (
                <section
                  key={title}
                  className="rounded-xl border border-white/10 bg-slate-950/35 p-3"
                >
                  <h4 className="mb-2 font-semibold text-amber-100">
                    <span aria-hidden="true" className="mr-2">
                      {icon}
                    </span>
                    {title}
                  </h4>
                  {questions.map(({ key, prompt }) => {
                    const stat = stats.items[key];
                    const score = stat?.mean;
                    return (
                      <details
                        key={key}
                        className="border-t border-white/10 py-2.5"
                      >
                        <summary className="cursor-pointer rounded-sm text-sm text-slate-200 focus-visible:outline-2 focus-visible:outline-amber-200">
                          <span className="ml-1 inline-flex w-[calc(100%-1.2rem)] items-baseline justify-between gap-2">
                            <span>{metrics.get(key)}</span>
                            <strong className="whitespace-nowrap text-amber-100">
                              {score == null
                                ? "-"
                                : `${number.format(score)}/5`}{" "}
                              <small className="font-normal text-slate-300">
                                (n={stat?.count ?? 0})
                              </small>
                            </strong>
                          </span>
                          <span
                            className="ml-4 mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-700"
                            aria-hidden="true"
                          >
                            <span
                              className="block h-full rounded-full bg-amber-300"
                              style={{ width: `${(score ?? 0) * 20}%` }}
                            />
                          </span>
                        </summary>
                        <p className="ml-4 mt-2 text-sm text-slate-300">
                          {prompt}
                        </p>
                        <dl className="ml-4 mt-2 grid grid-cols-5 gap-1 text-center text-xs">
                          {(stat?.distribution ?? [0, 0, 0, 0, 0]).map(
                            (count, index) => (
                              <div
                                key={index}
                                className="rounded-lg bg-slate-800 p-1.5"
                              >
                                <dt>Mức {index + 1}</dt>
                                <dd className="mt-0.5 font-semibold text-amber-100">
                                  {count}
                                </dd>
                              </div>
                            ),
                          )}
                        </dl>
                        {!!stat?.not_applicable && (
                          <p className="ml-4 mt-2 text-xs text-slate-300">
                            Chưa gặp tình huống này: {stat.not_applicable}
                          </p>
                        )}
                      </details>
                    );
                  })}
                </section>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
