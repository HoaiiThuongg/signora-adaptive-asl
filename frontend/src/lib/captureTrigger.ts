import type { TrackerState } from './vision'

export const CLIP_DURATION_MS = 2200
export const COUNTDOWN_STEP_MS = 650

function isV(landmarks: TrackerState['landmarks']) {
  if (!landmarks || landmarks.length !== 21) return false
  const distance = (a: number, b: number) => {
    const p = landmarks[a]
    const q = landmarks[b]
    return Math.hypot(p.x - q.x, p.y - q.y, (p.z - q.z) * 0.5)
  }
  const extension = (base: number) => distance(base, base + 3) / (
    distance(base, base + 1) + distance(base + 1, base + 2) + distance(base + 2, base + 3)
  )
  return extension(5) > 0.86 && extension(9) > 0.86 &&
    extension(13) < 0.75 && extension(17) < 0.75 &&
    distance(8, 12) > distance(0, 9) * 0.26
}

export class VCaptureTrigger {
  private heldSince: number | null = null
  private armed = false

  update(landmarks: TrackerState['landmarks'], now: number) {
    if (isV(landmarks)) {
      this.heldSince ??= now
      if (!this.armed && now - this.heldSince >= 450) {
        this.armed = true
        return 'armed'
      }
      return null
    }
    const start = this.armed
    this.reset()
    return start ? 'start' : null
  }

  reset() {
    this.heldSince = null
    this.armed = false
  }
}

export function isCaptureSpace(event: KeyboardEvent) {
  if (event.code !== 'Space' || event.repeat || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return false
  return !(event.target instanceof Element && event.target.closest('input, textarea, select, button, a, video, [contenteditable="true"]'))
}
