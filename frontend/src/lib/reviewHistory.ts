import type { ErrorType, HistoryEntry, LessonItem } from '../api/types'
import { matchSign, normalizeLabel, signsFor } from './learning'

export const errorLabels: Record<ErrorType, string> = {
  handshape: 'Hình bàn tay',
  orientation: 'Hướng lòng bàn tay',
  location: 'Vị trí bàn tay',
  movement: 'Chuyển động',
}

interface ReviewLink {
  name: string
  href: string
}

export function summarizeReview(history: HistoryEntry[], items: LessonItem[]) {
  const recognized = history.filter((attempt) => attempt.status === 'recognized' && attempt.is_correct !== null)
  const wrong = recognized.filter((attempt) => attempt.is_correct === false)
  const frequencies = new Map<ErrorType, number>()
  for (const attempt of wrong) {
    for (const error of new Set(attempt.errors)) frequencies.set(error, (frequencies.get(error) ?? 0) + 1)
  }

  const links = new Map<string, ReviewLink>()
  const groupsById = new Map<number, { item: LessonItem; link: ReviewLink }>()
  for (const mode of ['static', 'dynamic'] as const) {
    const byLabel = new Map<string, ReviewLink>()
    for (const sign of signsFor(mode)) {
      const item = matchSign(items, mode, sign.id, sign.code)
      if (!item) continue
      const link = { name: sign.name, href: `/hoc/${mode}/${sign.id}` }
      byLabel.set(normalizeLabel(item.sign_label), link)
      links.set(`${mode}:${normalizeLabel(item.sign_label)}`, link)
    }
    for (const item of items) {
      const link = item.item_type === mode && byLabel.get(normalizeLabel(item.sign_label))
      if (link) groupsById.set(item.item_id, { item, link })
    }
  }

  const recentBySign = new Map<string, HistoryEntry[]>()
  for (const attempt of recognized) {
    const match = groupsById.get(attempt.lesson_item_id)
    if (!match) continue
    const recent = recentBySign.get(match.link.href) ?? []
    if (recent.length < 8) recent.push(attempt)
    recentBySign.set(match.link.href, recent)
  }

  const suggestions = [...recentBySign.values()].flatMap((attempts) => {
    const target = groupsById.get(attempts[0].lesson_item_id)!
    const mistakes = attempts.filter((attempt) => attempt.is_correct === false)
    if (!mistakes.length) return []
    const errors = new Map<ErrorType, number>()
    const confusion = new Map<string, number>()
    for (const attempt of mistakes) {
      for (const error of new Set(attempt.errors)) errors.set(error, (errors.get(error) ?? 0) + 1)
      const predicted = normalizeLabel(attempt.predicted_sign ?? '')
      if (predicted && predicted !== normalizeLabel(target.item.sign_label)) {
        confusion.set(predicted, (confusion.get(predicted) ?? 0) + 1)
      }
    }
    const mostCommon = [...errors].sort((a, b) => b[1] - a[1])[0]
    const detail = mistakes.flatMap((attempt) => attempt.error_details ?? []).find(({ type }) => type === mostCommon?.[0])
    const confusable = [...confusion].sort((a, b) => b[1] - a[1]).map(([label]) => label)
    const related = new Map<string, ReviewLink>()
    for (const label of [...confusable, ...target.item.reference.confusable_with]) {
      const match = links.get(`${target.item.item_type}:${normalizeLabel(label)}`)
      if (match && match.href !== target.link.href) related.set(match.href, match)
    }
    return [{
      ...target.link,
      wrong: mistakes.length,
      total: attempts.length,
      lastWrong: attempts[0].is_correct === false,
      error: mostCommon && errorLabels[mostCommon[0]],
      detail: detail?.message.replace(/^L[1-3]:\s*/i, ''),
      related: [...related.values()].slice(0, 3),
    }]
  }).sort((a, b) => Number(b.lastWrong) - Number(a.lastWrong) || b.wrong - a.wrong).slice(0, 3)

  return {
    correct: recognized.length - wrong.length,
    wrong: wrong.length,
    ungraded: history.length - recognized.length,
    errors: [...frequencies].sort((a, b) => b[1] - a[1]),
    suggestions,
    historyLinks: new Map([...groupsById].map(([id, { link }]) => [id, link])),
  }
}
