import { api } from '../api/client'
import type { LessonItem } from '../api/types'
import { DYNAMIC_LESSONS, STATIC_LESSONS } from '../data/learningSigns'

export type LearningMode = 'static' | 'dynamic'

export const modeTitle: Record<LearningMode, string> = {
  static: 'Ký hiệu tĩnh',
  dynamic: 'Ký hiệu động',
}

export function getLearningMode(value: string | undefined): LearningMode | null {
  return value === 'static' || value === 'dynamic' ? value : null
}

export function signsFor(mode: LearningMode) {
  return mode === 'static' ? STATIC_LESSONS : DYNAMIC_LESSONS
}

const dynamicLabels: Record<string, string[]> = {
  'dynamic-j': ['J'],
  'dynamic-z': ['Z'],
  'dynamic-xin-chao': ['HELLO'],
  'dynamic-cam-on': ['THANK YOU', 'THANKS'],
  'dynamic-vui-ve': ['HAPPY'],
  'dynamic-buon': ['SAD'],
  'dynamic-lam-on': ['PLEASE'],
  'dynamic-nuoc': ['WATER'],
  'dynamic-may-bay': ['AIRPLANE'],
  'dynamic-doi-bung': ['HUNGRY'],
  'dynamic-xong-roi': ['FINISH'],
  'dynamic-hen-gap-lai': ['BYE', 'GOODBYE', 'SEE YOU LATER'],
}

export const studyDynamicLessonOptions = DYNAMIC_LESSONS.flatMap(({ id, name }) => {
  const label = dynamicLabels[id]?.[0]
  return label ? [{ label, name }] : []
})

export function isMotionLetter(label: string) {
  return /^[JZ]$/i.test(label.trim())
}

export function dynamicLabelKey(label: string) {
  return normalizeLabel(label).replace(/[^A-Z0-9]+/g, '')
}

const studyDynamicLabelKeys = new Set(Object.values(dynamicLabels).flat().map(dynamicLabelKey))

export function isStudyDynamicLabel(label: string) {
  return studyDynamicLabelKeys.has(dynamicLabelKey(label))
}

export function isDynamicCalibrated(id: string, calibratedTemplates: string[]) {
  const labels = dynamicLabels[id] ?? []
  const calibratedKeys = new Set(calibratedTemplates.map(dynamicLabelKey))
  return labels.some((label) => calibratedKeys.has(dynamicLabelKey(label)))
}

export function normalizeLabel(label: string) {
  return label.trim().toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
}

let catalog: Promise<LessonItem[]> | undefined

export function loadSigns() {
  catalog ??= api.getVersions()
    .then((versions) => Promise.all(versions.map((version) => api.getLessons(version.version_id))))
    .then((results) => results.flat(2).flatMap((lesson) => lesson.items).filter((item) => item.is_active))
    .catch((error: unknown) => {
      catalog = undefined
      throw error
    })
  return catalog
}

export function matchSign(items: LessonItem[], mode: LearningMode, id: string, code: string) {
  const labels = mode === 'static' ? [code] : dynamicLabels[id] ?? []
  const itemsForMode = items.filter((item) => item.item_type === mode)
  for (const label of labels) {
    const match = itemsForMode.find((item) => normalizeLabel(item.sign_label) === label)
    if (match) return match
  }
  return undefined
}
