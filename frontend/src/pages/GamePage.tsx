import RecognitionHandPicker from "../components/RecognitionHandPicker";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { MotionConfig, motion, useReducedMotion } from "framer-motion";
import StarryNightBackdrop from "../components/StarryNightBackdrop";
import StarryCelebration from "../components/StarryCelebration";
import { sampleFrame, type PracticeFrame } from "../lib/practiceCapture";
import {
  CLIP_DURATION_MS,
  isCaptureSpace,
  VCaptureTrigger,
} from "../lib/captureTrigger";
import { usePracticeCamera } from "../lib/usePracticeCamera";
import { api } from "../api/client";
import {
  aiHealth,
  getWordTargets,
  predictAttempt,
  predictWord,
} from "../api/ai";
import type { HandTracker, RecognitionHand, TrackerState } from "../lib/vision";
import type { Lesson, LessonItem, Version } from "../api/types";
import { isMotionLetter, matchSign, signsFor } from "../lib/learning";

type GameMode = "v1" | "v2";
type GamePhase = "IDLE" | "SAMPLING" | "CORRECT" | "WRONG";

const GAME_DURATION = 120_000;
// Câu báo khi chưa thấy đủ tay/mặt/vai (chế độ Từ nhanh) - dùng lại trong catch.
const NEED_FULL_BODY = "Lùi ra một chút để thấy cả người nhé!";
const SPELLING_WORDS = [
  "LOVE",
  "HELLO",
  "CAT",
  "DOG",
  "MOM",
  "DAD",
  "BOOK",
  "GOOD",
  "YES",
  "NO",
  "HOME",
  "SUN",
  "RED",
  "BLUE",
  "WATER",
  "FOOD",
  "HAPPY",
  "BOY",
  "GIRL",
  "FISH",
  "TREE",
  "BIRD",
  "CAR",
  "BED",
];

function wordKey(label: string) {
  return label.toLowerCase().replace(/[\s_-]+/g, "");
}

function randomItem<T>(items: T[]): T | null {
  if (!items.length) return null;
  return items[Math.floor(Math.random() * items.length)];
}

export default function GamePage() {
  const reducedMotion = useReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const trackerRef = useRef<HandTracker | null>(null);

  // Catalog
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [v1Items, setV1Items] = useState<LessonItem[]>([]);
  const [v2Items, setV2Items] = useState<LessonItem[]>([]);
  const [wordTargetsError, setWordTargetsError] = useState("");

  const letterMapRef = useRef<Map<string, LessonItem>>(new Map());
  const v2PoolRef = useRef<LessonItem[]>([]);
  const usedV2Items = useRef(new Set<number>());

  // Game state
  const [mode, setMode] = useState<GameMode | null>(null);
  const [recognitionHand, setRecognitionHand] =
    useState<RecognitionHand>("Right");
  const [gameStarted, setGameStarted] = useState(false);
  const [finished, setFinished] = useState(false);
  const {
    camera,
    videoRef,
    retry: retryCamera,
  } = usePracticeCamera(gameStarted && !finished);
  const cameraReady = camera.status === "ready";

  const [word, setWord] = useState("");
  const [letterIndex, setLetterIndex] = useState(0);
  const [targetItem, setTargetItem] = useState<LessonItem | null>(null);

  const [score, setScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [wrongCount, setWrongCount] = useState(0);
  const [completedWords, setCompletedWords] = useState(0);
  const [timeLeft, setTimeLeft] = useState(120);

  const [showGuideVideo, setShowGuideVideo] = useState(false);
  const guideVideoRef = useRef<HTMLVideoElement>(null);

  // Camera and recognition state
  const [modelReady, setModelReady] = useState(false);
  const [handPresent, setHandPresent] = useState(false);
  const [modelError, setModelError] = useState(false);
  const [modelRequest, setModelRequest] = useState(0);
  const [aiDown, setAiDown] = useState(false);

  const [phase, setPhase] = useState<GamePhase>("IDLE");
  const progressRef = useRef<HTMLDivElement>(null);
  const setProgress = useCallback((value: number) => {
    if (progressRef.current)
      progressRef.current.style.transform = `scaleX(${value})`;
  }, []);
  const [feedback, setFeedback] = useState("");
  const [feedbackType, setFeedbackType] = useState<
    "success" | "error" | "info"
  >("info");
  const [prediction, setPrediction] = useState("");

  const deadlineRef = useRef(0);
  const runningRef = useRef(false);
  const hintPenaltyRef = useRef(0);
  const captureRef = useRef<{
    startedAt: number;
    frames: PracticeFrame[];
  } | null>(null);
  const captureGesture = useRef(new VCaptureTrigger());
  const captureResumeAtRef = useRef(0);
  const trackerStatusRef = useRef({ hand: false, ready: false });
  const requestRef = useRef(false);

  const targetRef = useRef<LessonItem | null>(null);
  const modeRef = useRef<GameMode | null>(null);
  const wordRef = useRef("");
  const letterIndexRef = useRef(0);

  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setTarget = useCallback(
    (item: LessonItem | null) => {
      setShowGuideVideo(false);
      targetRef.current = item;
      captureRef.current = null;
      captureGesture.current.reset();
      captureResumeAtRef.current = 0;
      setTargetItem(item);
      setPrediction("");
      setProgress(0);
      setPhase("IDLE");
    },
    [setProgress],
  );

  // --------------------------------------------------
  // Load V1 and V2 catalog
  // --------------------------------------------------

  useEffect(() => {
    let cancelled = false;

    async function loadCatalog() {
      try {
        const targetsRequest = getWordTargets().catch(() => null);
        const loadedVersions = await api.getVersions();

        const lessonsByVersion: Record<number, Lesson[]> = {};

        await Promise.all(
          loadedVersions.map(async (version: Version) => {
            lessonsByVersion[version.version_id] = await api.getLessons(
              version.version_id,
            );
          }),
        );

        const v1Version = loadedVersions.find((v) => v.code === "v1");
        const v2Version = loadedVersions.find((v) => v.code === "v2");

        const allV1 = v1Version
          ? (lessonsByVersion[v1Version.version_id] ?? [])
              .flatMap((lesson) => lesson.items)
              .filter(
                (item) =>
                  item.is_active !== false && item.item_type === "static",
              )
          : [];

        const wordTargets = await targetsRequest;
        const supportedWords = new Set(wordTargets?.map(wordKey));
        const supportedV2Items = v2Version
          ? (lessonsByVersion[v2Version.version_id] ?? [])
              .flatMap((lesson) => lesson.items)
              .filter(
                (item) =>
                  item.is_active !== false &&
                  item.item_type === "dynamic" &&
                  supportedWords.has(wordKey(item.sign_label)),
              )
          : [];
        const allV2 = signsFor("dynamic").flatMap((sign) => {
          if (isMotionLetter(sign.code)) return [];
          const item = matchSign(
            supportedV2Items,
            "dynamic",
            sign.id,
            sign.code,
          );
          return item ? [item] : [];
        });

        if (cancelled) return;

        const letters = new Set(
          allV1.map((item) => item.sign_label.toUpperCase()),
        );
        setV1Items(
          SPELLING_WORDS.some((candidate) =>
            [...candidate].every((letter) => letters.has(letter)),
          )
            ? allV1
            : [],
        );
        setV2Items(allV2);
        if (!wordTargets) {
          console.error(
            "[Game] Không tải được danh sách từ model hỗ trợ (AI :8001).",
          );
          setWordTargetsError(
            "Phần “Từ nhanh” chưa sẵn sàng. Nhờ người lớn tải lại trang giúp nhé.",
          );
        }

        letterMapRef.current = new Map(
          allV1.map((item) => [item.sign_label.toUpperCase(), item]),
        );

        v2PoolRef.current = [...allV2];
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Không tải được thư viện ký hiệu.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadCatalog();

    void aiHealth().then((ok) => {
      if (!cancelled) setAiDown(!ok);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // --------------------------------------------------
  // Video gợi ý
  // --------------------------------------------------
  const handleOpenGuideVideo = () => {
    if (
      !targetItem ||
      finished ||
      timeLeft <= 0 ||
      showGuideVideo ||
      phase === "CORRECT"
    )
      return;

    if (targetItem.media.demo_video) {
      if (deadlineRef.current) {
        deadlineRef.current -= 5000;
        setTimeLeft(
          Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000)),
        );
      } else {
        hintPenaltyRef.current += 5000;
        setTimeLeft(
          Math.max(0, (GAME_DURATION - hintPenaltyRef.current) / 1000),
        );
      }
    }
    setShowGuideVideo(true);
  };
  // --------------------------------------------------
  // Select next challenge
  // --------------------------------------------------

  const chooseNextWord = useCallback(() => {
    const letterMap = letterMapRef.current;

    const availableWords = SPELLING_WORDS.filter((candidate) =>
      [...candidate].every((letter) => letterMap.has(letter)),
    );

    if (!availableWords.length) {
      setFeedback("Không có đủ chữ cái để tạo từ đánh vần.");
      setFeedbackType("error");
      return;
    }

    const candidates =
      availableWords.length > 1
        ? availableWords.filter((candidate) => candidate !== wordRef.current)
        : availableWords;

    const nextWord = randomItem(candidates) ?? availableWords[0];
    const firstItem = letterMap.get(nextWord[0]);

    if (!firstItem) return;

    wordRef.current = nextWord;
    letterIndexRef.current = 0;
    setWord(nextWord);
    setLetterIndex(0);
    setTarget(firstItem);
    setFeedback("Nhấn Space hoặc giữ dấu V rồi hạ tay để ghi ký hiệu.");
    setFeedbackType("info");
  }, [setTarget]);

  const stopGame = useCallback(() => {
    runningRef.current = false;
    deadlineRef.current = 0;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    setFinished(true);
    setGameStarted(false);
    captureRef.current = null;
    captureGesture.current.reset();
    setShowGuideVideo(false);
  }, []);

  function advanceAfter(next: () => void, delay: number) {
    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      if (runningRef.current && Date.now() < deadlineRef.current) next();
    }, delay);
  }

  const chooseNextV2 = useCallback(() => {
    const pool = v2PoolRef.current;

    if (!pool.length) {
      setFeedback("Không còn từ V2 nào trong thư viện để chơi.");
      setFeedbackType("info");
      stopGame();
      return;
    }

    let available = pool.filter(
      (item) => !usedV2Items.current.has(item.item_id),
    );
    if (!available.length) {
      usedV2Items.current.clear();
      available = pool;
    }
    const otherWords = available.filter(
      (item) => item.item_id !== targetRef.current?.item_id,
    );
    const next = randomItem(otherWords.length ? otherWords : available);

    if (next) {
      usedV2Items.current.add(next.item_id);
      setTarget(next);
      setFeedback("Nhấn Space hoặc giữ dấu V rồi hạ tay để ghi ký hiệu.");
      setFeedbackType("info");
    }
  }, [setTarget, stopGame]);

  const startGame = useCallback(
    (selectedMode: GameMode) => {
      if (selectedMode === "v1" && !letterMapRef.current.size) {
        setLoadError("Không tìm thấy dữ liệu chữ cái V1.");
        return;
      }

      if (selectedMode === "v2" && !v2PoolRef.current.length) {
        setLoadError("Không tìm thấy ký hiệu động V2.");
        return;
      }

      setMode(selectedMode);
      modeRef.current = selectedMode;

      setScore(0);
      setCorrectCount(0);
      setWrongCount(0);
      setCompletedWords(0);
      setTimeLeft(120);
      retryCamera();
      setFinished(false);
      setModelReady(false);
      setHandPresent(false);
      setModelError(false);
      captureRef.current = null;
      captureResumeAtRef.current = 0;

      setFeedback("");
      setPrediction("");

      deadlineRef.current = 0;
      hintPenaltyRef.current = 0;
      usedV2Items.current.clear();
      runningRef.current = true;

      if (selectedMode === "v1") {
        chooseNextWord();
      } else {
        chooseNextV2();
      }

      setGameStarted(true);
    },
    [chooseNextWord, chooseNextV2, retryCamera],
  );

  // --------------------------------------------------
  // Process recognition result
  // --------------------------------------------------

  const evaluateFrames = useEffectEvent(
    async (frames: PracticeFrame[], item: LessonItem) => {
      const tracker = trackerRef.current;
      if (
        !tracker ||
        requestRef.current ||
        !deadlineRef.current ||
        !runningRef.current ||
        Date.now() >= deadlineRef.current
      )
        return;

      requestRef.current = true;

      setPhase("SAMPLING");
      setProgress(1);
      setFeedback("Đang chấm…");
      setFeedbackType("info");

      try {
        let result;
        if (modeRef.current === "v2") {
          const wordFrames = frames.flatMap(({ word }) => (word ? [word] : []));
          const span =
            frames[frames.length - 1].hand.timestamp_ms -
            frames[0].hand.timestamp_ms;
          if (wordFrames.length !== frames.length || span <= 0) {
            throw new Error(NEED_FULL_BODY);
          }
          result = await predictWord(
            item.sign_label,
            ((frames.length - 1) * 1000) / span,
            wordFrames,
          );
        } else {
          result = await predictAttempt({
            targetLabel: item.sign_label,
            width: tracker.frameSize.width,
            height: tracker.frameSize.height,
            frames: frames.map(({ hand }) => hand),
          });
        }
        if (
          trackerRef.current !== tracker ||
          !runningRef.current ||
          Date.now() >= deadlineRef.current
        )
          return;

        if (result.status === "unsupported_target") {
          if (modeRef.current === "v2") {
            v2PoolRef.current = v2PoolRef.current.filter(
              (x) => wordKey(x.sign_label) !== wordKey(item.sign_label),
            );
            setV2Items(v2PoolRef.current);

            setFeedback("Bỏ qua từ này nhé!");
            setFeedbackType("info");

            advanceAfter(() => {
              chooseNextV2();
            }, 900);
          } else {
            setFeedback(
              `Mình chưa chấm được chữ ${item.sign_label}. Chơi lại nhé!`,
            );
            setFeedbackType("error");
            stopGame();
          }

          return;
        }

        if (result.status !== "recognized") {
          captureResumeAtRef.current = performance.now() + 650;
          setFeedback(
            result.status === "uncertain"
              ? "Mình chưa chấm được. Thử lại nhé!"
              : result.status === "no_hand"
                ? "Mình chưa thấy tay bạn. Đưa tay vào giữa khung nhé!"
                : "Mình chưa chấm được. Thử lại nhé!",
          );
          setFeedbackType("error");
          setPhase("WRONG");
          return;
        }

        const predicted = (result.predicted_label ?? "").toUpperCase();
        const expected = item.sign_label.toUpperCase();

        setPrediction(predicted);
        if (result.matches_target) {
          guideVideoRef.current?.pause();
          setShowGuideVideo(false);
          setScore((s) => s + 10);
          setCorrectCount((s) => s + 1);
          setPhase("CORRECT");
          setFeedback(`Chính xác! +10 điểm 🎉`);
          setFeedbackType("success");

          if (modeRef.current === "v1") {
            const currentWord = wordRef.current;
            const nextIndex = letterIndexRef.current + 1;

            if (nextIndex < currentWord.length) {
              const nextLetter = currentWord[nextIndex];
              const nextItem = letterMapRef.current.get(nextLetter);

              if (nextItem) {
                advanceAfter(() => {
                  setLetterIndex(nextIndex);
                  letterIndexRef.current = nextIndex;
                  setTarget(nextItem);
                  setFeedback(
                    `Đúng chữ ${expected}! Tiếp tục với chữ ${nextLetter}.`,
                  );
                  setFeedbackType("success");
                }, 260);
              }
            } else {
              setCompletedWords((s) => s + 1);
              setScore((s) => s + 20);

              advanceAfter(() => {
                chooseNextWord();
                setFeedback(
                  `Hoàn thành từ ${currentWord}! Thưởng thêm 20 điểm.`,
                );
                setFeedbackType("success");
              }, 360);
            }
          } else {
            setCompletedWords((count) => count + 1);
            advanceAfter(() => {
              chooseNextV2();
            }, 800);
          }
        } else {
          setWrongCount((s) => s + 1);
          setPhase("WRONG");
          setFeedback(
            modeRef.current === "v2"
              ? `AI nhận diện ${predicted || "ký hiệu khác"}. Thử lại từ ${expected} bằng Space hoặc dấu V nhé!`
              : `Hình như bạn làm chữ ${predicted}. Giữ tay trong khung và sửa sang chữ ${expected} nhé!`,
          );
          setFeedbackType("error");

          captureResumeAtRef.current = performance.now() + 450;
        }
      } catch (error) {
        if (
          trackerRef.current !== tracker ||
          !runningRef.current ||
          Date.now() >= deadlineRef.current
        )
          return;
        setPhase("IDLE");
        captureResumeAtRef.current = performance.now() + 2000;
        console.error("[Game] Lỗi khi chấm (ML API :8001):", error);
        setFeedback(
          error instanceof Error && error.message === NEED_FULL_BODY
            ? NEED_FULL_BODY
            : "Mình đang bận một chút. Thử lại sau nhé!",
        );
        setFeedbackType("error");
      } finally {
        if (trackerRef.current === tracker) {
          requestRef.current = false;
          setProgress(0);
        }
      }
    },
  );

  // --------------------------------------------------
  // Camera frame processing
  // --------------------------------------------------

  function startCapture() {
    if (
      !targetRef.current ||
      !trackerStatusRef.current.ready ||
      !runningRef.current ||
      !deadlineRef.current ||
      Date.now() >= deadlineRef.current ||
      requestRef.current ||
      timeoutRef.current ||
      captureRef.current ||
      performance.now() < captureResumeAtRef.current
    )
      return;
    captureGesture.current.reset();
    captureRef.current = { startedAt: performance.now(), frames: [] };
    setProgress(0);
    setPhase("SAMPLING");
    setFeedback(
      modeRef.current === "v2"
        ? "Đang ghi chuyển động…"
        : "Đang ghi - giữ yên ký hiệu…",
    );
    setFeedbackType("info");
  }

  const onCaptureSpace = useEffectEvent((event: KeyboardEvent) => {
    if (!isCaptureSpace(event)) return;
    event.preventDefault();
    startCapture();
  });

  useEffect(() => {
    if (!gameStarted || finished) return;
    const handleKey = (event: KeyboardEvent) => onCaptureSpace(event);
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [gameStarted, finished]);

  const handleTrackerState = useEffectEvent((state: TrackerState) => {
    const handPresent = state.holistic
      ? !!(
          state.holistic.leftHandLandmarks.length ||
          state.holistic.rightHandLandmarks.length
        )
      : state.handPresent;
    const previousStatus = trackerStatusRef.current;
    if (previousStatus.hand !== handPresent) setHandPresent(handPresent);
    if (previousStatus.ready !== state.modelReady)
      setModelReady(state.modelReady);
    if (
      previousStatus.hand !== handPresent ||
      previousStatus.ready !== state.modelReady
    ) {
      trackerStatusRef.current = { hand: handPresent, ready: state.modelReady };
    }

    const target = targetRef.current;
    if (
      !target ||
      !state.modelReady ||
      !runningRef.current ||
      !deadlineRef.current ||
      Date.now() >= deadlineRef.current ||
      requestRef.current ||
      timeoutRef.current
    )
      return;

    const now = performance.now();
    if (now < captureResumeAtRef.current) return;

    const capture = captureRef.current;
    if (!capture) {
      const gesture = captureGesture.current.update(state.landmarks, now);
      if (gesture === "armed") {
        setFeedback("Hạ dấu V rồi làm ký hiệu để bắt đầu ghi.");
        setFeedbackType("info");
      } else if (gesture === "start") {
        startCapture();
      }
      return;
    }
    capture.frames.push(sampleFrame(state, Math.round(now)));
    const elapsed = now - capture.startedAt;
    setProgress(Math.min(1, elapsed / CLIP_DURATION_MS));
    if (elapsed < CLIP_DURATION_MS) return;
    captureRef.current = null;
    if (capture.frames.length < 4) {
      setProgress(0);
      setPhase("IDLE");
      setFeedback("Chưa đủ khung hình. Nhấn Space hoặc giơ dấu V để thử lại.");
      return;
    }
    void evaluateFrames(capture.frames, target);
  });

  // --------------------------------------------------
  // Start and stop camera
  // --------------------------------------------------

  useEffect(() => {
    if (!gameStarted || finished || !recognitionHand || !cameraReady) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    let cancelled = false;
    let tracker: HandTracker | undefined;

    async function startTracker() {
      if (!video || !canvas || !recognitionHand) return;
      try {
        const { HandTracker } = await import("../lib/vision");
        if (cancelled) return;
        tracker = new HandTracker(recognitionHand, mode === "v2");
        trackerRef.current = tracker;
        tracker.onStateChange = (state) => handleTrackerState(state);
        await tracker.start(video, canvas);
        if (!cancelled) tracker.setSampling(true);
      } catch {
        if (!cancelled) setModelError(true);
      }
    }

    void startTracker();
    return () => {
      cancelled = true;
      tracker?.stop();
      if (trackerRef.current === tracker) trackerRef.current = null;
      requestRef.current = false;
      captureRef.current = null;
      trackerStatusRef.current = { hand: false, ready: false };
    };
  }, [
    cameraReady,
    gameStarted,
    finished,
    recognitionHand,
    mode,
    modelRequest,
    videoRef,
  ]);

  useEffect(
    () => () => {
      runningRef.current = false;
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  // Start the two-minute round once the camera and model can accept a sign.
  useEffect(() => {
    if (
      !gameStarted ||
      finished ||
      (!deadlineRef.current && (!cameraReady || !modelReady))
    )
      return;
    deadlineRef.current ||= Date.now() + GAME_DURATION - hintPenaltyRef.current;

    const timer = window.setInterval(() => {
      const remaining = Math.max(0, deadlineRef.current - Date.now());
      setTimeLeft(Math.ceil(remaining / 1000));
      if (remaining <= 0) stopGame();
    }, 200);

    return () => window.clearInterval(timer);
  }, [cameraReady, gameStarted, finished, modelReady, stopGame]);

  const resetGame = () => {
    stopGame();
    modeRef.current = null;
    wordRef.current = "";
    letterIndexRef.current = 0;
    setMode(null);
    setTarget(null);
    setWord("");
    setLetterIndex(0);
    setScore(0);
    setCorrectCount(0);
    setWrongCount(0);
    setCompletedWords(0);
    setTimeLeft(120);
    setFeedback("");
    setPrediction("");
    setGameStarted(false);
    setFinished(false);
  };

  const currentLetter = word[letterIndex] ?? "";
  const isV1 = mode === "v1";
  const timerPercent = (timeLeft / 120) * 100;

  const panel =
    "rounded-3xl border border-slate-700/75 bg-slate-900/85 shadow-[0_18px_55px_#02061755]";
  const button =
    "inline-flex items-center justify-center rounded-full border border-slate-600/80 bg-slate-950/65 px-4 py-2 text-sm font-semibold text-slate-100 transition-colors hover:border-amber-300/60 hover:text-amber-100 focus-visible:outline-2 focus-visible:outline-amber-300 disabled:cursor-not-allowed disabled:opacity-50";
  const primary =
    "inline-flex items-center justify-center rounded-full bg-amber-200 px-5 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-300";
  const time = `${Math.floor(timeLeft / 60)}:${String(timeLeft % 60).padStart(2, "0")}`;
  const stage = finished ? "result" : gameStarted ? "play" : "select";
  const help =
    camera.status === "failed"
      ? camera.message
      : !cameraReady
        ? "Đang mở camera. Hãy chọn Cho phép nếu trình duyệt hỏi."
        : !modelReady
          ? "Đang tải nhận dạng bàn tay…"
          : !handPresent
            ? isV1
              ? `Đưa ${recognitionHand === "Left" ? "tay trái" : "tay phải"} vào khung hình.`
              : "Đưa tay, mặt và vai vào khung hình."
            : null;
  const stats = [
    ["Tổng điểm", score],
    ["Ký hiệu đúng", correctCount],
    ["Lượt sai", wrongCount],
    ["Từ hoàn thành", completedWords],
  ] as const;

  return (
    <MotionConfig reducedMotion="user">
      <StarryCelebration trigger={correctCount} />
      <div className="relative min-h-svh overflow-x-clip bg-[#060a17] text-slate-100">
        <StarryNightBackdrop />
        <div className="relative mx-auto max-w-6xl px-4 py-5 sm:px-8 sm:py-8">
          <header className="mb-6 flex items-center justify-between gap-3 border-b border-white/10 pb-4">
            <Link
              to="/trai-nghiem?view=explore"
              className="text-sm text-slate-300 hover:text-amber-200"
            >
              ← Chế độ học
            </Link>
            <Link
              to="/trai-nghiem"
              className="font-bold tracking-[0.22em] text-slate-100 hover:text-amber-200"
            >
              SIGNORA
            </Link>
          </header>

          <motion.main
            key={stage}
            initial={reducedMotion ? false : { opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
          >
            {stage === "select" && (
              <section className={`${panel} mx-auto max-w-4xl p-5 sm:p-9`}>
                <h1 className="text-3xl font-bold tracking-tight text-amber-100 sm:text-5xl">
                  Thử thách đôi tay
                </h1>
                <p className="mt-3 max-w-xl text-slate-300">
                  Bạn có 2 phút. Mỗi ký hiệu đúng được 10 điểm, đánh vần xong
                  một từ được thưởng thêm 20 điểm.
                </p>
                {loading && (
                  <p role="status" className="mt-5 text-sm text-slate-300">
                    Đang tải thư viện ký hiệu…
                  </p>
                )}
                {!loading && loadError && (
                  <p role="alert" className="mt-5 text-amber-200">
                    {loadError}
                  </p>
                )}

                {!loading && !loadError && (
                  <>
                    <div className="mt-5 grid gap-3 sm:grid-cols-2 sm:gap-4">
                      {(
                        [
                          {
                            mode: "v1",
                            title: "Đánh vần",
                            mark: "A",
                            detail: "Ghép từng chữ cái thành một từ tiếng Anh.",
                            ready: v1Items.length > 0,
                          },
                          {
                            mode: "v2",
                            title: "Từ nhanh",
                            mark: "✦",
                            detail:
                              "Luyện các từ trong bài Ký hiệu động. Hết một vòng, game sẽ xáo lại các từ đó.",
                            ready: v2Items.length > 0,
                          },
                        ] as const
                      ).map((option) => (
                        <motion.button
                          key={option.mode}
                          type="button"
                          onClick={() => startGame(option.mode)}
                          disabled={!option.ready}
                          whileHover={
                            !reducedMotion && option.ready
                              ? {
                                  scale: 1.02,
                                  rotate: option.mode === "v1" ? -0.6 : 0.6,
                                }
                              : undefined
                          }
                          whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                          className="rounded-2xl border border-slate-700 bg-[radial-gradient(ellipse_at_top_right,#24427299,transparent_76%)] px-5 py-5 text-left transition-colors hover:border-amber-300/60 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          <span
                            aria-hidden="true"
                            className={`text-3xl ${option.mode === "v1" ? "text-amber-200" : "text-sky-200"}`}
                          >
                            {option.mark}
                          </span>
                          <h2 className="mt-2 text-xl font-semibold">
                            {option.title}
                          </h2>
                          <p className="mt-1 text-sm text-slate-300">
                            {option.detail}
                          </p>
                        </motion.button>
                      ))}
                    </div>
                    {wordTargetsError && (
                      <p role="status" className="mt-4 text-sm text-amber-200">
                        {wordTargetsError}
                      </p>
                    )}
                    {aiDown && (
                      <p role="status" className="mt-4 text-sm text-amber-200">
                        Dịch vụ AI đang không phản hồi.
                      </p>
                    )}
                  </>
                )}
              </section>
            )}

            {stage === "result" && (
              <section className={`${panel} mx-auto max-w-3xl p-5 sm:p-9`}>
                <h1 className="text-3xl font-bold text-amber-100 sm:text-4xl">
                  {timeLeft === 0 ? "Hết giờ!" : "Kết quả lượt chơi"}
                </h1>
                <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {stats.map(([label, value]) => (
                    <div
                      key={label}
                      className="rounded-2xl border border-white/10 bg-slate-950/70 p-3"
                    >
                      <dt className="text-sm text-slate-300">{label}</dt>
                      <dd className="mt-1 text-3xl font-bold tabular-nums text-amber-100">
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-6 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={primary}
                    onClick={() => startGame(mode ?? "v1")}
                  >
                    Chơi lại
                  </button>
                  <button type="button" className={button} onClick={resetGame}>
                    Chọn kiểu chơi khác
                  </button>
                </div>
              </section>
            )}

            {stage === "play" && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="text-2xl font-bold text-amber-100 sm:text-3xl">
                    {isV1 ? "Đánh vần" : "Từ nhanh"}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-amber-300/25 bg-amber-200/10 px-3 py-2 text-sm font-semibold tabular-nums text-amber-100">
                      ✦ {score} điểm
                    </span>
                    <span
                      className={`rounded-full border px-3 py-2 text-sm font-semibold tabular-nums ${timeLeft <= 20 ? "border-rose-300/40 text-rose-200" : "border-sky-200/25 text-sky-100"}`}
                      aria-label={`Còn ${timeLeft} giây`}
                    >
                      {time}
                    </span>
                    <button type="button" className={button} onClick={stopGame}>
                      Kết thúc
                    </button>
                  </div>
                </div>
                <div
                  role="progressbar"
                  aria-label="Thời gian còn lại"
                  aria-valuemin={0}
                  aria-valuemax={120}
                  aria-valuenow={timeLeft}
                  className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-800"
                >
                  <div
                    className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500 ${timeLeft <= 20 ? "bg-rose-300" : "bg-linear-to-r from-sky-300 to-amber-200"}`}
                    style={{ width: `${timerPercent}%` }}
                  />
                </div>

                <div className="mt-5 grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                  <div className={`${panel} min-w-0 p-3 sm:p-4`}>
                    <RecognitionHandPicker
                      value={recognitionHand}
                      onChange={(hand) => {
                        setModelReady(false);
                        setModelError(false);
                        setHandPresent(false);
                        setPhase("IDLE");
                        setProgress(0);
                        setRecognitionHand(hand);
                      }}
                    />
                    <div className="practice-camera overflow-hidden rounded-2xl border border-white/10 bg-slate-950">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        autoPlay
                        className="absolute inset-0 h-full w-full -scale-x-100 object-contain"
                      />
                      <canvas
                        ref={canvasRef}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                      />
                      {help && (
                        <p
                          role="status"
                          className="absolute inset-x-3 top-3 mx-auto w-fit rounded-xl bg-slate-950/85 px-3 py-2 text-center text-sm text-slate-100"
                        >
                          {modelError && cameraReady
                            ? "Chưa tải được nhận dạng bàn tay."
                            : help}
                        </p>
                      )}
                      {prediction && (
                        <p className="absolute bottom-3 left-3 rounded-full bg-slate-950/85 px-3 py-1 text-sm text-amber-100">
                          Nhận diện: {prediction}
                        </p>
                      )}
                    </div>
                    {camera.status === "failed" && (
                      <button
                        type="button"
                        className={`${button} mt-3`}
                        onClick={() => {
                          setModelReady(false);
                          setModelError(false);
                          retryCamera();
                        }}
                      >
                        Mở lại camera
                      </button>
                    )}
                    {modelError && cameraReady && (
                      <button
                        type="button"
                        className={`${button} mt-3`}
                        onClick={() => {
                          setModelError(false);
                          setModelRequest((value) => value + 1);
                        }}
                      >
                        Tải lại nhận dạng
                      </button>
                    )}
                    <p className="mt-3 text-sm text-slate-300">
                      {phase === "SAMPLING"
                        ? isV1
                          ? "Giữ yên tay trong khung hình."
                          : "Làm trọn động tác trong khung hình."
                        : isV1
                          ? "Nhấn space để ghi hình"
                          : "Làm trọn động tác để game tự chấm và chuyển sang từ tiếp theo."}
                    </p>
                    <div
                      aria-hidden="true"
                      className="mt-2 h-1 overflow-hidden rounded-full bg-slate-800"
                    >
                      <div
                        ref={progressRef}
                        className="h-full origin-left rounded-full bg-sky-300 motion-safe:transition-transform motion-safe:duration-100"
                        style={{ transform: "scaleX(0)" }}
                      />
                    </div>
                  </div>

                  <div className="grid min-w-0 gap-3">
                    <div className={`${panel} px-4 py-5 text-center sm:px-6`}>
                      <p className="text-sm text-slate-300">
                        {isV1
                          ? "Hãy đánh vần từ sau"
                          : "Hãy thực hiện ký hiệu này"}
                      </p>
                      <motion.h2
                        key={isV1 ? word : targetItem?.item_id}
                        initial={
                          reducedMotion ? false : { opacity: 0, scale: 0.96 }
                        }
                        animate={{ opacity: 1, scale: 1 }}
                        className="mt-2 wrap-break-word text-3xl font-bold tracking-wider text-amber-100 sm:text-4xl"
                      >
                        {isV1 ? word : (targetItem?.sign_label ?? "-")}
                      </motion.h2>
                      {isV1 && (
                        <div
                          className="mt-4 flex flex-wrap justify-center gap-2"
                          aria-label={`Chữ hiện tại: ${currentLetter}`}
                        >
                          {[...word].map((letter, index) => (
                            <span
                              key={`${letter}-${index}`}
                              aria-current={
                                index === letterIndex ? "step" : undefined
                              }
                              className={`grid size-9 place-items-center rounded-lg border text-base font-bold ${index < letterIndex ? "border-emerald-300/25 bg-emerald-300/10 text-emerald-100" : index === letterIndex ? "border-amber-300/65 bg-amber-200/20 text-amber-100" : "border-white/10 bg-slate-950/60 text-slate-400"}`}
                            >
                              {letter}
                            </span>
                          ))}
                        </div>
                      )}
                      {targetItem && (
                        <div className="mt-4 flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            className={button}
                            onClick={startCapture}
                            disabled={
                              !modelReady ||
                              phase === "SAMPLING" ||
                              phase === "CORRECT" ||
                              timeLeft <= 0
                            }
                          >
                            Ghi 2,2 giây
                          </button>
                          <button
                            type="button"
                            className={button}
                            disabled={
                              showGuideVideo ||
                              timeLeft <= 0 ||
                              phase === "CORRECT"
                            }
                            aria-expanded={showGuideVideo}
                            aria-controls={
                              showGuideVideo ? "game-demo" : undefined
                            }
                            onClick={handleOpenGuideVideo}
                          >
                            {targetItem.media.demo_video
                              ? "Gợi ý · mất 5 giây"
                              : "Gợi ý"}
                          </button>
                        </div>
                      )}
                    </div>
                    <div
                      role="status"
                      className={`${panel} p-4 text-sm ${feedbackType === "success" ? "text-emerald-200" : feedbackType === "error" ? "text-rose-200" : "text-slate-200"}`}
                    >
                      {feedback ||
                        "Nhấn Space hoặc giữ dấu V rồi hạ tay để ghi ký hiệu."}
                    </div>
                    <p className="flex flex-wrap gap-x-4 gap-y-1 px-2 text-sm text-slate-300">
                      <span>
                        Đúng{" "}
                        <strong className="text-emerald-200">
                          {correctCount}
                        </strong>
                      </span>
                      <span>
                        Sai{" "}
                        <strong className="text-rose-200">{wrongCount}</strong>
                      </span>
                      <span>
                        Từ hoàn thành{" "}
                        <strong className="text-amber-100">
                          {completedWords}
                        </strong>
                      </span>
                    </p>
                    {showGuideVideo && targetItem && (
                      <motion.section
                        id="game-demo"
                        aria-labelledby="game-demo-title"
                        initial={
                          reducedMotion ? false : { opacity: 0, scale: 0.985 }
                        }
                        animate={{ opacity: 1, scale: 1 }}
                        className={`${panel} min-w-0 p-3 sm:p-4`}
                      >
                        <h2
                          id="game-demo-title"
                          className="mb-2 text-sm font-semibold text-amber-100"
                        >
                          Mẫu ký hiệu {targetItem.sign_label}
                        </h2>
                        {targetItem.media.demo_video ? (
                          <video
                            key={targetItem.item_id}
                            ref={guideVideoRef}
                            src={targetItem.media.demo_video}
                            autoPlay
                            controls
                            loop
                            playsInline
                            className="aspect-video w-full rounded-xl bg-black"
                          />
                        ) : targetItem.steps.length ? (
                          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-200">
                            {targetItem.steps.map((step, index) => (
                              <li key={index}>{step.text}</li>
                            ))}
                          </ol>
                        ) : (
                          <p role="status" className="text-sm text-slate-300">
                            Từ này chưa có video mẫu trong thư viện.
                          </p>
                        )}
                      </motion.section>
                    )}
                  </div>
                </div>
              </>
            )}
          </motion.main>
        </div>
      </div>
    </MotionConfig>
  );
}
