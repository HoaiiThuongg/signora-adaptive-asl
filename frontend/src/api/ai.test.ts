import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  getWordFeedback,
  getWordReference,
  isStaticReferenceVisual,
  isWordReferenceVisual,
  type AiWordFrame,
} from './ai'

function makeWordFrames(count: number): AiWordFrame[] {
  const hand = Array.from({ length: 21 }, () => [0.5, 0.5, 0] as [number, number, number])
  const pose = Array.from({ length: 33 }, () => [0.5, 0.5, 0] as [number, number, number])
  return Array.from({ length: count }, () => ({
    left_hand: null,
    right_hand: hand,
    pose,
    face: null,
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('word feedback AI client', () => {
  it('clamps fps and duration <= 5s and sends valid image dimensions', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'has_errors',
          is_correct: false,
          recognition: { status: 'recognized', predicted_label: 'BYE', model_confidence: 0.72, stability: null },
          feedbacks: [],
          feedback_level: 1,
          errors: [],
          history: {},
          diagnosis_source: 'dynamic_templates',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    // 100 frames at 10 fps = 9.9s (> 5s) -> should clamp fps upward so span <= 4.9s
    await getWordFeedback(
      { targetLabel: 'HELLO', fps: 10, width: 0, height: 0, frames: makeWordFrames(100) },
      'adaptive',
      {},
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toContain('/api/v1/ai/words/feedback')
    const sent = JSON.parse(String(init.body)) as {
      fps: number
      image_width: number
      image_height: number
      frames: unknown[]
      coordinate_space: string
      mirrored: boolean
    }
    expect(sent.image_width).toBe(640)
    expect(sent.image_height).toBe(480)
    expect((sent.frames.length - 1) / sent.fps).toBeLessThanOrEqual(5.0)
    expect(sent.coordinate_space).toBe('mediapipe_holistic_image_normalized_v1')
    expect(sent.mirrored).toBe(false)
  })

  it('distinguishes static and word reference visuals via type guards', () => {
    const staticVisual = {
      type: 'reference_skeleton' as const,
      unit: 'palm_length' as const,
      landmarks: [[0, 0]],
    }
    const wordVisual = {
      type: 'reference_word_sequence' as const,
      unit: 'shoulder_width' as const,
      frames: [
        {
          dominant_hand: Array.from({ length: 21 }, () => [0, 0] as [number, number]),
          other_hand: null,
          shoulders: { left: [0.5, 0] as [number, number], right: [-0.5, 0] as [number, number], nose: [0, -0.4] as [number, number] },
        },
      ],
    }

    expect(isStaticReferenceVisual(staticVisual)).toBe(true)
    expect(isWordReferenceVisual(staticVisual)).toBe(false)
    expect(isWordReferenceVisual(wordVisual)).toBe(true)
    expect(isStaticReferenceVisual(wordVisual)).toBe(false)
  })

  it('fetches word reference sequence and returns null on 404', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            target_label: 'HELLO',
            visual: {
              type: 'reference_word_sequence',
              unit: 'shoulder_width',
              frames: [
                {
                  dominant_hand: Array.from({ length: 21 }, () => [0, 0]),
                  other_hand: null,
                  shoulders: { left: [0.5, 0], right: [-0.5, 0], nose: [0, -0.4] },
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(new Response('Not found', { status: 404 }))
    vi.stubGlobal('fetch', fetchMock)

    const hit = await getWordReference('hello')
    expect(hit?.type).toBe('reference_word_sequence')
    expect(hit?.frames.length).toBe(1)

    const miss = await getWordReference('unknown_sign_xyz')
    expect(miss).toBeNull()
  })
})
