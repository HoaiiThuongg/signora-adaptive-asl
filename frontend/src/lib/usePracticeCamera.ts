import { useLayoutEffect, useRef, useState } from 'react'

type CameraStatus = 'starting' | 'ready' | 'failed'

function cameraMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') return 'Hãy cho phép camera ở cạnh thanh địa chỉ, rồi bấm Mở lại camera.'
    if (error.name === 'NotFoundError') return 'Máy chưa có camera khả dụng.'
    if (error.name === 'NotReadableError') return 'Camera đang bận. Hãy đóng ứng dụng đang sử dụng camera rồi thử lại.'
  }
  return 'Camera chưa mở được. Hãy thử lại.'
}

export function usePracticeCamera(enabled = true) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState<{ status: CameraStatus; message?: string }>({ status: 'starting' })
  const [request, setRequest] = useState(0)

  useLayoutEffect(() => {
    if (!enabled) return
    const video = videoRef.current
    if (!video) return
    let cancelled = false
    let stream: MediaStream | undefined

    async function open() {
      if (!video) return
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCamera({ status: 'failed', message: 'Hãy mở Signora qua localhost hoặc HTTPS để dùng camera.' })
          return
        }
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 30 } },
        })
        if (cancelled) {
          opened.getTracks().forEach((track) => track.stop())
          return
        }
        stream = opened
        for (const track of opened.getVideoTracks()) {
          track.addEventListener('ended', () => {
            if (!cancelled) setCamera({ status: 'failed', message: 'Camera đã ngắt kết nối.' })
          }, { once: true })
        }
        video.srcObject = opened
        await video.play()
        if (!cancelled && opened.active) setCamera({ status: 'ready' })
      } catch (error) {
        stream?.getTracks().forEach((track) => track.stop())
        if (!cancelled) setCamera({ status: 'failed', message: cameraMessage(error) })
      }
    }

    const frame = requestAnimationFrame(() => void open())
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach((track) => track.stop())
      if (stream && video.srcObject === stream) video.srcObject = null
    }
  }, [enabled, request])

  function retry() {
    setCamera({ status: 'starting' })
    setRequest((value) => value + 1)
  }

  return { camera, videoRef, retry }
}
