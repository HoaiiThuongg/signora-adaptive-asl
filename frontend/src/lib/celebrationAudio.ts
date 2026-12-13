let context: AudioContext | null = null

function unlockAudio(event: Event) {
  if (!event.isTrusted || !window.AudioContext) return

  try {
    if (!context || context.state === 'closed') context = new AudioContext()
    if (context.state !== 'running') void context.resume().catch(() => {})
  } catch {
    // Keep the visual celebration available if audio is unavailable.
  }
}

export function registerCelebrationAudio() {
  // Capture the navigation gesture before React mounts the lesson.
  window.addEventListener('click', unlockAudio, true)
  window.addEventListener('keydown', unlockAudio, true)
}

export function getCelebrationAudio() {
  return context?.state === 'running' ? context : null
}
