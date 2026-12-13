import { useEffect, useState } from 'react'
import { Link, Outlet, useMatch, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion'
import { BadgeCheck, Droplet, Frown, Hand, HeartHandshake, LogOut, PencilLine, Plane, Smile, Star, Utensils, Waves, Zap, type LucideIcon } from 'lucide-react'
import { getWordCapabilities } from '../api/ai'
import { getLearningMode, isDynamicCalibrated, modeTitle, signsFor, type LearningMode } from '../lib/learning'
import type { LearningSign } from '../data/learningSigns'
import StarryNightBackdrop from '../components/StarryNightBackdrop'
import PracticePanel from './PracticePage'

const pageTransition = { duration: 0.22, ease: [0.22, 1, 0.36, 1] } as const

const dynamicLessonIcons: Record<string, LucideIcon> = {
  'dynamic-j': PencilLine,
  'dynamic-z': Zap,
  'dynamic-xin-chao': Hand,
  'dynamic-cam-on': HeartHandshake,
  'dynamic-vui-ve': Smile,
  'dynamic-buon': Frown,
  'dynamic-lam-on': Waves,
  'dynamic-nuoc': Droplet,
  'dynamic-may-bay': Plane,
  'dynamic-doi-bung': Utensils,
  'dynamic-xong-roi': BadgeCheck,
  'dynamic-hen-gap-lai': LogOut,
}

function PracticeTransition({ mode, sign }: { mode: LearningMode; sign: LearningSign }) {
  const isPresent = useIsPresent()
  const reducedMotion = useReducedMotion()
  return (
    <motion.div
      initial={reducedMotion ? false : 'enter'}
      animate="open"
      exit="leave"
      variants={{ enter: {}, open: {}, leave: {} }}
      className={isPresent ? 'w-full min-w-0' : 'pointer-events-none absolute inset-x-0 top-0 z-10'}
    >
      <PracticePanel mode={mode} sign={sign} />
    </motion.div>
  )
}

export function LearningLayout() {
  const reducedMotion = useReducedMotion()
  const lesson = useMatch('/hoc/:mode/:signId')
  const [searchParams] = useSearchParams()
  const mode = getLearningMode(lesson?.params.mode)
  const back = searchParams.get('from') === 'review'
    ? { to: '/on-tap', label: 'Về trang ôn tập' }
    : mode
      ? { to: `/hoc/${mode}`, label: 'Về danh sách bài học' }
      : { to: '/trai-nghiem?view=explore', label: 'Đổi chế độ học' }
  return (
    <div className="relative min-h-svh overflow-clip bg-[#060a17] text-slate-100">
      <StarryNightBackdrop />
      <div className="relative mx-auto w-full max-w-6xl px-4 py-5 sm:px-8 sm:py-8">
        <header className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
          <Link to={back.to} className="text-sm text-slate-300 hover:text-amber-200">← {back.label}</Link>
          <Link to="/trai-nghiem" className="text-lg font-bold tracking-[0.24em]">SIGNORA</Link>
        </header>
        <motion.main
          initial={reducedMotion ? false : { opacity: 0.62, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reducedMotion ? { duration: 0 } : pageTransition}
        >
          <Outlet />
        </motion.main>
      </div>
    </div>
  )
}

export default function LessonsPage() {
  const { mode: modeParam, signId } = useParams()
  const [searchParams] = useSearchParams()
  const source = searchParams.get('from') === 'review' ? '?from=review' : ''
  const mode = getLearningMode(modeParam)
  const reducedMotion = useReducedMotion()
  const [calibratedTemplates, setCalibratedTemplates] = useState<string[]>([])

  useEffect(() => {
    if (mode !== 'dynamic') return
    let active = true
    void getWordCapabilities().then(
      (caps) => { if (active) setCalibratedTemplates(caps.calibrated_templates ?? []) },
      () => {},
    )
    return () => { active = false }
  }, [mode])

  if (!mode) return <p>Không tìm thấy chế độ học.</p>

  const signs = signsFor(mode)
  const selected = signs.find(({ id }) => id === signId)

  return (
    <>
      {signId && !selected && <p role="status" className="mb-3 text-sm text-amber-200">Không tìm thấy bài luyện. Hãy chọn một bài bên dưới.</p>}
      <div className="relative flex flex-col gap-5 [overflow-anchor:none]">
        <AnimatePresence initial={false}>
          {selected && <PracticeTransition key={mode} mode={mode} sign={selected} />}
        </AnimatePresence>
        <motion.section
          layout={reducedMotion ? false : "position"}
          layoutDependency={Boolean(selected)}
          initial={false}
          animate={{ opacity: reducedMotion || !selected ? 1 : 0.95 }}
          transition={reducedMotion ? { duration: 0 } : {
            ...pageTransition,
            layout: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
          }}
          aria-label="Danh sách bài học"
          className="mx-auto w-full max-w-5xl"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-700/75 bg-slate-900/85 px-4 py-3 sm:px-5">
            <h1 className="text-lg font-semibold sm:text-xl">{selected ? 'Các bài học' : modeTitle[mode]}</h1>
            <span className="rounded-full border border-white/10 bg-slate-950/70 px-3 py-1 text-xs text-slate-300">
              {mode === 'static' ? '24 chữ cái A–Y (trừ J, Z)' : `${signs.length} từ cơ bản`}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
            {signs.map((sign) => {
              const active = selected?.id === sign.id
              const Icon = mode === 'dynamic' ? dynamicLessonIcons[sign.id] ?? Hand : null
              const iconColor = active ? 'text-amber-100' : 'text-amber-200'
              return (
                    <Link
                      key={sign.id}
                      to={`/hoc/${mode}/${sign.id}${source}`}
                      aria-current={active ? 'page' : undefined}
                      className={`relative isolate flex h-full min-h-16 flex-col items-center justify-center rounded-xl border bg-slate-900/80 p-2 text-center transition-colors hover:border-amber-300/55 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-amber-300 sm:p-3 ${active ? 'border-amber-300/65' : 'border-slate-700/80'}`}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 -z-10 rounded-[inherit] bg-[radial-gradient(ellipse_at_30%_0%,#fcd34d33,transparent_85%)] shadow-[inset_0_1px_0_#fde68a77,0_0_18px_#fbbf2426]"
                        />
                      )}
                      {Icon
                        ? <Icon aria-hidden="true" size={24} strokeWidth={1.75} className={iconColor} />
                        : <span aria-hidden="true" className={`text-xl font-bold ${iconColor}`}>{sign.code}</span>}
                      <span className="mt-0.5 text-xs font-medium text-slate-200">{sign.name}</span>
                      {mode === 'dynamic' && isDynamicCalibrated(sign.id, calibratedTemplates) && (
                        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-amber-300/15 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                          <Star aria-hidden="true" size={10} /> Phân tích lỗi
                        </span>
                      )}
                    </Link>
              )
            })}
          </div>
        </motion.section>
      </div>
    </>
  )
}
