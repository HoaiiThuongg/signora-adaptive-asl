import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import StarryNightBackdrop from './StarryNightBackdrop'

export const studyPanel = 'rounded-3xl border border-slate-600/65 bg-slate-900/90 p-5 shadow-xl sm:p-7'
export const studyButton = 'study-primary inline-flex min-h-10 items-center justify-center rounded-full bg-amber-200 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-amber-300 disabled:opacity-50'
export const studySecondary = 'study-secondary inline-flex min-h-10 items-center justify-center rounded-full border border-slate-600 px-4 py-2 text-sm text-slate-200 hover:border-amber-300/60 hover:text-amber-200 disabled:opacity-50'
export const studyInput = 'study-input mt-1 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-slate-100 focus-visible:outline-2 focus-visible:outline-amber-300'

export default function StudyShell({
  children,
  back = { to: '/', label: 'Trang vào' },
}: {
  children: ReactNode
  back?: { to: string; label: string } | null
}) {
  return (
    <div className="study-shell relative min-h-svh bg-[#060a17] text-slate-100">
      <StarryNightBackdrop />
      <div className="relative mx-auto max-w-6xl px-4 py-5 sm:px-8 sm:py-8">
        <header className="mb-6 flex justify-between gap-3 border-b border-white/10 pb-4">
          {back && <Link to={back.to} className="text-sm text-slate-300 hover:text-amber-200">← {back.label}</Link>}
          <Link to="/trai-nghiem" className="ml-auto font-bold tracking-[0.22em] text-amber-100">SIGNORA</Link>
        </header>
        <main>{children}</main>
      </div>
    </div>
  )
}
