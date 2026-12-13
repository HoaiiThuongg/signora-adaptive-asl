import { expect, it } from 'vitest'
import type { HistoryEntry, LessonItem } from '../api/types'
import { summarizeReview } from './reviewHistory'

function item(item_id: number, sign_label: string, confusable_with: string[] = []): LessonItem {
  return {
    item_id, sign_label, lesson_id: 1, item_type: 'static', is_active: true, difficulty: 1, steps: [],
    media: { demo_video: null, ref_image: null, anim_slow: null },
    reference: { params: { handshape: '', orientation: '', location: '', movement: '' }, confusable_with, hold_ms: 1000, trajectory_ref: null },
  }
}

function attempt(id: number, lesson_item_id: number, fields: Partial<HistoryEntry>): HistoryEntry {
  return {
    attempt_id: id, user_id: 1, lesson_id: 1, lesson_item_id, lesson_title: '', sign_label: '',
    created_at: '', status: 'recognized', is_correct: true, score: null, predicted_sign: null,
    errors: [], feedback_mode: 'adaptive', feedback_level_shown: null, duration_ms: null, ...fields,
  }
}

it('recommends a recurring error and merges historical confusions with available related signs', () => {
  const results = summarizeReview([
    attempt(4, 1, { is_correct: false, predicted_sign: 'F', errors: ['orientation', 'orientation'], error_details: [{ type: 'orientation', message: 'L2: Xoay lòng bàn tay.' }] }),
    attempt(3, 1, { is_correct: false, predicted_sign: 'I', errors: ['orientation'] }),
    attempt(2, 1, { status: 'no_hand', is_correct: null }),
    attempt(1, 2, {}),
  ], [item(1, 'I', ['F', 'Y', 'Z']), item(2, 'F'), item(3, 'Y')])
  expect(results.errors).toEqual([['orientation', 2]])
  expect(results.ungraded).toBe(1)
  expect(results.suggestions[0]).toMatchObject({
    href: '/hoc/static/static-i', wrong: 2, total: 2, detail: 'Xoay lòng bàn tay.',
    related: [{ name: 'Chữ F' }, { name: 'Chữ Y' }],
  })
})

it('leaves the recommendation list empty when no recognized sign was wrong', () => {
  expect(summarizeReview([attempt(1, 1, { status: 'uncertain', is_correct: null })], [item(1, 'I')]).suggestions).toEqual([])
})
