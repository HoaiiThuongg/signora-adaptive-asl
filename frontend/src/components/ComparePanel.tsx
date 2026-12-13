import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getReferenceHand,
  isAiSkeleton,
  skeletonToHand,
  type AiSkeleton,
} from "../data/referenceHands";
import { drawPath, drawSkeleton, SEV_COLOR } from "../lib/drawHand";
import {
  computeWordBounds,
  drawWordReferenceFrame,
  findWorstWordFrame,
} from "../lib/drawWordSkeleton";
import { signPhoto, signPhotoLandmarks } from "../lib/signPhotos";
import { drawJointHand, jointStatus } from "../lib/jointStatus";
import { flipReferenceFor } from "../lib/vision";
import { isDebug } from "../lib/debug";
import type { ComponentDeviations, HandPoint } from "../lib/compare";
import type { AttemptErrorPayload } from "../api/types";
import type { FeedbackItem, WordReferenceVisual } from "../api/ai";

// Panel đối chiếu cấp 2 (Feedback_generation.md): khung BẠN (snapshot camera + skeleton
// đánh dấu) cạnh khung MẪU CHUẨN (skeleton mẫu), dưới là phần chẩn đoán. Dùng AI thì
// chẩn đoán lấy từ aiFeedback (hint + highlight_landmarks + details, F4); đường mock
// (AI không hỗ trợ ký hiệu) giữ 4 dòng độ lệch đo trên FE (computeDeviations).
export interface ComparePanelProps {
  signLabel: string;
  itemType: "static" | "dynamic";
  youCanvas: HTMLCanvasElement | null; // snapshot camera đã lật gương sẵn
  userLandmarks: HandPoint[] | null; // landmarks khung gốc (chưa lật)
  userWristPath: [number, number][] | null; // quỹ đạo cổ tay người học (từ 15 khung capture)
  deviations: ComponentDeviations;
  errors: AttemptErrorPayload[];
  aiFeedback?: FeedbackItem | null;
  // Khung xương mẫu thật của AI (visual.landmarks gần nhất cho ký hiệu này); có thì vẽ
  // khung MẪU CHUẨN bằng nó thay cho tay mock của referenceHands.
  aiReference?: AiSkeleton | null;
  // Chuỗi 12 frame mẫu của AI cho từ động (visual.type === 'reference_word_sequence').
  wordReference?: WordReferenceVisual | null;
  // Chuỗi khung xương phát lại lượt vừa làm của người học (đồng bộ nhịp với wordReference).
  userWordReplay?: WordReferenceVisual | null;
  // Tay người học đã chọn: ảnh mẫu là tay phải chụp từ phía trước, camera lại ở chế độ
  // gương, nên với tay phải phải lật ngang ảnh mẫu cho cùng chiều với "Tay bạn".
  hand?: "Left" | "Right" | null;
  // Cấp phản hồi hiện tại: ở Cấp 3 câu gợi ý đã nằm trong khung hướng dẫn, không lặp ở đây.
  level?: number | null;
}

// Dòng chỉ đúng chỗ đặt ngón cái cho các chữ nắm tay dễ nhầm (Cấp 2).
const THUMB_NOTES: Record<string, string> = {
  M: "Đầu ngón cái ló ra giữa ngón áp út và ngón út.",
  N: "Đầu ngón cái ló ra giữa ngón giữa và ngón áp út.",
};

const USER_STROKE = "rgba(249, 168, 212, 0.85)";
const REF_STROKE = "#8B7CF6";

const COMPONENT_NAME: Record<AttemptErrorPayload["type"], string> = {
  handshape: "Hình bàn tay",
  orientation: "Hướng lòng bàn tay",
  location: "Vị trí bàn tay",
  movement: "Chuyển động",
};

export default function ComparePanel(props: ComparePanelProps) {
  const debug = isDebug();
  const {
    signLabel,
    itemType,
    youCanvas,
    userLandmarks,
    userWristPath,
    deviations,
    errors,
    aiFeedback,
    aiReference,
    wordReference,
    userWordReplay,
    hand,
    level,
  } = props;
  const photoRef = useRef<HTMLCanvasElement>(null);
  const photoLandmarks = useMemo(
    () => signPhotoLandmarks(signLabel),
    [signLabel],
  );
  const thumbNote = THUMB_NOTES[signLabel.toUpperCase()] ?? null;
  const photo = itemType === "static" ? signPhoto(signLabel) : null;
  // Nhớ ảnh nào tải lỗi (không cần effect reset khi đổi chữ).
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  const showPhoto = !!photo && failedPhoto !== photo;
  const hasWordRef = itemType === "dynamic" && !!wordReference?.frames?.length;
  const hasUserReplay = hasWordRef && !!userWordReplay?.frames?.length;
  const [replayPaused, setReplayPaused] = useState(false);
  const [replayPhase, setReplayPhase] = useState(0);
  const [jumpSeq, setJumpSeq] = useState(0);
  const replayOffsetRef = useRef(0);
  const worst = useMemo(
    () =>
      hasUserReplay && userWordReplay && wordReference
        ? findWorstWordFrame(
            userWordReplay.frames,
            wordReference.frames,
            flipReferenceFor(hand),
          )
        : null,
    [hasUserReplay, userWordReplay, wordReference, hand],
  );

  // Khớp nào đúng (xanh lá) / sai (đỏ): ngón AI bảo sửa + loại lỗi (sai hướng -> lòng bàn tay đỏ,
  // sai vị trí -> cổ tay đỏ). Dùng chung cho "Tay bạn" và "Tay mẫu" để so từng khớp.
  const status = useMemo(() => {
    const COMPONENT = {
      H: "handshape",
      O: "orientation",
      L: "location",
      M: "movement",
    } as const;
    const types = new Set(errors.map((e) => e.type));
    if (aiFeedback?.component) types.add(COMPONENT[aiFeedback.component]);
    return jointStatus(aiFeedback?.highlight_landmarks ?? [], [...types]);
  }, [errors, aiFeedback]);

  // Khung xương vẽ thẳng lên ảnh tay mẫu; tô cùng các ngón AI bảo sửa như trên tay người học.
  useEffect(() => {
    const c = photoRef.current;
    if (!c || !showPhoto || !photoLandmarks) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const S = (c.width = c.height = 512);
    ctx.clearRect(0, 0, S, S);
    drawJointHand(
      ctx,
      photoLandmarks.map(([x, y]) => ({ x: x * S, y: y * S })),
      status,
      1,
    );
  }, [showPhoto, photoLandmarks, status]);
  const youRef = useRef<HTMLCanvasElement>(null);
  const refRef = useRef<HTMLCanvasElement>(null);

  const refHand = useMemo(() => getReferenceHand(signLabel), [signLabel]);
  const aiRefPoints = useMemo(
    () => (isAiSkeleton(aiReference) ? skeletonToHand(aiReference) : null),
    [aiReference],
  );
  const refPoints = aiRefPoints ?? refHand.points;
  // drawSkeleton/drawPath đã lật gương sẵn (hợp tay phải). Tay trái: lật lại để mẫu cùng chiều
  // với tay người học - cùng quy tắc với ảnh tay mẫu (flipReferenceFor).
  const unflipRef = !flipReferenceFor(hand);
  const refDraw = useMemo(
    () =>
      unflipRef ? refPoints.map((p) => ({ ...p, x: 1 - p.x })) : refPoints,
    [refPoints, unflipRef],
  );
  const sevOf = useCallback(
    (t: AttemptErrorPayload["type"]) =>
      errors.find((e) => e.type === t)?.severity ?? null,
    [errors],
  );
  const isDynamic = itemType === "dynamic";
  const refPath = useMemo(
    () =>
      isDynamic && refHand.wrist_path
        ? unflipRef
          ? refHand.wrist_path.map(([x, y]) => [1 - x, y] as [number, number])
          : refHand.wrist_path
        : null,
    [isDynamic, refHand, unflipRef],
  );

  useEffect(() => {
    const you = youRef.current;
    const ref = refRef.current;
    if (!you || !ref) return;

    // --- Khung BẠN ---
    const yctx = you.getContext("2d");
    if (yctx && !hasUserReplay) {
      const w = (you.width = youCanvas?.width ?? 480);
      const h = (you.height = youCanvas?.height ?? 480);
      yctx.clearRect(0, 0, w, h);
      if (youCanvas) yctx.drawImage(youCanvas, 0, 0);
      else {
        yctx.fillStyle = "#1E1B2E";
        yctx.fillRect(0, 0, w, h);
      }
      if (userLandmarks) {
        // Landmark khung gốc (chưa lật) -> lật x cho khớp ảnh camera đã lật gương.
        drawJointHand(
          yctx,
          userLandmarks.map((p) => ({ x: (1 - p.x) * w, y: p.y * h })),
          status,
          Math.max(w, h) / 512,
        );
      }
      if (isDynamic && userWristPath)
        drawPath(yctx, w, h, userWristPath, USER_STROKE, false);
      if (isDynamic && !hasWordRef && refPath)
        drawPath(yctx, w, h, refPath, REF_STROKE, true);
    }

    // --- Khung MẪU CHUẨN ---
    const rctx = ref.getContext("2d");
    if (rctx && !hasWordRef) {
      const w = (ref.width = 480);
      const h = (ref.height = 480);
      rctx.fillStyle = "#1E1B2E";
      rctx.fillRect(0, 0, w, h);
      const hs = sevOf("handshape");
      drawSkeleton(rctx, w, h, refDraw, REF_STROKE, {
        color: hs ? SEV_COLOR[hs] : undefined,
        jointDots: hs !== null,
        orientationArrow: sevOf("orientation") !== null,
        locationRingAnchor: null,
      });
      if (isDynamic && refPath) drawPath(rctx, w, h, refPath, REF_STROKE, true);
    }
  }, [
    youCanvas,
    userLandmarks,
    userWristPath,
    signLabel,
    itemType,
    errors,
    deviations,
    refHand,
    refDraw,
    refPath,
    sevOf,
    isDynamic,
    hasWordRef,
    hasUserReplay,
    aiFeedback,
    status,
  ]);

  useEffect(() => {
    const ref = refRef.current;
    const you = youRef.current;
    const refFrames = wordReference?.frames;
    if (!hasWordRef || !refFrames?.length) return;
    const flipX = flipReferenceFor(hand);
    const refBounds = computeWordBounds(refFrames, flipX);

    const userFrames = hasUserReplay ? (userWordReplay?.frames ?? null) : null;

    const rctx = ref ? ref.getContext("2d") : null;
    if (rctx && ref) {
      ref.width = 480;
      ref.height = 480;
    }
    const yctx = userFrames && you ? you.getContext("2d") : null;
    if (yctx && you) {
      you.width = 480;
      you.height = 480;
    }
    const userBounds = userFrames
      ? computeWordBounds(userFrames, true)
      : undefined;

    const cycleMs = 2600;
    const start = performance.now() - replayOffsetRef.current * cycleMs;
    let raf = 0;
    const render = (now: number) => {
      const progress = replayPaused
        ? replayOffsetRef.current
        : ((now - start) % cycleMs) / cycleMs;
      replayOffsetRef.current = progress;
      const phase = progress < 0.33 ? 0 : progress < 0.67 ? 1 : 2;
      setReplayPhase((prev) => (prev === phase ? prev : phase));

      if (rctx) {
        drawWordReferenceFrame(rctx, 480, 480, refFrames, progress, {
          flipX,
          errorComponent: aiFeedback?.component ?? null,
          highlightLandmarks: aiFeedback?.highlight_landmarks,
          bounds: refBounds,
        });
      }
      if (yctx && userFrames) {
        drawWordReferenceFrame(yctx, 480, 480, userFrames, progress, {
          flipX: true,
          errorComponent: aiFeedback?.component ?? null,
          highlightLandmarks: aiFeedback?.highlight_landmarks,
          primaryStroke: "rgba(249, 168, 212, 0.92)",
          otherStroke: "rgba(196, 181, 253, 0.72)",
          bounds: userBounds,
        });
      }

      if (!replayPaused) raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [
    hasWordRef,
    hasUserReplay,
    wordReference,
    userWordReplay,
    hand,
    aiFeedback,
    replayPaused,
    jumpSeq,
  ]);

  // Người học chỉ cần biết "ổn" hay "cần sửa"; số đo chỉ hiện ở chế độ debug.
  const line = (t: AttemptErrorPayload["type"], value: string) => {
    const sev = sevOf(t);
    const cls = sev ? `compare-sev-${sev}` : "compare-sev-ok";
    const mark = sev ? "❌" : "✓";
    const note = (sev ? "cần sửa" : "ổn") + (debug ? ` (${value})` : "");
    return (
      <li key={t} className={cls}>
        {mark} <b>{COMPONENT_NAME[t]}</b> - {note}
      </li>
    );
  };

  // details của AI = đặc trưng lệch nhất (feature, finger, reference, actual, unit).
  const aiDetails = (aiFeedback?.details ?? null) as Record<
    string,
    unknown
  > | null;
  const fmt = (v: unknown) =>
    typeof v === "number" ? String(Math.round(v * 100) / 100) : String(v ?? "");

  return (
    <div className="section-card compare-panel">
      <div
        className="row"
        style={{
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.6rem",
        }}
      >
        <h3 style={{ margin: 0 }}>
          So tay bạn với tay mẫu - {itemType === "static" ? "chữ" : "từ"}{" "}
          {signLabel}
        </h3>
        {hasWordRef && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.45rem",
              fontSize: "0.78rem",
            }}
          >
            {hasUserReplay && worst && (
              <button
                type="button"
                className="level3-pause"
                onClick={() => {
                  replayOffsetRef.current = worst.progress;
                  setReplayPhase(worst.phase);
                  setReplayPaused(true);
                  setJumpSeq((v) => v + 1);
                }}
              >
                Xem chỗ lệch nhất
              </button>
            )}
            <span style={{ color: "#cbd5e1" }}>
              {(["Đầu", "Giữa", "Cuối"] as const).map((label, idx) => (
                <span key={label}>
                  {idx > 0 ? " · " : ""}
                  <b
                    style={{
                      color: replayPhase === idx ? "#fde68a" : "#64748b",
                    }}
                  >
                    {label}
                  </b>
                </span>
              ))}
            </span>
            <button
              type="button"
              className="level3-pause"
              onClick={() => setReplayPaused((p) => !p)}
            >
              {replayPaused ? "Chạy tiếp" : "Dừng"}
            </button>
          </div>
        )}
      </div>
      <div className="compare-grid">
        <div>
          <div className="compare-frame">
            <canvas ref={youRef} />
          </div>
          <div className="compare-label">
            {hasUserReplay ? "Động tác của bạn" : "Tay bạn"}
          </div>
          {!hasUserReplay && (!youCanvas || !userLandmarks) ? (
            <p
              className="muted"
              style={{ margin: "0.25rem 0 0", fontSize: "0.8rem" }}
            >
              mình chưa rõ tay bạn
            </p>
          ) : null}
        </div>
        <div>
          <div
            className={`compare-frame${showPhoto ? " compare-frame-photo" : ""}`}
          >
            {showPhoto && (
              // Lật cả ảnh lẫn khung xương cùng lúc để luôn khớp nhau.
              <div
                className="compare-photo"
                style={
                  flipReferenceFor(hand)
                    ? { transform: "scaleX(-1)" }
                    : undefined
                }
              >
                <img
                  src={photo!}
                  alt={`Tay mẫu chữ ${signLabel}`}
                  onError={() => setFailedPhoto(photo)}
                />
                {photoLandmarks && <canvas ref={photoRef} />}
              </div>
            )}
            {/* Canvas luôn được gắn vì effect vẽ cả hai khung cần refRef; ẩn khi có ảnh. */}
            <canvas
              ref={refRef}
              style={showPhoto ? { display: "none" } : undefined}
            />
          </div>
          <div className="compare-label" style={{ color: REF_STROKE }}>
            {hasWordRef ? "Mẫu động tác" : "Tay mẫu"}
          </div>
        </div>
      </div>
      {debug &&
        (aiRefPoints ? (
          <p
            className="muted"
            style={{ margin: "0.5rem 0 0", fontSize: "0.8rem" }}
          >
            (khung xương trung vị từ dữ liệu người ký thật - AI gửi)
          </p>
        ) : (
          refHand.is_fallback && (
            <p
              className="muted"
              style={{ margin: "0.5rem 0 0", fontSize: "0.8rem" }}
            >
              (mẫu dự phòng - ký hiệu này chưa có dữ liệu mẫu chuẩn)
            </p>
          )
        ))}
      {thumbNote && <p className="compare-note">👉 {thumbNote}</p>}
      {level === 3 ? null : aiFeedback ? (
        <div className="compare-list" style={{ margin: "0.5rem 0 0" }}>
          <p style={{ fontWeight: 700, margin: 0 }}>{aiFeedback.message}</p>
          {aiFeedback.hint && (
            <p className="muted" style={{ margin: "0.25rem 0 0" }}>
              {aiFeedback.hint}
            </p>
          )}
          {debug && aiDetails?.feature ? (
            <p
              className="muted"
              style={{ margin: "0.25rem 0 0", fontSize: "0.8rem" }}
            >
              Sai nhất: {String(aiDetails.feature)}
              {aiDetails.finger ? ` · ${String(aiDetails.finger)}` : ""}
              {aiDetails.reference !== undefined &&
              aiDetails.actual !== undefined
                ? ` - mẫu ${fmt(aiDetails.reference)}, bạn ${fmt(aiDetails.actual)} ${String(aiDetails.unit ?? "")}`
                : ""}
            </p>
          ) : null}
        </div>
      ) : (
        <ul className="compare-list">
          {line(
            "handshape",
            `~${Math.round(deviations.handshape_pct)}% kích thước tay`,
          )}
          {line("orientation", `~${Math.round(deviations.orientation_deg)}°`)}
          {line(
            "location",
            `~${Math.round(deviations.location_pct)}% kích thước tay`,
          )}
          {isDynamic &&
            line(
              "movement",
              deviations.movement_pct !== null
                ? `~${Math.round(deviations.movement_pct)}%`
                : "không đo được",
            )}
        </ul>
      )}
    </div>
  );
}
