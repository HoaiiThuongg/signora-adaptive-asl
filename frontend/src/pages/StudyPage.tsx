import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { study, type StudyItemType, type StudyState, type StudyTypeRatings } from '../api/study'
import { adaptiveQuestions, usabilityQuestions } from '../lib/studyQuestions'
import type { PracticeFrame } from '../lib/practiceCapture'
import type { RecognitionHand } from '../lib/vision'
import StudyPractice from '../components/StudyPractice'
import StudyShell, { studyButton, studyInput, studyPanel, studySecondary } from '../components/StudyShell'
import { useLearningCatalog } from '../lib/useLearningCatalog'

const ACCESS_KEY = 'signora_study_access'
const message = (error: unknown) => error instanceof Error ? error.message : 'Thao tác chưa hoàn tất.'

export default function StudyPage() {
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [session, setSession] = useState(() => sessionStorage.getItem(ACCESS_KEY) ?? '')
  const [state, setState] = useState<StudyState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!session) return
    let active = true
    void study.resume(session).then(
      (data) => { if (active) setState(data) },
      (problem: unknown) => { if (active) setError(message(problem)) },
    )
    return () => { active = false }
  }, [session])

  async function run(action: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setError('')
    try { await action() }
    catch (problem) { setError(message(problem)) }
    finally { setBusy(false) }
  }

  function reset() {
    sessionStorage.removeItem(ACCESS_KEY)
    setSession('')
    setCode('')
    setState(null)
    setError('')
  }

  function openCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const access = code.trim()
    void run(async () => {
      const data = await study.resume(access)
      sessionStorage.setItem(ACCESS_KEY, access)
      setSession(access)
      setState(data)
    })
  }

  function enroll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void run(async () => setState(await study.enroll(session, {
      name: String(form.get('name')).trim(),
      age: Number(form.get('age')),
      experience: form.get('experience'),
      camera_experience: form.get('camera_experience'),
      consent: form.get('consent') === 'on',
    })))
  }

  function finishBlock(score: number, ratings: StudyTypeRatings) {
    const runId = state?.run_id
    if (!runId) return
    void run(async () => {
      setState(await study.survey(session, runId, score, ratings))
    })
  }

  return (
    <StudyShell>
      {error && <p role="alert" className="mx-auto mb-4 max-w-2xl rounded-xl bg-rose-950/85 p-3 text-rose-100">{error}</p>}
      {!session && (
        <form className={`${studyPanel} mx-auto grid max-w-lg gap-4`} onSubmit={openCode}>
          <h1 className="text-3xl font-bold text-amber-100">Tham gia thử nghiệm</h1>
          <p className="text-slate-300">Dùng mã truy cập mà nhóm nghiên cứu đã gửi cho bạn. Bạn có thể dùng lại chính mã này để tiếp tục.</p>
          <label>Mã truy cập<input value={code} onChange={(event) => setCode(event.target.value)} type="password" autoComplete="off" className={studyInput} required /></label>
          <button type="submit" className={studyButton} disabled={busy}>Vào thử nghiệm</button>
        </form>
      )}
      {session && !state && (
        <div className={`${studyPanel} mx-auto max-w-lg`}>
          {!error && <p role="status">Đang tải lượt thử nghiệm…</p>}
          <button className={`${studySecondary} mt-3`} onClick={reset}>Nhập mã khác</button>
        </div>
      )}
      {state && state.phase !== 'done' && !state.profile_complete && (
        <form className={`${studyPanel} mx-auto grid max-w-2xl gap-4`} onSubmit={enroll}>
          <h1 className="text-3xl font-bold text-amber-100">Trước khi bắt đầu</h1>
          <ol className="list-decimal space-y-2 pl-5 text-slate-200">
            <li>Điền thông tin và cho phép camera khi vào bài.</li>
            <li>Luyện hai bộ ký hiệu theo thứ tự đã phân. Giữ tư thế cho ký hiệu tĩnh và làm trọn chuyển động cho ký hiệu động.</li>
            <li>Xem phản hồi và thử lại khi cần. Bạn có thể bỏ qua các câu khảo sát.</li>
          </ol>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label>Tên hoặc biệt danh<input name="name" className={studyInput} required maxLength={80} autoComplete="off" /></label>
            <label>Tuổi<input name="age" type="number" min={18} max={120} className={studyInput} required /></label>
          </div>
          <label>Kinh nghiệm ASL<select name="experience" className={studyInput} required defaultValue="">
            <option value="" disabled>Chọn một mức</option><option value="none">Chưa từng học</option><option value="beginner">Mới bắt đầu</option><option value="experienced">Đã học hoặc dùng thường xuyên</option>
          </select></label>
          <label>Mức độ quen với webcam<select name="camera_experience" className={studyInput} required defaultValue="">
            <option value="" disabled>Chọn một mức</option><option value="rarely">Ít dùng</option><option value="sometimes">Thỉnh thoảng</option><option value="often">Thường xuyên</option>
          </select></label>
          <label className="flex items-start gap-2 text-sm text-slate-200"><input name="consent" type="checkbox" required className="mt-1 accent-amber-200" /> Tôi đồng ý tham gia và cho nhóm sử dụng thông tin trên cùng kết quả luyện tập để thống kê nghiên cứu.</label>
          <button className={studyButton} disabled={busy}>Tiếp tục</button>
        </form>
      )}
      {state?.profile_complete && state.phase === 'ready' && (
        <section className={`${studyPanel} mx-auto max-w-2xl`}>
          <p className="text-sm text-slate-300">{state.participant} · Lượt {state.run_order}/2</p>
          <h1 className="mt-2 text-3xl font-bold text-amber-100">Sẵn sàng luyện tập</h1>
          <p className="mt-3 text-slate-200">Bộ này có {state.item_count} ký hiệu. Xem mẫu rồi làm theo hướng dẫn của từng ký hiệu trước camera. Mỗi ký hiệu có tối đa 6 lượt chấm hợp lệ.</p>
          <button className={`${studyButton} mt-5`} disabled={busy} onClick={() => void run(async () => setState(await study.start(session, state.run_id!)))}>Bắt đầu lượt {state.run_order}</button>
        </section>
      )}
      {state?.profile_complete && state.phase === 'practice' && <PracticeLoader state={state} code={session} onState={setState} />}
      {state?.phase === 'survey' && <BlockSurvey key={state.run_id} state={state} busy={busy} submit={finishBlock} />}
      {state?.phase === 'done' && <ThankYou code={session} submitted={!!state.questionnaire_submitted} adaptiveOrder={state.adaptive_run_order} leave={() => { reset(); navigate('/trai-nghiem') }} />}
    </StudyShell>
  )
}

function PracticeLoader({ code, state, onState }: { code: string; state: StudyState; onState: (value: StudyState) => void }) {
  const catalog = useLearningCatalog()
  const [hand, setHand] = useState<RecognitionHand>('Right')
  const previousPose = useRef<PracticeFrame['hand']['landmarks']>(null)
  const item = catalog.items?.find(({ item_id }) => item_id === state.item_id)
  if (catalog.error) return <div className={studyPanel} role="alert">{catalog.error} <button className={studySecondary} onClick={catalog.retry}>Thử lại</button></div>
  if (!catalog.items) return <p role="status">Đang tải ký hiệu được phân…</p>
  if (!item) return <p role="alert">Ký hiệu được phân hiện không khả dụng. Hãy báo người điều phối.</p>
  return <StudyPractice key={`${state.run_id}:${item.item_id}`} code={code} state={state} item={item}
    onState={onState} hand={hand} onHandChange={setHand} previousPose={previousPose} />
}

const agreement = ['Hoàn toàn không đồng ý', 'Không đồng ý', 'Trung lập', 'Đồng ý', 'Hoàn toàn đồng ý']
const helpfulnessLabels = ['Không hữu ích', 'Ít hữu ích', 'Bình thường', 'Hữu ích', 'Rất hữu ích']
const easeLabels = ['Rất khó', 'Khó', 'Bình thường', 'Dễ', 'Rất dễ']
const itemTypeNames: Record<StudyItemType, string> = { static: 'Ký hiệu tĩnh', dynamic: 'Ký hiệu động' }
const ratingIcons = ['☹', '◔', '◐', '☺', '✦']

function BlockSurvey({ state, busy, submit }: {
  state: StudyState; busy: boolean; submit: (score: number, ratings: StudyTypeRatings) => void
}) {
  const [helpfulness, setHelpfulness] = useState(0)
  const [ratings, setRatings] = useState<StudyTypeRatings>({})

  return (
    <form className={`${studyPanel} mx-auto max-w-2xl`} onSubmit={(event) => {
      event.preventDefault()
      submit(helpfulness, ratings)
    }}>
      <h1 className="text-3xl font-bold text-amber-100">{state.run_order === 1 ? 'Bạn đã hoàn thành bộ thứ nhất' : 'Bạn đã hoàn thành cả hai bộ'}</h1>
      <p className="mt-3 text-sm text-slate-300">Hãy nghĩ về bộ vừa luyện. Bạn có thể bỏ trống câu nào mình chưa có đủ trải nghiệm để trả lời.</p>
      {(state.survey_item_types ?? []).map((kind) => <section key={kind} className="mt-5 space-y-3 border-t border-white/10 pt-4">
        <h2 className="font-semibold text-amber-100">{itemTypeNames[kind]}</h2>
        <fieldset>
          <legend className="mb-2 text-sm">Bạn thấy các ký hiệu thuộc loại này dễ làm đến mức nào?</legend>
          <Rating name={`${kind}-ease`} labels={easeLabels} value={ratings[kind]?.ease ?? 0}
            onChange={(ease) => setRatings((current) => ({ ...current, [kind]: { ...current[kind], ease } }))} />
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm">Phản hồi giúp bạn sửa cách làm các ký hiệu này đến mức nào?</legend>
          <Rating name={`${kind}-helpfulness`} labels={helpfulnessLabels} value={ratings[kind]?.helpfulness ?? 0}
            onChange={(value) => setRatings((current) => ({ ...current, [kind]: { ...current[kind], helpfulness: value } }))} />
        </fieldset>
      </section>)}
      <fieldset className="mt-5 border-t border-white/10 pt-4">
        <legend className="mb-2 text-sm">Nhìn chung, phản hồi của cả bộ hữu ích đến mức nào?</legend>
        <Rating name="helpfulness" value={helpfulness} onChange={setHelpfulness} labels={helpfulnessLabels} />
      </fieldset>
      <div className="mt-4 flex flex-wrap gap-2">
        <button className={studyButton} disabled={busy || (!helpfulness && !Object.keys(ratings).length)}>Gửi và tiếp tục</button>
        <button type="button" className={studySecondary} disabled={busy} onClick={() => submit(0, {})}>Bỏ qua đánh giá</button>
      </div>
    </form>
  )
}

function Rating({ name, value, onChange, labels = agreement }: {
  name: string; value: number; onChange: (value: number) => void; labels?: readonly string[]
}) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate-950/45 p-3">
      <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
        {labels.map((label, index) => {
          const score = index + 1
          return <label key={score} className="cursor-pointer" title={label}>
            <input type="radio" name={name} value={score} checked={value === score} aria-label={`${score} · ${label}`}
              onChange={() => onChange(score)} className="peer sr-only" />
            <span aria-hidden="true" className="grid min-h-12 place-items-center content-center gap-0.5 rounded-lg border border-slate-600 text-sm hover:border-amber-300/70 peer-checked:border-amber-300 peer-checked:bg-amber-200/20 peer-focus-visible:outline-2 peer-focus-visible:outline-amber-200">
              <span className="text-lg leading-none text-amber-200">{ratingIcons[index]}</span>{score}
            </span>
          </label>
        })}
      </div>
      <div className="mt-2 flex justify-between gap-3 text-xs text-slate-300">
        <span>1 · {labels[0]}</span><span className="text-right">5 · {labels[4]}</span>
      </div>
      {value > 0 && <p className="mt-1 text-center text-xs text-amber-200" aria-hidden="true">{labels[value - 1]}</p>}
    </div>
  )
}

function ThankYou({ code, submitted, adaptiveOrder, leave }: {
  code: string; submitted: boolean; adaptiveOrder?: number | null; leave: () => void
}) {
  const [answers, setAnswers] = useState<Record<string, number | null>>({})
  const [comment, setComment] = useState('')
  const [saved, setSaved] = useState(submitted)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try { await study.questionnaire(code, answers, comment.trim()); setSaved(true) }
    catch (problem) { setError(message(problem)) }
    finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <section className={`${studyPanel} border-amber-300/35 text-center`}>
        <span aria-hidden="true" className="text-4xl text-amber-200">✦</span>
        <h1 className="mt-2 text-3xl font-bold text-amber-100">Cảm ơn bạn đã góp một vì sao</h1>
        <p className="mx-auto mt-3 max-w-xl leading-relaxed text-slate-200">Chúc mừng bạn đã hoàn thành cả hai bộ ký hiệu. Những lượt luyện của bạn đã được lưu và sẽ giúp nhóm hiểu cách làm cho Signora dễ sử dụng hơn.</p>
        <button type="button" className={`${studySecondary} mt-4`} onClick={leave}>{saved ? 'Về trang trải nghiệm' : 'Bỏ qua khảo sát và về trang trải nghiệm'}</button>
      </section>
      {!saved && <form onSubmit={(event) => void submit(event)} className={studyPanel}>
        <h2 className="text-xl font-semibold">Khảo sát trải nghiệm tùy chọn</h2>
        <p className="mt-2 text-sm text-slate-300">1 là mức đánh giá thấp nhất, 5 là cao nhất. Bỏ qua câu nào bạn chưa có đủ trải nghiệm để trả lời.</p>
        {[
          { icon: '◇', title: 'Giao diện và thao tác', questions: usabilityQuestions },
          { icon: '✦', title: 'Phản hồi thích ứng', questions: adaptiveQuestions },
        ].map(({ icon, title, questions }) => <section key={title} className="mt-6 space-y-4 border-t border-white/10 pt-4">
          <h3 className="font-semibold text-amber-100"><span aria-hidden="true" className="mr-2 text-amber-200">{icon}</span>{title}</h3>
          {questions === adaptiveQuestions && <p className="text-sm text-slate-300">
            {adaptiveOrder ? `Hãy nghĩ về bộ ký hiệu thứ ${adaptiveOrder} bạn vừa luyện.` : 'Hãy nghĩ về lượt mà gợi ý có thể thay đổi theo cách bạn thực hiện ký hiệu.'}
          </p>}
          {questions.map(({ key, prompt, labels, canMarkNotApplicable }) => <fieldset key={key}>
            <legend className="mb-2 text-sm font-medium">{prompt}</legend>
            <Rating name={key} labels={labels} value={answers[key] ?? 0}
              onChange={(value) => setAnswers((current) => ({ ...current, [key]: value }))} />
            {canMarkNotApplicable && <label className="mt-2 flex w-fit cursor-pointer items-center gap-2 text-sm text-slate-300">
              <input type="radio" name={key} checked={answers[key] === null}
                onChange={() => setAnswers((current) => ({ ...current, [key]: null }))} />
              Tôi chưa gặp tình huống này
            </label>}
          </fieldset>)}
        </section>)}
        <label className="mt-6 block border-t border-white/10 pt-4">
          <span className="font-semibold text-amber-100">Bạn muốn góp ý gì thêm?</span>
          <span className="mt-1 block text-sm text-slate-300">Bạn có thể kể phần nào dễ, phần nào khó, hoặc phản hồi nào đã giúp bạn. Câu này không bắt buộc.</span>
          <textarea className={studyInput} rows={4} maxLength={2000} value={comment}
            onChange={(event) => setComment(event.target.value)} />
        </label>
        {error && <p role="alert" className="mt-3 text-rose-200">{error}</p>}
        <button className={`${studyButton} mt-5`} disabled={busy || (!Object.keys(answers).length && !comment.trim())}>Gửi khảo sát</button>
      </form>}
      {saved && <p role="status" className="text-center text-emerald-200">Cảm ơn bạn, nhóm đã nhận được khảo sát.</p>}
    </div>
  )
}

export function StudyEntry() {
  const [query] = useSearchParams()
  if (query.get('view') === 'explore') return <Navigate to="/trai-nghiem?view=explore" replace />
  return (
    <StudyShell back={null}>
      <section className={`${studyPanel} mx-auto max-w-3xl`}>
        <h1 className="text-3xl font-bold text-amber-100 sm:text-4xl">Chào mừng đến Signora</h1>
        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <Link to="/trai-nghiem" className="rounded-2xl border border-sky-300/35 bg-sky-950/40 p-5 hover:border-sky-200">
            <h2 className="text-xl font-semibold">Trải nghiệm bình thường</h2>
            <p className="mt-2 text-sm text-slate-300">Khám phá bài học và trò chơi.</p>
          </Link>
          <Link to="/thu-nghiem" className="rounded-2xl border border-amber-300/35 bg-amber-200/5 p-5 hover:border-amber-200">
            <h2 className="text-xl font-semibold text-amber-100">Tham gia bằng mã</h2>
            <p className="mt-2 text-sm text-slate-300">Nhập mã nhóm nghiên cứu đã gửi cho bạn.</p>
          </Link>
        </div>
      </section>
    </StudyShell>
  )
}
