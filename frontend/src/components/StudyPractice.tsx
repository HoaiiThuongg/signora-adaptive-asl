import { lazy, Suspense, useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { getFeedback, getWordCapabilities, getWordFeedback, isStaticReferenceVisual, isWordReferenceVisual, type FeedbackItem, type FeedbackVisual, type PracticeSuggestion } from '../api/ai'
import { study, type StudySkipException, type StudyState } from '../api/study'
import { ApiError } from '../api/http'
import type { AttemptErrorPayload, LessonItem } from '../api/types'
import { PracticeCapture, isNewPose, sampleFrame, type PracticeFrame } from '../lib/practiceCapture'
import { CLIP_DURATION_MS, COUNTDOWN_STEP_MS, isCaptureSpace, VCaptureTrigger } from '../lib/captureTrigger'
import { usePracticeCamera } from '../lib/usePracticeCamera'
import type { HandTracker, RecognitionHand, TrackerState } from '../lib/vision'
import RecognitionHandPicker from '../components/RecognitionHandPicker'
import { studyButton, studyPanel, studySecondary } from '../components/StudyShell'

import { captureHand } from '../lib/captureHand'
import { computeDeviations } from '../lib/compare'
import { getReferenceHand } from '../data/referenceHands'
import type { ComparePanelProps } from './ComparePanel'
import StarryCelebration from './StarryCelebration'
import PracticeSuggestionCard from './PracticeSuggestionCard'
import { dynamicLabelKey, isMotionLetter } from '../lib/learning'
import { buildUserWordReplay } from '../lib/drawWordSkeleton'
import { getMovementActionLabel } from '../lib/drawLiveWordOverlay'

const ComparePanel = lazy(() => import('./ComparePanel'))
const Level3Guide = lazy(() => import('../components/Level3Guide'))

type DisplayResult = {
  message: string
  feedback?: FeedbackItem
  level?: number | null
  reference?: FeedbackVisual
  done?: boolean
  skipped?: boolean
  comparison?: Pick<ComparePanelProps, 'youCanvas' | 'userLandmarks' | 'deviations' | 'userWordReplay'>
  errors?: AttemptErrorPayload[]
  motionNotes?: string[]
  practiceSuggestion?: PracticeSuggestion | null
  overlayLabel?: string
  wristPath?: [number, number][]
}

export default function StudyPractice({ code, state, item, onState, hand, onHandChange, previousPose }: {
  code: string; state: StudyState; item: LessonItem; onState: (state: StudyState) => void
  hand: RecognitionHand; onHandChange: (hand: RecognitionHand) => void
  previousPose: RefObject<PracticeFrame['hand']['landmarks']>
}) {
  const { camera, videoRef, retry: retryCamera } = usePracticeCamera()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const trackerRef = useRef<HandTracker | null>(null)
  const word = item.item_type === 'dynamic' && !isMotionLetter(item.sign_label)
  const dynamic = item.item_type === 'dynamic'
  const captureMode = word ? 'dynamic' : item.item_type === 'dynamic' ? 'motion-letter' : 'static'
  const captureRef = useRef(new PracticeCapture(captureMode))
  const manualClip = useRef<{ startedAt: number; frames: PracticeFrame[]; interrupted?: boolean } | null>(null)
  const gesture = useRef(new VCaptureTrigger())
  const armed = useRef(false)
  const awaitingAction = useRef(false)
  const captureProgress = useRef<HTMLProgressElement>(null)
  const resumeAt = useRef(0)
  const inFlight = useRef(0)
  const lastReference = useRef<FeedbackVisual | null>(null)
  const pending = useRef<{ observation: object; display: DisplayResult; skipException?: StudySkipException } | null>(null)
  const saveException = useRef<StudySkipException | undefined>(undefined)
  const [model, setModel] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [modelRequest, setModelRequest] = useState(0)
  const [phase, setPhase] = useState<'waiting' | 'capturing' | 'sending' | 'result' | 'save-error'>('waiting')
  const [countdown, setCountdown] = useState(0)
  const [triggerMode, setTriggerMode] = useState<'countdown' | 'gesture'>('countdown')
  const [gestureArmed, setGestureArmed] = useState(false)
  const [result, setResult] = useState<DisplayResult | null>(null)
  const [celebration, setCelebration] = useState(0)
  const guideVideoRef = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(state.revision ?? 0)
  const [history, setHistory] = useState(state.history ?? {})
  const [maxAttempt, setMaxAttempt] = useState(state.valid_count ?? 0)
  const [ungraded, setUngraded] = useState(state.ungraded_count ?? 0)

  async function persist(entry: NonNullable<typeof pending.current>, generation: number) {
    if (!state.run_id) return
    const observation = entry.observation as { client_id: string; item_id: number; revision: number; status: string; is_correct: boolean | null }
    const receipt = observation.status === 'skipped'
      ? await study.skip(code, state.run_id, observation.item_id, observation.revision, observation.client_id, entry.skipException)
      : await study.attempt(code, state.run_id, observation)
    if (generation !== inFlight.current) return
    pending.current = null
    saveException.current = undefined
    setRevision(observation.revision + 1)
    if (observation.is_correct !== null) setMaxAttempt((value) => value + 1)
    else if (observation.status !== 'skipped') setUngraded((value) => value + 1)
    setResult({ ...entry.display, done: receipt.item_finished, skipped: observation.status === 'skipped' })
    if (observation.is_correct === true) {
      guideVideoRef.current?.pause()
      setCelebration((value) => value + 1)
    }
    if (!receipt.item_finished && !dynamic) {
      captureRef.current = new PracticeCapture(captureMode)
      resumeAt.current = performance.now() + 1000
      awaitingAction.current = false
      armed.current = true
    }
    if (captureProgress.current) captureProgress.current.value = 0
    setPhase('result')
  }

  async function saveWithoutGrade(status: 'invalid_landmarks' | 'skipped', message: string, currentRevision = revision) {
    const entry = {
      observation: { client_id: crypto.randomUUID(), revision: currentRevision, item_id: item.item_id, status, is_correct: null },
      display: { message },
      skipException: status === 'skipped' ? pending.current?.skipException ?? saveException.current : undefined,
    }
    pending.current = entry
    await retrySave()
  }

  function showSaveError(problem: unknown) {
    saveException.current = problem instanceof ApiError && problem.status === 422 ? 'observation_rejected'
      : problem instanceof ApiError && problem.status === 409 ? 'save_conflict' : 'save_failed'
    setError(problem instanceof Error ? problem.message : 'Chưa lưu được lượt chấm.')
    setPhase('save-error')
  }

  async function record(frames: PracticeFrame[], tracker: HandTracker, generation: number) {
    const duration = frames.at(-1)!.hand.timestamp_ms - frames[0].hand.timestamp_ms
    const clientId = crypto.randomUUID()
    const landmarks = frames.findLast(({ hand: frame }) => frame.landmarks)?.hand.landmarks
      ?.map(([x, y, z]) => ({ x, y, z })) ?? null
    const snapshot = captureHand(videoRef.current, landmarks)
    try {
      const condition = state.condition ?? 'fixed'
      const wordFrames = word ? frames.flatMap(({ word }) => word ? [word] : []) : []
      const frameSize = {
        width: tracker.frameSize.width || videoRef.current?.videoWidth || 640,
        height: tracker.frameSize.height || videoRef.current?.videoHeight || 480,
      }
      const response = word
        ? await (async () => {
            const capabilities = await getWordCapabilities()
            const target = capabilities.supported_targets.find((label) => dynamicLabelKey(label) === dynamicLabelKey(item.sign_label))
            if (!target) throw new Error('AI chưa hỗ trợ ký hiệu được giao.')
            return getWordFeedback({
              targetLabel: target,
              ...frameSize,
              fps: (wordFrames.length - 1) * 1000 / Math.max(duration, 1),
              frames: wordFrames,
            }, condition, history)
          })()
        : await getFeedback({
            targetLabel: item.sign_label, ...frameSize, frames: frames.map(({ hand: frame }) => frame),
          }, condition, history)
      if (generation !== inFlight.current) return
      const recognized = response.is_correct !== null && (response.recognition.status === 'recognized'
        || (captureMode === 'motion-letter' && response.status !== 'not_evaluated'))
      const wrong = recognized && response.is_correct === false
      const feedback = wrong ? response.feedbacks[0] : undefined
      const level = wrong ? [1, 2, 3].includes(response.feedback_level ?? 0) ? response.feedback_level : null : null
      const visual = response.feedbacks.find(
        (entry) => word ? isWordReferenceVisual(entry.visual) :
          isStaticReferenceVisual(entry.visual) && entry.visual.landmarks.length === 21,
      )?.visual
      if (visual) lastReference.current = visual
      const reference = lastReference.current
      const component = feedback?.component
      tracker.highlightLandmarks = level === 2 ? feedback?.highlight_landmarks ?? [] : []
      tracker.referenceVisual = level === 2 && isStaticReferenceVisual(reference) ? reference : null
      const wordOverlay = condition === 'adaptive' && (level === 2 || level === 3)
        && isWordReferenceVisual(reference) && (component === 'H' || component === 'L' || component === 'M')
        ? { component, frames: reference.frames, highlightLandmarks: feedback?.highlight_landmarks ?? [], targetLabel: item.sign_label }
        : null
      tracker.wordOverlay = wordOverlay
      setHistory(response.history)
      const errorType = feedback?.error_type
      const recognitionStatus = response.recognition.status
      const ungradedStatus = response.reason === 'invalid_landmarks' || recognitionStatus === 'invalid_landmarks'
        ? 'invalid_landmarks'
        : recognitionStatus === 'no_hand' || recognitionStatus === 'unsupported_target' ? recognitionStatus : 'uncertain'
      const retryMessage = response.jz_feedback?.message
        || response.feedbacks[0]?.hint
        || ({
          no_hand: word ? 'Camera chưa thấy tay. Lùi ra để thấy mặt, hai vai và tay rồi thử lại.' : 'Camera chưa thấy tay. Đưa tay vào khung rồi thử lại.',
          invalid_landmarks: 'Camera mất dấu tay trong lúc ghi. Giữ tay trong khung cho đến khi ghi xong.',
          unsupported_target: 'AI chưa hỗ trợ chấm ký hiệu này. Bạn có thể bỏ qua để tiếp tục.',
          uncertain: word ? 'AI chưa chắc về động tác. Giữ mặt, hai vai và tay trong khung, rồi làm trọn động tác.' : 'AI chưa chắc về tư thế. Giữ tay rõ trong khung rồi thử lại.',
        }[ungradedStatus])
      const entry = {
        observation: {
          client_id: clientId, revision, item_id: item.item_id,
          status: recognized ? 'recognized' : ungradedStatus,
          is_correct: recognized ? response.is_correct : null,
          predicted_sign: response.recognition.predicted_label,
          model_confidence: response.recognition.model_confidence,
          duration_ms: duration, feedback_level_shown: level,
          feedback_error_type: level && ['handshape', 'orientation', 'location', 'movement'].includes(errorType ?? '') ? errorType : null,
          feedback_version: response.feedback_version,
          errors: wrong ? response.errors.map((entry) => ({ ...entry, details: entry.details?.slice(0, 500) })) : [],
          history: response.history,
        },
        display: {
          message: recognized ? response.is_correct ? 'Đúng ký hiệu rồi!' : feedback?.message ?? 'Bạn hãy chỉnh lại ký hiệu và thử lại.'
            : retryMessage,
          motionNotes: condition === 'adaptive' && level && level >= 2 && response.jz_feedback?.status === 'ok'
            ? response.jz_feedback.notes : undefined,
          practiceSuggestion: wrong ? response.practice_suggestion : null,
          overlayLabel: wordOverlay?.component === 'H' ? 'Chỉnh các ngón được tô sáng'
            : wordOverlay?.component === 'L' ? 'Đưa tay vào vòng đích'
            : wordOverlay ? getMovementActionLabel(wordOverlay.frames, item.sign_label) : undefined,
          wristPath: captureMode === 'motion-letter'
            ? frames.flatMap(({ hand: frame }) => {
                const tip = frame.landmarks?.[item.sign_label.trim().toUpperCase() === 'J' ? 20 : 8]
                return tip ? [[tip[0], tip[1]] as [number, number]] : []
              })
            : undefined,
          feedback, level, reference: lastReference.current ?? undefined,
          comparison: level === 2 && (landmarks || wordFrames.length) ? {
            ...snapshot,
            deviations: landmarks ? computeDeviations(landmarks, getReferenceHand(item.sign_label).points) : {
              handshape_pct: 0, orientation_deg: 0, location_pct: 0, movement_pct: null,
            },
            userWordReplay: word ? buildUserWordReplay(wordFrames, hand, frameSize.width / frameSize.height) : null,
          } : undefined,
          errors: wrong ? response.errors : undefined,
        },
      }
      pending.current = entry
      await persist(entry, generation)
    } catch (problem) {
      if (generation !== inFlight.current) return
      if (pending.current) {
        showSaveError(problem)
        return
      }
      const failure = {
        observation: {
          client_id: clientId, revision, item_id: item.item_id,
          status: 'ai_request_failed', is_correct: null, duration_ms: duration,
        },
        display: { message: 'Dịch vụ nhận diện chưa phản hồi. Lượt này không trừ lượt hợp lệ.' },
      }
      pending.current = failure
      try {
        await persist(failure, generation)
      } catch (saveProblem) {
        if (generation !== inFlight.current) return
        showSaveError(saveProblem)
      }
    }
  }

  const receive = useEffectEvent((tracking: TrackerState) => {
    if (!tracking.modelReady || !trackerRef.current) return
    const now = performance.now()
    if (dynamic) {
      const clip = manualClip.current
      if (!clip) {
        if (canStart && triggerMode === 'gesture') {
          const signal = gesture.current.update(tracking.landmarks, now)
          if (signal === 'armed') setGestureArmed(true)
          if (signal === 'start') startRecording()
        }
        return
      }
      if (clip.interrupted) return
      clip.frames.push(sampleFrame(tracking, Math.round(now)))
      const elapsed = now - clip.startedAt
      if (captureProgress.current) captureProgress.current.value = Math.min(elapsed / CLIP_DURATION_MS, 1)
      if (elapsed >= CLIP_DURATION_MS) finishClip()
      return
    }
    if (!armed.current) return
    if (now < resumeAt.current) return
    const frame = sampleFrame(tracking, Math.round(now))
    if (previousPose.current && !isNewPose(previousPose.current, frame.hand.landmarks)) return
    previousPose.current = null
    const capture = captureRef.current
    const frames = capture.push(frame)
    if (captureProgress.current) captureProgress.current.value = frames ? 1 : capture.progress
    if (frames) {
      previousPose.current = frame.hand.landmarks
      armed.current = false
      awaitingAction.current = true
      setPhase('sending')
      void record(frames, trackerRef.current, inFlight.current)
    } else {
      setPhase(capture.collecting ? 'capturing' : 'waiting')
    }
  })

  useEffect(() => {
    if (camera.status !== 'ready') return
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return
    let stopped = false
    let tracker: HandTracker | undefined
    void (async () => {
      try {
        const { HandTracker } = await import('../lib/vision')
        if (stopped) return
        tracker = new HandTracker(hand, word)
        tracker.onStateChange = (frame) => receive(frame)
        trackerRef.current = tracker
        await tracker.start(video, canvas)
        if (stopped) return
        tracker.setSampling(true)
        if (!dynamic && !awaitingAction.current) armed.current = true
        setModel('ready')
      } catch {
        if (!stopped) setModel('failed')
      }
    })()
    return () => {
      stopped = true
      armed.current = false
      if (manualClip.current) manualClip.current.interrupted = true
      gesture.current.reset()
      tracker?.stop()
      trackerRef.current = null
    }
  }, [camera.status, dynamic, hand, modelRequest, videoRef, word])

  useEffect(() => () => { inFlight.current++ }, [])

  async function next() {
    setError('')
    setPhase('sending')
    try { onState(await study.resume(code)) }
    catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Chưa thể mở ký hiệu tiếp theo.')
      setPhase('result')
    }
  }

  const advance = useEffectEvent(next)
  useEffect(() => {
    if (!result?.done || phase !== 'result' || error) return
    const timer = window.setTimeout(() => void advance(), result.skipped ? 0 : 2300)
    return () => window.clearTimeout(timer)
  }, [result?.done, result?.skipped, phase, error])

  async function retrySave() {
    const entry = pending.current
    if (!entry) return
    setError('')
    setPhase('sending')
    try { await persist(entry, inFlight.current) }
    catch (problem) {
      showSaveError(problem)
    }
  }

  const canStart = dynamic && model === 'ready' && camera.status === 'ready' && countdown === 0
    && !result?.done && (phase === 'waiting' || phase === 'result')
  const canSkip = !result?.done && phase !== 'sending'

  function prepareRecording() {
    gesture.current.reset()
    setGestureArmed(false)
    if (captureProgress.current) captureProgress.current.value = 0
    setResult(null)
    setError('')
  }

  function startRecording() {
    if (manualClip.current || pending.current || !trackerRef.current) return
    prepareRecording()
    manualClip.current = { startedAt: performance.now(), frames: [] }
    setPhase('capturing')
  }

  function triggerCapture() {
    if (!canStart) return
    if (triggerMode === 'gesture') startRecording()
    else {
      prepareRecording()
      setCountdown(3)
    }
  }

  const onSpace = useEffectEvent((event: KeyboardEvent) => {
    if (!canStart || !isCaptureSpace(event)) return
    event.preventDefault()
    triggerCapture()
  })
  const startAfterCountdown = useEffectEvent(startRecording)
  useEffect(() => {
    if (!dynamic) return
    const handle = (event: KeyboardEvent) => onSpace(event)
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [dynamic])

  useEffect(() => {
    if (!countdown) return
    const timer = window.setTimeout(() => {
      if (pending.current) return
      setCountdown(countdown - 1)
      if (countdown !== 1) return
      if (model !== 'ready' || camera.status !== 'ready' || !trackerRef.current) return
      startAfterCountdown()
    }, COUNTDOWN_STEP_MS)
    return () => window.clearTimeout(timer)
  }, [countdown, camera.status, model])

  const finishClip = useEffectEvent(() => {
    if (!manualClip.current) return
    const { frames, interrupted } = manualClip.current
    manualClip.current = null
    gesture.current.reset()
    setGestureArmed(false)
    const tracker = trackerRef.current
    if (captureProgress.current) captureProgress.current.value = 1
    if (interrupted || !tracker || (word ? frames.filter((frame) => frame.word).length : frames.length) < 4) {
      void saveWithoutGrade('invalid_landmarks', 'Chưa đủ khung hình để chấm. Hãy kiểm tra camera rồi thử lại.')
      return
    }
    setPhase('sending')
    void record(frames, tracker, inFlight.current)
  })
  useEffect(() => {
    if (!dynamic || phase !== 'capturing' || !manualClip.current) return
    // Wait briefly for the final sampled frame as the regular lesson does.
    // The timer still closes the clip if the tracker stops publishing frames.
    const remaining = CLIP_DURATION_MS + 150 - (performance.now() - manualClip.current.startedAt)
    const timer = window.setTimeout(() => finishClip(), Math.max(0, remaining))
    return () => window.clearTimeout(timer)
  }, [dynamic, phase])

  async function skip() {
    if (!canSkip) return
    armed.current = false
    awaitingAction.current = true
    manualClip.current = null
    setCountdown(0)
    if (captureProgress.current) captureProgress.current.value = 0
    if (phase !== 'save-error') {
      await saveWithoutGrade('skipped', 'Đã bỏ qua ký hiệu này.')
      return
    }
    setError('')
    setPhase('sending')
    try {
      const current = await study.resume(code)
      if (current.phase !== 'practice' || current.run_id !== state.run_id || current.item_id !== item.item_id) {
        onState(current)
        return
      }
      await saveWithoutGrade('skipped', 'Đã bỏ qua ký hiệu này.', current.revision)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Chưa thể bỏ qua ký hiệu.')
      setPhase('save-error')
    }
  }

  const autoRetry = Boolean(!dynamic && result && !result.done)
  const message = phase === 'sending' ? 'Đang chấm hoặc lưu lượt thử…' :
    countdown > 0 ? 'Chuẩn bị vào tư thế…' :
    phase === 'capturing' ? captureMode === 'static' ? 'Giữ yên tư thế bàn tay…' : 'Đang ghi chuyển động…' :
    phase === 'save-error' ? 'Lượt chấm đang chờ lưu.' :
    dynamic && !result?.done && triggerMode === 'gesture' ? (gestureArmed
      ? 'Hạ dấu V rồi thực hiện ký hiệu để bắt đầu ghi.'
      : 'Nhấn Space hoặc giữ dấu V rồi hạ tay để ghi ký hiệu.') :
    dynamic && !result?.done ? (word ? 'Đưa mặt, vai và hai tay vào khung rồi nhấn Space hoặc Bắt đầu.' :
      'Đưa tay vào khung rồi nhấn Space hoặc Bắt đầu.') :
    autoRetry ? 'Chỉnh lại tư thế hoặc hạ tay rồi đưa lên để hệ thống tự chấm tiếp.' :
    phase === 'waiting' ? 'Đưa tay vào khung và giữ tư thế của ký hiệu này.' : result?.message

  return (
    <article className="space-y-4">
      <StarryCelebration trigger={celebration} />
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-slate-300">Lượt {state.run_order}/2 · Ký hiệu {state.item_number}/{state.item_count} · {captureMode === 'static' ? 'Tĩnh' : 'Động'}</p>
          <h1 className="text-4xl font-bold text-amber-100">{word ? item.sign_label : `Chữ ${item.sign_label}`}</h1>
        </div>
        <p className="text-sm text-slate-300">{maxAttempt}/6 lượt hợp lệ{ungraded > 0 && ` · ${ungraded} lượt không chấm được`}</p>
      </header>
      <div className="grid items-start gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className={`${studyPanel} order-2 md:order-1`}>
          <h2 className="text-xl font-semibold">Hướng dẫn thực hiện</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate-200">
            {item.steps.map((step, index) => <li key={index}>{step.text}</li>)}
          </ol>
          {item.media.demo_video && <video
            ref={guideVideoRef} className="mt-4 w-full rounded-xl" src={item.media.demo_video}
            autoPlay={celebration === 0} controls={celebration === 0} loop playsInline preload="metadata"
            onPlay={(event) => { if (celebration > 0) event.currentTarget.pause() }}
          />}
        </section>
        <section className={`${studyPanel} order-1 md:order-2`}>
          <RecognitionHandPicker value={hand} disabled={countdown > 0 || (dynamic && phase === 'capturing') || phase === 'sending' || phase === 'save-error' || !!result} onChange={(value) => {
            captureRef.current = new PracticeCapture(captureMode)
            gesture.current.reset()
            setGestureArmed(false)
            previousPose.current = null
            if (captureProgress.current) captureProgress.current.value = 0
            armed.current = false
            setPhase('waiting')
            setModel('loading')
            onHandChange(value)
          }} />
          {dynamic && !result?.done && <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Cách bắt đầu ghi động tác">
            {([['countdown', 'Đếm ngược 3–2–1'], ['gesture', 'Space hoặc dấu V']] as const).map(([mode, label]) => (
              <button key={mode} type="button" aria-pressed={triggerMode === mode}
                className={triggerMode === mode ? studyButton : studySecondary}
                disabled={countdown > 0 || phase === 'capturing' || phase === 'sending' || phase === 'save-error'}
                onClick={() => {
                  gesture.current.reset()
                  setGestureArmed(false)
                  setTriggerMode(mode)
                }}>{label}</button>
            ))}
          </div>}
          <div className="practice-camera overflow-hidden rounded-2xl border border-white/10 bg-slate-950">
            <video ref={videoRef} muted playsInline autoPlay className="absolute inset-0 h-full w-full -scale-x-100 object-contain" />
            <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
            {countdown > 0 && <div className="pointer-events-none absolute inset-0 grid place-items-center bg-slate-950/45">
              <span aria-live="assertive" className="text-7xl font-bold text-amber-100">{countdown}</span>
            </div>}
            {camera.status !== 'ready' && <p role="status" className="absolute inset-x-4 top-5 text-center text-sm">{camera.message ?? 'Đang mở camera. Chọn Cho phép nếu trình duyệt hỏi.'}</p>}
            {result?.overlayLabel && !result.done && <p className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-slate-950/85 px-3 py-1 text-sm text-amber-100">{result.overlayLabel}</p>}
          </div>
          <progress ref={captureProgress} max={1} value={0} aria-label="Tiến độ nhận diện ký hiệu"
            className="mt-3 block h-1.5 w-full overflow-hidden rounded-full accent-sky-300" />
          {camera.status === 'failed' && <button className={`${studySecondary} mt-3`} onClick={() => { setModel('loading'); retryCamera() }}>Mở lại camera</button>}
          {camera.status === 'ready' && model === 'loading' && <p className="mt-3 text-sm" role="status">Đang tải nhận dạng bàn tay…</p>}
          {camera.status === 'ready' && model === 'failed' && <button className={`${studySecondary} mt-3`} onClick={() => { setModel('loading'); setModelRequest((value) => value + 1) }}>Tải lại nhận dạng</button>}
          {dynamic && !result?.done && <button type="button" className={`${studyButton} mt-3`} disabled={!canStart} onClick={triggerCapture}>Bắt đầu</button>}
          {canSkip && <button type="button" className={`${studySecondary} ml-2 mt-3`} onClick={() => void skip()}>Khó quá, bỏ qua</button>}
          {(autoRetry || (dynamic && result && !result.done)) && <p className="mt-4 font-semibold text-amber-100">{result?.message}</p>}
          <p role="status" className={autoRetry ? "mt-1 text-sm text-sky-200" : "mt-4 font-semibold text-amber-100"}>{message}</p>
          {result?.feedback?.hint && result.level === 1 && <p className="mt-2 text-slate-300">{result.feedback.hint}</p>}
          {!!result?.motionNotes?.length && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-200">
            {result.motionNotes.map((note) => <li key={note}>{note}</li>)}
          </ul>}
          {result?.practiceSuggestion && <PracticeSuggestionCard suggestion={result.practiceSuggestion} />}
          {result?.comparison && <Suspense><div className="mt-4"><ComparePanel
            {...result.comparison} signLabel={item.sign_label} itemType={item.item_type} userWristPath={result.wristPath ?? null}
            errors={result.errors ?? []} aiFeedback={result.feedback} aiReference={isStaticReferenceVisual(result.reference) ? result.reference.landmarks : undefined}
            wordReference={isWordReferenceVisual(result.reference) ? result.reference : null} hand={hand} level={2}
          /></div></Suspense>}
          {result?.feedback && result.level === 3 && <Suspense><Level3Guide signLabel={item.sign_label} itemType={item.item_type} steps={item.steps} hints={[]} handshapeSeverity={null} aiFeedback={result.feedback} aiReference={isStaticReferenceVisual(result.reference) ? result.reference.landmarks : undefined} wordReference={isWordReferenceVisual(result.reference) ? result.reference : null} hand={hand} /></Suspense>}
          {error && <p className="mt-2 text-rose-200" role="alert">{error}</p>}
          {phase === 'result' && result?.done && (error
            ? <button className={`${studyButton} mt-4`} onClick={() => void next()}>Thử chuyển lại</button>
            : <p className="mt-2 text-sm text-sky-200">Đang chuẩn bị phần tiếp theo…</p>)}
          {phase === 'save-error' && <button className={`${studyButton} mt-4`} onClick={() => void retrySave()}>Lưu lại lượt chấm</button>}
        </section>
      </div>
    </article>
  )
}
