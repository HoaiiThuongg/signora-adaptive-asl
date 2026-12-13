import { API_URL } from './config'
import { http } from './http'
import type { FeedbackHistory } from './ai'
import type { FeedbackMode } from './types'

export type StudySkipException = 'observation_rejected' | 'save_conflict' | 'save_failed'
export type StudyItemType = 'static' | 'dynamic'
export type StudyTypeRatings = Partial<Record<StudyItemType, { helpfulness?: number; ease?: number }>>
type RatingSummary = { mean: number | null; count: number }

export interface StudyState {
  participant: string
  phase: 'ready' | 'practice' | 'survey' | 'done'
  profile_complete: boolean
  questionnaire_submitted?: boolean
  adaptive_run_order?: number | null
  run_id?: number
  run_order?: number
  condition?: FeedbackMode
  revision?: number
  item_id?: number | null
  lesson_id?: number | null
  item_number?: number
  item_count?: number
  valid_count?: number
  ungraded_count?: number
  survey_item_types?: StudyItemType[]
  history?: FeedbackHistory
}

export const study = {
  resume: (code: string) => http.post<StudyState>('/study/resume', { code }),
  enroll: (code: string, profile: object) => http.post<StudyState>('/study/enroll', { code, ...profile }),
  start: (code: string, run_id: number) => http.post<StudyState>('/study/start', { code, run_id }),
  attempt: (code: string, run_id: number, observation: object) =>
    http.post<{ item_finished: boolean }>('/study/attempt', { code, run_id, observation }),
  skip: (code: string, run_id: number, item_id: number, revision: number, client_id: string, exception?: StudySkipException) =>
    http.post<{ item_finished: boolean }>('/study/skip', { code, run_id, item_id, revision, client_id, exception }),
  survey: (code: string, run_id: number, helpfulness: number, ratings_by_type: StudyTypeRatings) =>
    http.post<StudyState>('/study/survey', { code, run_id, helpfulness, ratings_by_type }),
  questionnaire: (code: string, answers: Record<string, number | null>, comment: string) =>
    http.post<{ ok: boolean }>('/study/questionnaire', { code, version: 2, answers, comment }),
}

export interface StudyCatalogItem {
  id: number; label: string; difficulty: number | null
  item_type?: 'static' | 'dynamic'; video?: string | null
  canonical_label?: string
  study_enabled?: boolean
}
export type QuestionnaireStats = {
  responses: number
  items: Record<string, { count: number; mean: number | null; distribution: number[]; not_applicable: number }>
}
interface StudyRunSummary {
  run_order: number
  condition: FeedbackMode
  sign_set: string
  item_ids: number[]
  items_finished: number
  practice_done: boolean
  status: 'done' | 'survey' | 'active' | 'pending'
  helpfulness: number | null
  initial_errors: number
  corrected: number
  correction_attempts: number[]
  duration_seconds: number | null
}
export interface StudyOverview {
  participants: {
    code: string
    statistics_enabled?: boolean
    profile: { name: string; age: number; experience: string; camera_experience: string } | null
    questionnaire: Record<string, number | null> | null
    runs: StudyRunSummary[]
  }[]
  paired_count: number
  statistics_excluded_count?: number
  practice_incidents?: { skipped: number; counts: Record<string, number> }
  feedback_ratings?: Record<FeedbackMode, Record<StudyItemType, { ease: RatingSummary; helpfulness: RatingSummary }>>
  practice_comments?: { participant: string; comment: string }[]
  suggested_id: string
  suggested_assignment: number
  analysis: Record<FeedbackMode, {
    initial_errors: number; corrected: number; median_correction_attempts: number | null
    median_duration_seconds: number | null; helpfulness: number | null; survey_count: number
    signs_correct: number; signs_assigned: number; ungraded_rate: number | null
  }>
  questionnaire_by_version: Record<'1' | '2', QuestionnaireStats>
  analysis_by_type: Record<'static' | 'dynamic', { paired_count: number; analysis: StudyOverview['analysis'] }>
  mixed_analysis: { paired_count: number; analysis: StudyOverview['analysis'] }
}

const adminHeader = { 'X-Study-Admin': '1' }
export const adminStudy = {
  session: () => http.get<{ username: string }>('/study-admin/session'),
  login: (username: string, password: string) => http.post<{ username: string }>('/study-admin/login', { username, password }, adminHeader),
  logout: () => http.post('/study-admin/logout', undefined, adminHeader),
  catalog: () => http.get<StudyCatalogItem[]>('/study-admin/catalog'),
  setAvailability: (id: number, enabled: boolean) =>
    http.post<{ canonical_label: string; study_enabled: boolean }>(`/study-admin/catalog/${id}/availability`, { enabled }, adminHeader),
  setParticipantStatistics: (code: string, enabled: boolean) =>
    http.post<{ code: string; statistics_enabled: boolean }>(`/study-admin/participants/${encodeURIComponent(code)}/statistics`, { enabled }, adminHeader),
  createLesson: (data: { title: string; label: string; item_type: 'static' | 'dynamic'; difficulty: number; video: string | null; instructions: string }) =>
    http.post<{ id: number }>('/study-admin/lessons', data, adminHeader),
  overview: () => http.get<StudyOverview>('/study-admin/overview'),
  provision: (participant: string, assignment: number, set_a: number[], set_b: number[]) =>
    http.post<{ code: string; access_code: string }>('/study-admin/participants', { participant, assignment, set_a, set_b }, adminHeader),
  rotate: (code: string) =>
    http.post<{ code: string; access_code: string }>(`/study-admin/participants/${encodeURIComponent(code)}/rotate`, undefined, adminHeader),
  exportUrl: (kind: 'summary' | 'detail' | 'paired' | 'questionnaire') => `${API_URL}/study-admin/export/${kind}`,
}

export const USABILITY_QUESTIONS = [
  ['learnability', 'Tôi làm quen với cách luyện tập nhanh.'],
  ['efficiency', 'Tôi thực hiện được các bước luyện tập thuận tiện.'],
  ['effectiveness', 'Tôi biết mình còn phải làm những ký hiệu nào.'],
  ['recovery', 'Khi gặp lỗi thao tác, tôi biết cách tiếp tục.'],
  ['satisfaction', 'Tôi hài lòng với trải nghiệm luyện tập.'],
  ['clarity', 'Hướng dẫn và phản hồi dễ hiểu.'],
  ['appearance', 'Giao diện có hình thức trực quan đẹp mắt.'],
  ['engagement', 'Giao diện khiến tôi muốn tiếp tục luyện tập.'],
] as const

export const ADAPTIVE_QUESTIONS = [
  ['adaptive_actionable', 'Phản hồi giúp tôi biết cần chỉnh phần nào của động tác.'],
  ['adaptive_timing', 'Gợi ý chi tiết xuất hiện đúng lúc tôi cần thêm hỗ trợ.'],
  ['adaptive_detail', 'Mức chi tiết của phản hồi phù hợp với mức độ khó tôi gặp phải.'],
  ['adaptive_preference', 'Tôi muốn dùng phản hồi thích ứng khi luyện các ký hiệu mới.'],
] as const

