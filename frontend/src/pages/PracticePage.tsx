import {
  CLIP_DURATION_MS,
  COUNTDOWN_STEP_MS,
  isCaptureSpace,
  VCaptureTrigger,
} from "../lib/captureTrigger";
import LearnerProfile from "../components/LearnerProfile";
import { getLocalUser, saveLocalUser } from "../lib/learnerProfile";
import { captureHand } from "../lib/captureHand";
import RecognitionHandPicker from "../components/RecognitionHandPicker";
import StarryCelebration from "../components/StarryCelebration";
import PracticeSuggestionCard from "../components/PracticeSuggestionCard";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { motion, useIsPresent, useReducedMotion } from "framer-motion";
import {
  getFeedback,
  getWordCapabilities,
  getWordFeedback,
  getWordReference,
  isStaticReferenceVisual,
  isWordReferenceVisual,
  type AiFrame,
  type ComponentStatus,
  type FeedbackHistory,
  type FeedbackItem,
  type FeedbackResponse,
  type FeedbackVisual,
  type WordReferenceVisual,
} from "../api/ai";
import { api } from "../api/client";
import type {
  AttemptPayload,
  FeedbackMode,
  LessonItem,
  User,
} from "../api/types";
import type { LearningSign } from "../data/learningSigns";
import {
  dynamicLabelKey,
  isMotionLetter,
  matchSign,
  type LearningMode,
} from "../lib/learning";
import { usePracticeCamera } from "../lib/usePracticeCamera";
import {
  flipReferenceFor,
  type HandTracker,
  type RecognitionHand,
  type TrackerState,
} from "../lib/vision";
import {
  buildUserWordReplay,
  computeWordBounds,
  drawWordReferenceFrame,
} from "../lib/drawWordSkeleton";
import { getMovementActionLabel } from "../lib/drawLiveWordOverlay";
import { useLearningCatalog } from "../lib/useLearningCatalog";
import {
  PracticeCapture,
  isNewPose,
  sampleFrame,
  type PracticeFrame,
} from "../lib/practiceCapture";
import { computeDeviations } from "../lib/compare";
import { getReferenceHand } from "../data/referenceHands";
import type { ComparePanelProps } from "../components/ComparePanel";

const ComparePanel = lazy(() => import("../components/ComparePanel"));
const Level3Guide = lazy(() => import("../components/Level3Guide"));

const actionClass =
  "inline-flex items-center justify-center rounded-full bg-amber-200 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50";

type Result = {
  message: string;
  details?: string[];
  round: number;
  autoRetry?: boolean;
  feedback?: FeedbackItem;
  level?: 1 | 2 | 3 | null;
  reference?: FeedbackVisual;
  hand?: AiFrame["handedness"];
  userWristPath?: [number, number][] | null;
  userWordReplay?: WordReferenceVisual | null;
  componentStatuses?: Partial<
    Record<"H" | "L" | "O" | "M", ComponentStatus>
  > | null;
  diagnosisSource?: FeedbackResponse["diagnosis_source"];
  practiceSuggestion?: FeedbackResponse["practice_suggestion"];
  comparison?: Pick<
    ComparePanelProps,
    "youCanvas" | "userLandmarks" | "deviations" | "errors"
  >;
};
export default function PracticePanel({
  mode,
  sign,
}: {
  mode: LearningMode;
  sign: LearningSign;
}) {
  const isPresent = useIsPresent();
  const reducedMotion = useReducedMotion();
  const { camera, videoRef, retry } = usePracticeCamera(isPresent);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trackerRef = useRef<HandTracker | null>(null);
  const onFrameRef = useRef<((state: TrackerState) => void) | null>(null);
  const referenceByItem = useRef(new Map<number, FeedbackVisual>());
  const [round, setRound] = useState(0);
  const [celebration, setCelebration] = useState(0);
  const guideVideoRef = useRef<HTMLVideoElement>(null);
  const [guidePaused, setGuidePaused] = useState(false);
  const runRef = useRef(0);
  const gradingRequest = useRef<AbortController | null>(null);
  const catalog = useLearningCatalog();
  const [user, setUser] = useState(getLocalUser);
  const [feedbackMode, setFeedbackMode] = useState<FeedbackMode>("adaptive");
  const [attempt, setAttempt] = useState<{
    signId: string;
    status: string | null;
    result: Result | null;
  }>({
    signId: sign.id,
    status: null,
    result: null,
  });
  const [tracking, setTracking] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  const [trackingRequest, setTrackingRequest] = useState(0);
  const [recognitionHand, setRecognitionHand] =
    useState<RecognitionHand>("Right");
  const [holisticStatus, setHolisticStatus] = useState({
    leftHand: false,
    rightHand: false,
    pose: false,
    face: false,
  });
  const holisticStatusRef = useRef(holisticStatus);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const setCaptureProgress = (value: number) => {
    if (progressBarRef.current) {
      progressBarRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, value))})`;
    }
  };
  const [captureMode, setCaptureMode] = useState<"countdown" | "auto">(
    "countdown",
  );
  const [countdownState, setCountdownState] = useState<{
    stage: "idle" | "countdown" | "recording" | "grading";
    count: number;
  }>({ stage: "idle", count: 3 });
  const [recordedCount, setRecordedCount] = useState(0);
  const manualCaptureRef = useRef<{
    active: boolean;
    startedAt: number;
    frames: PracticeFrame[];
  }>({ active: false, startedAt: 0, frames: [] });
  const [previewSkeleton, setPreviewSkeleton] = useState<{
    label: string;
    visual: WordReferenceVisual;
  } | null>(null);
  const [showSkeletonPreview, setShowSkeletonPreview] = useState(false);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [showCameraGuide, setShowCameraGuide] = useState(true);
  const [activeWordOverlay, setActiveWordOverlay] = useState<{
    component: "H" | "L" | "O" | "M";
    frames: WordReferenceVisual["frames"];
    highlightLandmarks: number[];
    label: string;
    targetLabel?: string;
  } | null>(null);
  const [locationMatched, setLocationMatched] = useState(false);
  if (attempt.signId !== sign.id) {
    setCelebration(0);
    setGuidePaused(false);
    setAttempt({ signId: sign.id, status: null, result: null });
    setCountdownState({ stage: "idle", count: 3 });
    setRecordedCount(0);
    setShowSkeletonPreview(false);
    setActiveWordOverlay(null);
    setLocationMatched(false);
  }
  const { status, result } = attempt;
  const canRetry = result?.round === round && !result.autoRetry;
  const setStatus = (message: string | null) =>
    setAttempt((current) => ({ ...current, status: message }));
  const setResult = (value: Result) =>
    setAttempt({ signId: sign.id, status: null, result: value });
  const item =
    catalog.items && matchSign(catalog.items, mode, sign.id, sign.code);
  const motionLetter =
    mode === "dynamic" && isMotionLetter(item?.sign_label ?? sign.code);
  const wordMode = mode === "dynamic" && !motionLetter;
  const steps = item?.steps.length
    ? item.steps.map((step) => step.text)
    : (sign.steps ?? []);
  const demoVideo = item?.media.demo_video;

  const activePreviewSkeleton =
    mode === "dynamic" && item && previewSkeleton?.label === item.sign_label
      ? previewSkeleton.visual
      : null;

  useEffect(() => {
    if (mode !== "dynamic" || !item) return;
    let active = true;
    const label = item.sign_label;
    void getWordReference(label).then((vis) => {
      if (active && vis) setPreviewSkeleton({ label, visual: vis });
    });
    return () => {
      active = false;
    };
  }, [mode, item]);

  useEffect(() => {
    const canvas = previewCanvasRef.current;
    const frames = activePreviewSkeleton?.frames;
    if (!isPresent || !showSkeletonPreview || !canvas || !frames?.length)
      return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = (canvas.width = 220);
    const h = (canvas.height = 220);
    const flipX = flipReferenceFor(recognitionHand);
    const bounds = computeWordBounds(frames, flipX);
    const start = performance.now();
    let raf = 0;
    const draw = (now: number) => {
      const progress = ((now - start) % 2600) / 2600;
      drawWordReferenceFrame(ctx, w, h, frames, progress, {
        flipX,
        bounds,
      });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [isPresent, showSkeletonPreview, activePreviewSkeleton, recognitionHand]);

  useEffect(() => {
    let active = true;
    void api.getFeedbackMode().then(
      (value) => {
        if (active) setFeedbackMode(value);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [mode]);

  useLayoutEffect(() => {
    const tracker = trackerRef.current;
    if (!isPresent) {
      tracker?.setSampling(false);
      guideVideoRef.current?.pause();
    }
    if (tracker) {
      tracker.highlightLandmarks = [];
      tracker.referenceVisual = null;
      tracker.wordOverlay = null;
      tracker.onLocationTargetMatch = null;
    }
    return () => {
      runRef.current += 1;
      onFrameRef.current = null;
      gradingRequest.current?.abort();
    };
  }, [sign.id, isPresent, camera.status]);

  useEffect(() => {
    const tracker = trackerRef.current;
    if (!tracker || tracking !== "ready") return;
    if (mode === "dynamic" && showCameraGuide && activeWordOverlay) {
      tracker.wordOverlay = {
        component: activeWordOverlay.component,
        frames: activeWordOverlay.frames,
        highlightLandmarks: activeWordOverlay.highlightLandmarks,
        targetLabel: activeWordOverlay.targetLabel,
      };
      tracker.onLocationTargetMatch = (matched) => setLocationMatched(matched);
    } else {
      tracker.wordOverlay = null;
      tracker.onLocationTargetMatch = null;
    }
    return () => {
      tracker.wordOverlay = null;
      tracker.onLocationTargetMatch = null;
    };
  }, [mode, showCameraGuide, activeWordOverlay, tracking]);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!isPresent || camera.status !== "ready" || !video || !canvas) return;
    let cancelled = false;
    let tracker: HandTracker | undefined;

    async function startOverlay() {
      if (!video || !canvas) return;
      try {
        const { HandTracker } = await import("../lib/vision");
        if (cancelled) return;
        tracker = new HandTracker(recognitionHand, wordMode);
        tracker.onStateChange = (state) => {
          if (state.holistic) {
            const next = {
              leftHand: state.holistic.leftHandLandmarks.length > 0,
              rightHand: state.holistic.rightHandLandmarks.length > 0,
              pose: state.holistic.poseLandmarks.length > 0,
              face: state.holistic.faceLandmarks.length > 0,
            };
            const prev = holisticStatusRef.current;
            if (
              prev.leftHand !== next.leftHand ||
              prev.rightHand !== next.rightHand ||
              prev.pose !== next.pose ||
              prev.face !== next.face
            ) {
              holisticStatusRef.current = next;
              setHolisticStatus(next);
            }
          }
          onFrameRef.current?.(state);
        };
        await tracker.start(video, canvas);
        if (cancelled) return;
        trackerRef.current = tracker;
        tracker.setSampling(true);
        setTracking("ready");
      } catch {
        if (!cancelled) setTracking("failed");
      }
    }

    // Let the incoming panels paint before creating the heavier Holistic graph.
    const startTimer = wordMode
      ? window.setTimeout(() => void startOverlay(), 320)
      : null;
    if (startTimer === null) void startOverlay();
    return () => {
      cancelled = true;
      if (startTimer !== null) window.clearTimeout(startTimer);
      tracker?.stop(true);
      if (trackerRef.current === tracker) trackerRef.current = null;
    };
  }, [
    camera.status,
    isPresent,
    wordMode,
    recognitionHand,
    trackingRequest,
    videoRef,
  ]);

  function chooseUser(selected: User) {
    setUser(selected);
    saveLocalUser(selected);
  }

  async function grade(
    target: LessonItem,
    samples: PracticeFrame[],
    run: number,
  ) {
    const tracker = trackerRef.current;
    if (!tracker || run !== runRef.current) return "pause";
    const controller = new AbortController();
    gradingRequest.current?.abort();
    gradingRequest.current = controller;
    setStatus("Đang chấm lượt luyện…");
    const duration =
      samples[samples.length - 1].hand.timestamp_ms -
      samples[0].hand.timestamp_ms;
    try {
      let wordTarget = target.sign_label;
      if (wordMode) {
        const capabilities = await getWordCapabilities();
        if (run !== runRef.current) return "pause";
        const label = capabilities.supported_targets.find(
          (value) =>
            dynamicLabelKey(value) === dynamicLabelKey(target.sign_label),
        );
        if (!label) {
          setStatus(
            "AI hiện chưa hỗ trợ chấm từ này. Bạn vẫn có thể luyện với camera.",
          );
          return "pause";
        }
        wordTarget = label;
      }
      const payload: Omit<AttemptPayload, "user_id"> = {
        lesson_id: target.lesson_id,
        lesson_item_id: target.item_id,
        feedback_mode: feedbackMode,
        duration_ms: duration,
        status: "uncertain",
        predicted_sign: null,
        model_confidence: null,
        is_correct: null,
        score: null,
        errors: [],
      };
      let feedbackResult: Pick<
        Result,
        | "feedback"
        | "level"
        | "reference"
        | "hand"
        | "userWristPath"
        | "userWordReplay"
        | "componentStatuses"
        | "diagnosisSource"
        | "practiceSuggestion"
        | "comparison"
      > = {};
      const details: string[] = [];
      const historyKey = `feedback_history_${user?.user_id ?? "guest"}_${target.item_id}_${feedbackMode}`;
      let history: FeedbackHistory = {};
      try {
        history = JSON.parse(
          sessionStorage.getItem(historyKey) ?? "{}",
        ) as FeedbackHistory;
      } catch {
        /* dùng lịch sử rỗng */
      }

      let feedback: FeedbackResponse;
      let snapshot: ReturnType<typeof captureHand>;
      let points: { x: number; y: number; z: number }[] | null = null;
      let activeHand: AiFrame["handedness"] = recognitionHand;
      let userWristPath: [number, number][] | null = null;
      let userWordReplay: WordReferenceVisual | null = null;

      if (wordMode) {
        const wordFrames = samples.flatMap((sample) =>
          sample.word ? [sample.word] : [],
        );
        if (wordFrames.length < 4)
          throw new Error("Chưa đủ khung hình chuyển động. Hãy thử lại.");
        const span =
          samples[samples.length - 1].hand.timestamp_ms -
          samples[0].hand.timestamp_ms;
        const fps = ((wordFrames.length - 1) * 1000) / Math.max(span, 1);

        const video = videoRef.current;
        const aspect =
          video && video.videoWidth > 0 && video.videoHeight > 0
            ? video.videoWidth / video.videoHeight
            : 4 / 3;
        userWordReplay = buildUserWordReplay(
          wordFrames,
          recognitionHand,
          aspect,
        );

        const primaryFrames = wordFrames.map((wf) =>
          recognitionHand === "Left"
            ? (wf.left_hand ?? wf.right_hand)
            : (wf.right_hand ?? wf.left_hand),
        );
        const presentHands = primaryFrames.filter(
          (lms): lms is NonNullable<typeof lms> =>
            lms !== null && lms.length === 21,
        );
        userWristPath =
          presentHands.length >= 2
            ? presentHands.map(
                (lms) => [lms[0][0], lms[0][1]] as [number, number],
              )
            : null;
        const repHand =
          presentHands.length > 0
            ? presentHands[Math.floor(presentHands.length / 2)]
            : null;
        points = repHand?.map(([x, y, z]) => ({ x, y, z })) ?? null;
        snapshot = captureHand(videoRef.current, points);

        feedback = await getWordFeedback(
          {
            targetLabel: wordTarget,
            fps,
            width:
              tracker.frameSize.width || videoRef.current?.videoWidth || 640,
            height:
              tracker.frameSize.height || videoRef.current?.videoHeight || 480,
            frames: wordFrames,
          },
          feedbackMode,
          history,
          controller.signal,
        );
      } else {
        const lastHand = samples.findLast(({ hand }) => hand.landmarks)?.hand;
        points = lastHand?.landmarks?.map(([x, y, z]) => ({ x, y, z })) ?? null;
        snapshot = captureHand(videoRef.current, points);
        activeHand = lastHand?.handedness ?? recognitionHand;
        if (motionLetter) {
          const finger =
            target.sign_label.trim().toUpperCase() === "J" ? 20 : 8;
          userWristPath = samples.flatMap(({ hand }) => {
            const tip = hand.landmarks?.[finger];
            return tip ? [[tip[0], tip[1]] as [number, number]] : [];
          });
        }

        feedback = await getFeedback(
          {
            targetLabel: target.sign_label,
            ...tracker.frameSize,
            frames: samples.map(({ hand }) => hand),
          },
          feedbackMode,
          history,
          controller.signal,
        );
      }

      if (run !== runRef.current) return "pause";
      sessionStorage.setItem(historyKey, JSON.stringify(feedback.history));
      const letterGraded =
        motionLetter &&
        feedback.status !== "not_evaluated" &&
        feedback.is_correct !== null;
      payload.status = letterGraded
        ? "recognized"
        : feedback.recognition.status;
      payload.predicted_sign = feedback.recognition.predicted_label;
      payload.model_confidence = feedback.recognition.model_confidence;
      payload.is_correct = feedback.is_correct;
      payload.errors = feedback.errors;
      payload.client_feedback_level =
        feedback.feedback_level === 1 ||
        feedback.feedback_level === 2 ||
        feedback.feedback_level === 3
          ? feedback.feedback_level
          : null;
      const firstHint = feedback.feedbacks[0];
      const visual =
        feedback.feedbacks.find((entry) =>
          isStaticReferenceVisual(entry.visual)
            ? entry.visual.landmarks.length === 21
            : isWordReferenceVisual(entry.visual) &&
              entry.visual.frames.length > 0,
        )?.visual ?? null;
      if (visual) referenceByItem.current.set(target.item_id, visual);
      feedbackResult = {
        feedback: firstHint,
        level: payload.client_feedback_level,
        reference: referenceByItem.current.get(target.item_id),
        hand: activeHand,
        userWristPath,
        userWordReplay,
        componentStatuses: feedback.component_statuses ?? null,
        diagnosisSource: feedback.diagnosis_source,
        practiceSuggestion:
          feedback.is_correct === false ? feedback.practice_suggestion : null,
        comparison:
          feedback.is_correct === false && payload.client_feedback_level === 2
            ? {
                ...snapshot,
                deviations: points
                  ? computeDeviations(
                      points,
                      getReferenceHand(target.sign_label).points,
                    )
                  : {
                      handshape_pct: 0,
                      orientation_deg: 0,
                      location_pct: 0,
                      movement_pct: null,
                    },
                errors: feedback.errors,
              }
            : undefined,
      };
      details.push(
        ...feedback.feedbacks
          .slice(1)
          .map((entry) => entry.hint || entry.message),
      );
      if (motionLetter && feedback.jz_feedback?.status === "ok") {
        details.push(...feedback.jz_feedback.notes);
      }
      if (run !== runRef.current) return "pause";
      if (payload.status === "unsupported_target") {
        setStatus(
          "AI hiện chưa hỗ trợ chấm ký hiệu này. Bạn vẫn có thể luyện với camera.",
        );
        return "pause";
      }
      if (payload.status !== "recognized" || payload.is_correct === null) {
        const uncertainHint = feedbackResult.feedback?.hint;
        const letterHint =
          feedback.jz_feedback?.status === "ok"
            ? feedback.jz_feedback.notes.join(" ")
            : feedback.jz_feedback?.message;
        setStatus(
          letterHint ||
            (uncertainHint
              ? `Chưa nhận diện rõ - Gợi ý: ${uncertainHint}`
              : "Chưa nhận diện rõ. Chỉnh lại tay trong khung hình để hệ thống tự chấm tiếp."),
        );
        return mode === "dynamic" && captureMode === "countdown"
          ? "pause"
          : "continue";
      }

      payload.score = payload.is_correct
        ? Math.round(85 + (payload.model_confidence ?? 0) * 15)
        : 30;
      const wrongMessage = payload.predicted_sign
        ? `Chưa đúng. AI nhận diện: ${payload.predicted_sign}.`
        : "Chưa đúng ký hiệu. Xem gợi ý để sửa nhé.";
      const message = payload.is_correct
        ? "Bạn đã làm đúng ký hiệu!"
        : (feedbackResult.feedback?.message ?? wrongMessage);
      const showOverlay = !payload.is_correct && feedbackResult.level === 2;
      const showWordOverlay =
        !payload.is_correct &&
        (feedbackResult.level === 2 || feedbackResult.level === 3);
      tracker.highlightLandmarks = showOverlay
        ? (feedbackResult.feedback?.highlight_landmarks ?? [])
        : [];
      tracker.referenceVisual =
        showOverlay && isStaticReferenceVisual(feedbackResult.reference)
          ? feedbackResult.reference
          : null;
      if (payload.is_correct) {
        guideVideoRef.current?.pause();
        setGuidePaused(true);
        setCelebration((value) => value + 1);
        setActiveWordOverlay(null);
        setLocationMatched(false);
      } else if (
        mode === "dynamic" &&
        showWordOverlay &&
        isWordReferenceVisual(feedbackResult.reference) &&
        feedbackResult.feedback &&
        (feedbackResult.feedback.component === "H" ||
          feedbackResult.feedback.component === "L" ||
          feedbackResult.feedback.component === "M")
      ) {
        const comp = feedbackResult.feedback.component;
        const label =
          comp === "L"
            ? "Đưa tay vào vòng đích"
            : comp === "H"
              ? "Chỉnh các ngón màu đỏ"
              : getMovementActionLabel(
                  feedbackResult.reference.frames,
                  wordTarget,
                );
        setLocationMatched(false);
        setActiveWordOverlay({
          component: comp,
          frames: feedbackResult.reference.frames,
          highlightLandmarks: feedbackResult.feedback.highlight_landmarks ?? [],
          label,
          targetLabel: wordTarget,
        });
      } else if (mode === "dynamic") {
        setActiveWordOverlay(null);
        setLocationMatched(false);
      }
      const autoRetry = !payload.is_correct && Boolean(feedbackResult.feedback);
      const finished = {
        message,
        details,
        round,
        autoRetry,
        ...feedbackResult,
      };
      setResult(finished);
      if (user) {
        void api
          .createAttempt({ ...payload, user_id: user.user_id })
          .catch(() => {
            if (run === runRef.current)
              setAttempt((current) =>
                current.result === finished
                  ? {
                      ...current,
                      result: {
                        ...finished,
                        details: [
                          ...details,
                          "Chưa lưu được lượt luyện vào hồ sơ.",
                        ],
                      },
                    }
                  : current,
              );
          });
      }
      return autoRetry ? "retry-feedback" : "pause";
    } catch (error) {
      if (controller.signal.aborted) return "pause";
      if (run === runRef.current) {
        setStatus(
          error instanceof Error
            ? error.message
            : "Tạm thời chưa chấm được. Hệ thống sẽ thử lại.",
        );
      }
      return "recover";
    } finally {
      if (gradingRequest.current === controller) gradingRequest.current = null;
    }
  }

  const onGrade = useEffectEvent(grade);

  function submitManualRecording() {
    const manual = manualCaptureRef.current;
    if (!manual.active || !item) return;
    manual.active = false;
    setCountdownState({ stage: "grading", count: 0 });
    setRecordedCount(0);
    const collected = manual.frames;
    manual.frames = [];
    if (collected.length < 4) {
      setCountdownState({ stage: "idle", count: 3 });
      setCaptureProgress(0);
      setStatus(
        "Chưa đủ khung hình. Hãy đưa tay vào khung rồi bấm Bắt đầu lại nhé.",
      );
      return;
    }
    setCaptureProgress(1);
    const run = runRef.current;
    void grade(item, collected, run).then((next) => {
      if (run === runRef.current) {
        setCaptureProgress(0);
        if (next === "retry-feedback")
          setStatus(
            captureMode === "countdown"
              ? "Chuẩn bị cho lượt chấm tiếp theo…"
              : "Nhấn Space hoặc giơ dấu V để thử lại.",
          );
        setCountdownState({
          stage:
            next === "retry-feedback" && captureMode === "countdown"
              ? "countdown"
              : "idle",
          count: 3,
        });
      }
    });
  }

  function startCountdown() {
    if (!item || tracking !== "ready" || camera.status !== "ready") return;
    manualCaptureRef.current = { active: false, startedAt: 0, frames: [] };
    setRecordedCount(0);
    setCaptureProgress(0);
    setStatus("Chuẩn bị vào tư thế…");
    setCountdownState({ stage: "countdown", count: 3 });
  }

  useEffect(() => {
    if (countdownState.stage !== "countdown") return;
    const timer = setTimeout(() => {
      if (countdownState.count > 1) {
        setCountdownState({
          stage: "countdown",
          count: countdownState.count - 1,
        });
      } else {
        manualCaptureRef.current = {
          active: true,
          startedAt: performance.now(),
          frames: [],
        };
        setCountdownState({ stage: "recording", count: 0 });
        setStatus("Đang ghi động tác - thực hiện ký hiệu ngay!");
      }
    }, COUNTDOWN_STEP_MS);
    return () => clearTimeout(timer);
  }, [countdownState.stage, countdownState.count]);

  function startTriggeredRecording() {
    if (
      !item ||
      tracking !== "ready" ||
      camera.status !== "ready" ||
      manualCaptureRef.current.active ||
      countdownState.stage !== "idle"
    )
      return;
    setAttempt((current) => ({
      ...current,
      result: null,
      status: "Đang ghi động tác - thực hiện ký hiệu ngay!",
    }));
    if (guidePaused) {
      setGuidePaused(false);
      void guideVideoRef.current?.play().catch(() => {});
    }
    manualCaptureRef.current = {
      active: true,
      startedAt: performance.now(),
      frames: [],
    };
    setRecordedCount(0);
    setCaptureProgress(0);
    setCountdownState({ stage: "recording", count: 0 });
  }

  const onAutoSubmitManual = useEffectEvent(() => submitManualRecording());
  const onVTrigger = useEffectEvent((signal: "armed" | "start") => {
    if (countdownState.stage !== "idle") return;
    if (signal === "armed")
      setStatus("Hạ dấu V rồi làm ký hiệu để bắt đầu ghi.");
    else startTriggeredRecording();
  });
  const onCaptureSpace = useEffectEvent((event: KeyboardEvent) => {
    if (!isCaptureSpace(event)) return;
    event.preventDefault();
    if (captureMode === "auto") {
      startTriggeredRecording();
    } else if (countdownState.stage === "recording") {
      if (manualCaptureRef.current.frames.length >= 4) submitManualRecording();
    } else if (countdownState.stage === "idle") {
      if (canRetry) retryAttempt();
      startCountdown();
    }
  });

  useEffect(() => {
    if (
      !isPresent ||
      !item ||
      tracking !== "ready" ||
      camera.status !== "ready"
    )
      return;
    const gesture = new VCaptureTrigger();
    let capture = new PracticeCapture("static");
    let lastCollecting = false;
    let resumeAt = 0;
    let previousPose: AiFrame["landmarks"] = null;
    const run = ++runRef.current;
    manualCaptureRef.current = { active: false, startedAt: 0, frames: [] };

    const receiveFrame = (state: TrackerState) => {
      const now = performance.now();
      if (run !== runRef.current) return;

      if (mode === "dynamic") {
        const manual = manualCaptureRef.current;
        if (!manual.active) {
          if (captureMode === "auto") {
            const signal = gesture.update(state.landmarks, now);
            if (signal) onVTrigger(signal);
          }
          return;
        }
        gesture.reset();
        manual.frames.push(sampleFrame(state, Math.round(now)));
        const elapsed = now - manual.startedAt;
        setRecordedCount(manual.frames.length);
        setCaptureProgress(elapsed / CLIP_DURATION_MS);
        if (elapsed >= CLIP_DURATION_MS) {
          onAutoSubmitManual();
        }
        return;
      }

      const frame = sampleFrame(state, Math.round(now));
      if (previousPose && !isNewPose(previousPose, frame.hand.landmarks))
        return;
      previousPose = null;
      if (now < resumeAt) return;
      const samples = capture.push(frame);
      if (samples) {
        onFrameRef.current = null;
        setCaptureProgress(1);
        void onGrade(item, samples, run).then((next) => {
          if (run === runRef.current && next !== "pause") {
            capture = new PracticeCapture("static");
            lastCollecting = false;
            if (next === "retry-feedback") {
              previousPose = samples.at(-1)?.hand.landmarks ?? null;
              setStatus(
                "Chỉnh lại tư thế hoặc hạ tay rồi đưa lên để hệ thống tự chấm tiếp.",
              );
            }
            setCaptureProgress(0);
            resumeAt = performance.now() + (next === "recover" ? 3000 : 1000);
            onFrameRef.current = receiveFrame;
          } else if (run === runRef.current) {
            setCaptureProgress(0);
          }
        });
        return;
      }
      setCaptureProgress(capture.progress);
      if (capture.collecting !== lastCollecting) {
        lastCollecting = capture.collecting;
        const message = lastCollecting ? "Giữ yên tư thế bàn tay…" : null;
        setAttempt((current) => ({ ...current, status: message }));
      }
    };
    onFrameRef.current = receiveFrame;

    return () => {
      runRef.current += 1;
      onFrameRef.current = null;
      manualCaptureRef.current.active = false;
    };
  }, [
    isPresent,
    item,
    mode,
    captureMode,
    sign.id,
    camera.status,
    tracking,
    round,
  ]);

  useEffect(() => {
    if (
      mode !== "dynamic" ||
      !isPresent ||
      !item ||
      tracking !== "ready" ||
      camera.status !== "ready"
    ) {
      return;
    }
    const handler = (event: KeyboardEvent) => onCaptureSpace(event);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [mode, captureMode, isPresent, item, tracking, camera.status]);

  function retryAttempt(resumeGuide = true) {
    runRef.current += 1;
    gradingRequest.current?.abort();
    onFrameRef.current = null;
    setCaptureProgress(0);
    setAttempt((current) => ({ ...current, status: null, result: null }));
    setActiveWordOverlay(null);
    setLocationMatched(false);
    if (trackerRef.current) {
      trackerRef.current.highlightLandmarks = [];
      trackerRef.current.referenceVisual = null;
    }
    setRound((value) => value + 1);
    if (resumeGuide && guidePaused) {
      setGuidePaused(false);
      void guideVideoRef.current?.play().catch(() => {});
    }
  }

  function retryCamera() {
    runRef.current += 1;
    gradingRequest.current?.abort();
    onFrameRef.current = null;
    manualCaptureRef.current.active = false;
    setCountdownState({ stage: "idle", count: 3 });
    setRecordedCount(0);
    setCaptureProgress(0);
    setStatus(null);
    setRound((value) => value + 1);
    setTracking("loading");
    retry();
  }

  function changeHand(hand: RecognitionHand) {
    if (recognitionHand === hand) return;
    manualCaptureRef.current.active = false;
    setCountdownState({ stage: "idle", count: 3 });
    setRecordedCount(0);
    retryAttempt(false);
    setTracking("loading");
    setRecognitionHand(hand);
  }

  const capturePrompt =
    mode === "dynamic"
      ? captureMode === "countdown"
        ? `Đưa ${wordMode ? "mặt, vai và tay" : "tay"} vào khung rồi bấm “Bắt đầu làm” hoặc nhấn Space.`
        : "Nhấn Space hoặc giữ dấu V rồi hạ tay. Camera ghi 2,2 giây và tự chấm."
      : `Đưa ${recognitionHand === "Left" ? "tay trái" : "tay phải"} vào khung và giữ yên ký hiệu để hệ thống tự chấm.`;

  function panelMotion(direction: -1 | 1) {
    return {
      enter: {
        x: reducedMotion ? 0 : direction * 48,
        opacity: reducedMotion ? 1 : 0,
      },
      open: {
        x: 0,
        opacity: 1,
        transition: {
          duration: reducedMotion ? 0 : 0.3,
          ease: "easeOut" as const,
        },
      },
      leave: {
        x: reducedMotion ? 0 : direction * (window.innerWidth + 32),
        opacity: 0,
        transition: {
          duration: reducedMotion ? 0 : 0.32,
          ease: "easeInOut" as const,
        },
      },
    };
  }

  return (
    <article
      inert={!isPresent}
      aria-hidden={isPresent ? undefined : true}
      aria-label="Bài luyện camera"
      className="rounded-2xl border border-slate-700/75 bg-slate-900/90 p-4 sm:p-5"
    >
      {isPresent && <StarryCelebration trigger={celebration} />}
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <motion.h2
            key={sign.id}
            initial={
              reducedMotion ? false : { opacity: 0.15, x: -9, scaleX: 0.96 }
            }
            animate={{ opacity: 1, x: 0, scaleX: 1 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className="origin-left text-xl font-bold sm:text-2xl"
          >
            {sign.name}
          </motion.h2>
        </div>
      </div>
      <div className="mt-4 grid items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-5">
        <motion.section
          variants={panelMotion(-1)}
          className="order-2 min-w-0 rounded-2xl border border-white/10 bg-slate-950/45 p-4 md:order-1 md:p-5"
        >
          <h3 className="text-lg font-semibold">Hướng dẫn thực hiện</h3>
          <p className="mt-2 text-slate-300">
            {item?.steps.length
              ? "Đặt tay trong khung camera và thực hiện theo các bước sau."
              : sign.hint}
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate-200">
            {steps.map((step, index) => (
              <li key={index}>{step}</li>
            ))}
          </ol>
          {demoVideo && (
            <div className="mt-4">
              <video
                key={`${sign.id}:${demoVideo}`}
                ref={guideVideoRef}
                autoPlay={!guidePaused}
                controls={!guidePaused}
                onPlay={(event) => {
                  if (guidePaused) event.currentTarget.pause();
                }}
                loop
                playsInline
                preload="metadata"
                src={demoVideo}
                className={`max-h-64 w-full rounded-xl border border-white/10 bg-slate-950 object-contain ${isPresent ? "" : "invisible"}`}
              />
              <p className="mt-1.5 text-xs text-slate-400">
                Video mẫu động tác
              </p>
            </div>
          )}
          {mode === "dynamic" && activePreviewSkeleton && (
            <div className="mt-3">
              <button
                type="button"
                onClick={() => setShowSkeletonPreview((v) => !v)}
                className="rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-sky-200 hover:border-sky-300/60"
              >
                {showSkeletonPreview
                  ? "Ẩn khung xương mẫu 12 nhịp"
                  : "Xem khung xương mẫu 12 nhịp"}
              </button>
              {showSkeletonPreview && (
                <canvas
                  ref={previewCanvasRef}
                  className="mt-2 h-44 w-44 rounded-xl border border-white/10 bg-[#14101F]"
                />
              )}
            </div>
          )}
          {!catalog.items && !catalog.error && (
            <p className="mt-4 text-sm text-slate-300" role="status">
              Đang tải dữ liệu bài học…
            </p>
          )}
          {catalog.error && (
            <p className="mt-4 text-sm text-amber-200" role="status">
              {catalog.error}{" "}
              <button onClick={catalog.retry} className="underline">
                Thử lại
              </button>
            </p>
          )}
          {catalog.items && !item && (
            <p className="mt-4 text-sm text-amber-200">
              Bài này chưa có ký hiệu tương ứng trong backend. Bạn vẫn có thể tự
              luyện với camera.
            </p>
          )}
          {item && <LearnerProfile user={user} onChange={chooseUser} />}
        </motion.section>
        <motion.section
          variants={panelMotion(1)}
          aria-label="Camera và phản hồi"
          className="order-1 min-w-0 md:order-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <RecognitionHandPicker
              value={recognitionHand}
              onChange={changeHand}
            />
            {mode === "dynamic" && (
              <div
                className="mb-2 inline-flex rounded-full border border-white/15 bg-slate-950/70 p-0.5 text-xs"
                role="group"
                aria-label="Chế độ ghi hình"
              >
                <button
                  type="button"
                  onClick={() => {
                    manualCaptureRef.current.active = false;
                    setCountdownState({ stage: "idle", count: 3 });
                    setRecordedCount(0);
                    setCaptureProgress(0);
                    setCaptureMode("countdown");
                  }}
                  className={`rounded-full px-3 py-1 font-medium transition-colors ${
                    captureMode === "countdown"
                      ? "bg-amber-200 text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Bấm thời gian
                </button>
                <button
                  type="button"
                  onClick={() => {
                    manualCaptureRef.current.active = false;
                    setCountdownState({ stage: "idle", count: 3 });
                    setRecordedCount(0);
                    setCaptureProgress(0);
                    setCaptureMode("auto");
                  }}
                  className={`rounded-full px-3 py-1 font-medium transition-colors ${
                    captureMode === "auto"
                      ? "bg-amber-200 text-slate-950"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Tự động
                </button>
              </div>
            )}
          </div>
          <div className="practice-camera overflow-hidden rounded-2xl border border-white/15 bg-slate-950 shadow-2xl">
            <video
              ref={videoRef}
              muted
              playsInline
              autoPlay
              className={`absolute inset-0 h-full w-full -scale-x-100 object-contain ${isPresent && camera.status === "ready" ? "opacity-100" : "invisible"}`}
            />
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              className={`pointer-events-none absolute inset-0 h-full w-full object-contain ${isPresent && camera.status === "ready" ? "" : "invisible"}`}
            />
            {mode === "dynamic" &&
              captureMode === "countdown" &&
              countdownState.stage === "countdown" && (
                <div className="pointer-events-none absolute inset-0 grid place-content-center bg-slate-950/45 text-center">
                  <span className="text-6xl font-black text-amber-200 drop-shadow">
                    {countdownState.count}
                  </span>
                  <span className="mt-1 text-sm font-semibold text-white">
                    Chuẩn bị tư thế
                  </span>
                </div>
              )}
            {mode === "dynamic" && countdownState.stage === "recording" && (
              <div className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-2 rounded-full bg-rose-600/90 px-3 py-1 text-xs font-semibold text-white shadow">
                <span className="size-2 animate-pulse rounded-full bg-white" />
                Đang ghi động tác…
              </div>
            )}
            {mode === "dynamic" &&
              activeWordOverlay &&
              camera.status === "ready" && (
                <div className="absolute top-3 right-3 flex items-center gap-1.5">
                  {showCameraGuide ? (
                    <div
                      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold shadow backdrop-blur ${
                        locationMatched &&
                        (activeWordOverlay.component === "L" ||
                          activeWordOverlay.component === "M")
                          ? "border-emerald-400/60 bg-emerald-950/85 text-emerald-200"
                          : "border-rose-400/60 bg-rose-950/85 text-rose-100"
                      }`}
                    >
                      <span>
                        {locationMatched && activeWordOverlay.component === "L"
                          ? "🟢 Đúng vị trí rồi!"
                          : locationMatched &&
                              activeWordOverlay.component === "M"
                            ? "🟢 Đúng hướng rồi!"
                            : `🔴 ${activeWordOverlay.label}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowCameraGuide(false)}
                        className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] hover:bg-white/20"
                      >
                        Ẩn
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowCameraGuide(true)}
                      className="rounded-full border border-white/20 bg-slate-950/80 px-3 py-1 text-xs font-medium text-slate-200 hover:border-amber-300/60"
                    >
                      Hiện hướng dẫn trên camera
                    </button>
                  )}
                </div>
              )}
            {camera.status !== "ready" && (
              <div
                className="absolute inset-0 grid place-content-center justify-items-center gap-3 px-5 text-center"
                role="status"
              >
                <p>
                  {camera.message ??
                    "Đang mở camera. Hãy chọn Cho phép nếu trình duyệt hỏi."}
                </p>
                {camera.status === "failed" && (
                  <button className={actionClass} onClick={retryCamera}>
                    Mở lại camera
                  </button>
                )}
              </div>
            )}
          </div>
          {camera.status === "ready" && (
            <div
              className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-300"
              role="status"
            >
              {tracking === "ready" ? (
                wordMode ? (
                  <>
                    <span>MediaPipe Holistic đang bật</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          [
                            "Vai / Thân",
                            holisticStatus.pose,
                            "border-sky-400/50 bg-sky-400/15 text-sky-200",
                          ],
                          [
                            "Khuôn mặt",
                            holisticStatus.face,
                            "border-teal-400/50 bg-teal-400/15 text-teal-200",
                          ],
                          [
                            "Tay phải",
                            holisticStatus.rightHand,
                            "border-pink-400/50 bg-pink-400/15 text-pink-200",
                          ],
                          [
                            "Tay trái",
                            holisticStatus.leftHand,
                            "border-violet-400/50 bg-violet-400/15 text-violet-200",
                          ],
                        ] as const
                      ).map(([label, active, activeClass]) => (
                        <span
                          key={label}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                            active
                              ? activeClass
                              : "border-white/10 bg-slate-950/60 text-slate-400"
                          }`}
                        >
                          {active ? "● " : "○ "}
                          {label}
                        </span>
                      ))}
                    </div>
                  </>
                ) : (
                  "Nhận dạng bàn tay đang bật"
                )
              ) : tracking === "loading" ? (
                mode === "dynamic" ? (
                  "Đang tải MediaPipe Holistic (tay · vai · mặt)…"
                ) : (
                  "Đang tải nhận dạng bàn tay…"
                )
              ) : (
                <>
                  {wordMode
                    ? "Chưa tải được MediaPipe Holistic. "
                    : "Chưa tải được nhận dạng bàn tay. "}
                  <button
                    className="text-amber-200 underline"
                    onClick={() => {
                      setTracking("loading");
                      setTrackingRequest((value) => value + 1);
                    }}
                  >
                    Thử lại
                  </button>
                </>
              )}
            </div>
          )}
          {item && tracking === "ready" && camera.status === "ready" && (
            <>
              <div
                aria-hidden="true"
                className="mt-2 h-1 overflow-hidden rounded-full bg-slate-800"
              >
                <div
                  ref={progressBarRef}
                  className="h-full origin-left rounded-full bg-sky-300 motion-safe:transition-transform motion-safe:duration-100"
                  style={{ transform: "scaleX(0)" }}
                />
              </div>
              <div className="mt-2.5 flex flex-wrap items-start justify-between gap-3 rounded-xl bg-slate-950/80 p-3 text-sm">
                <div className="min-w-0 flex-1" role="status">
                  <p
                    className={
                      result ? "font-semibold text-amber-100" : "text-slate-200"
                    }
                  >
                    {result?.message ?? status ?? capturePrompt}
                  </p>
                  {result && !canRetry && (
                    <p className="mt-1 text-sky-200">
                      {status ?? capturePrompt}
                    </p>
                  )}
                  {result?.componentStatuses && (
                    <div
                      className="mt-2.5 flex flex-wrap gap-1.5"
                      aria-label="Chẩn đoán 4 thành phần"
                    >
                      {(
                        [
                          ["H", "Hình tay"],
                          ["L", "Vị trí"],
                          ["O", "Hướng tay"],
                          ["M", "Chuyển động"],
                        ] as const
                      ).map(([key, label]) => {
                        const st = result.componentStatuses?.[key] ?? "ok";
                        const badge =
                          st === "error"
                            ? {
                                cls: "border-rose-400/50 bg-rose-500/15 text-rose-200",
                                icon: "Cần sửa",
                              }
                            : st === "warn"
                              ? {
                                  cls: "border-amber-400/50 bg-amber-400/15 text-amber-200",
                                  icon: "Hơi lệch",
                                }
                              : {
                                  cls: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
                                  icon: "Ổn",
                                };
                        return (
                          <span
                            key={key}
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${badge.cls}`}
                          >
                            {label}: {badge.icon}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {result?.feedback && (
                    <div className="mt-2 text-slate-200">
                      {result.level && (
                        <span className="mr-2 inline-flex items-center gap-1 rounded-full border border-amber-300/40 bg-amber-400/10 px-2.5 py-0.5 text-xs font-semibold text-amber-200">
                          Cấp {result.level}
                          {result.feedback.component === "H"
                            ? " · Hình tay"
                            : result.feedback.component === "L"
                              ? " · Vị trí"
                              : result.feedback.component === "O"
                                ? " · Hướng tay"
                                : result.feedback.component === "M"
                                  ? " · Chuyển động"
                                  : ""}
                        </span>
                      )}
                      {result.level === 1 && result.feedback.hint && (
                        <p className="mt-1.5 text-slate-300">
                          {result.feedback.hint}
                        </p>
                      )}
                    </div>
                  )}
                  {!!result?.details?.length && (
                    <ul className="mt-2 list-disc space-y-1 pl-5">
                      {result.details.map((detail, index) => (
                        <li key={index}>{detail}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {mode === "dynamic" &&
                    captureMode === "countdown" &&
                    countdownState.stage === "idle" &&
                    !canRetry && (
                      <button
                        type="button"
                        className={actionClass}
                        onClick={() => startCountdown()}
                      >
                        Bắt đầu làm
                      </button>
                    )}
                  {mode === "dynamic" &&
                    captureMode === "countdown" &&
                    countdownState.stage === "countdown" && (
                      <button
                        type="button"
                        className="rounded-full border border-white/20 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-amber-300/60"
                        onClick={() => {
                          setCountdownState({ stage: "idle", count: 3 });
                          setStatus(null);
                        }}
                      >
                        Huỷ
                      </button>
                    )}
                  {mode === "dynamic" &&
                    captureMode === "countdown" &&
                    countdownState.stage === "recording" && (
                      <button
                        type="button"
                        className={actionClass}
                        disabled={recordedCount < 4}
                        onClick={() => submitManualRecording()}
                      >
                        Chấm ngay
                      </button>
                    )}
                  {canRetry && (
                    <button
                      type="button"
                      className={actionClass}
                      onClick={() => {
                        retryAttempt();
                        if (mode === "dynamic" && captureMode === "countdown") {
                          startCountdown();
                        }
                      }}
                    >
                      Thử lại
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
          {isPresent && item && result?.comparison && (
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mt-3"
            >
              <Suspense
                fallback={<p className="text-sm">Đang tải phần so tay…</p>}
              >
                <ComparePanel
                  {...result.comparison}
                  signLabel={item.sign_label}
                  itemType={item.item_type}
                  userWristPath={result.userWristPath ?? null}
                  aiFeedback={result.feedback}
                  aiReference={
                    isStaticReferenceVisual(result.reference)
                      ? result.reference.landmarks
                      : undefined
                  }
                  wordReference={
                    isWordReferenceVisual(result.reference)
                      ? result.reference
                      : undefined
                  }
                  userWordReplay={result.userWordReplay ?? null}
                  hand={result.hand}
                  level={result.level}
                />
              </Suspense>
            </motion.div>
          )}
          {isPresent && result?.practiceSuggestion && (
            <PracticeSuggestionCard suggestion={result.practiceSuggestion} />
          )}
          {isPresent && item && result?.level === 3 && result.feedback && (
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <Suspense
                fallback={<p className="mt-3 text-sm">Đang tải tay mẫu…</p>}
              >
                <Level3Guide
                  key={`${sign.id}-${result.round}`}
                  signLabel={item.sign_label}
                  itemType={item.item_type}
                  steps={item.steps}
                  hints={[]}
                  handshapeSeverity={null}
                  aiFeedback={result.feedback}
                  aiReference={
                    isStaticReferenceVisual(result.reference)
                      ? result.reference.landmarks
                      : undefined
                  }
                  wordReference={
                    isWordReferenceVisual(result.reference)
                      ? result.reference
                      : undefined
                  }
                  hand={result.hand}
                />
              </Suspense>
            </motion.div>
          )}
        </motion.section>
      </div>
    </article>
  );
}
