import type { HandPoint } from './compare'

export function captureHand(video: HTMLVideoElement | null, points: HandPoint[] | null) {
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    return { youCanvas: null, userLandmarks: points }
  }

  const { videoWidth: width, videoHeight: height } = video
  const size = Math.min(width, height)
  const handCenter = points?.[9]
  const left = Math.min(width - size, Math.max(0, (handCenter?.x ?? 0.5) * width - size / 2))
  const top = Math.min(height - size, Math.max(0, (handCenter?.y ?? 0.5) * height - size / 2))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.min(size, 512)
  const context = canvas.getContext('2d')
  if (!context) return { youCanvas: null, userLandmarks: points }
  context.translate(canvas.width, 0)
  context.scale(-1, 1)
  context.drawImage(video, left, top, size, size, 0, 0, canvas.width, canvas.height)

  return {
    youCanvas: canvas,
    userLandmarks: points?.map((point) => ({
      ...point,
      x: (point.x * width - left) / size,
      y: (point.y * height - top) / size,
    })) ?? null,
  }
}

