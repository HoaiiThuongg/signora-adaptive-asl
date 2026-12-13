import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { getCelebrationAudio } from '../lib/celebrationAudio'

const palette = ['#fef08a', '#facc15', '#f59e0b', '#7dd3fc', '#2dd4bf', '#fffbeb']
const modes = ['corners', 'burst', 'starfall'] as const
const shapes = ['spark', 'star', 'moon', 'dust', 'brush'] as const
const tau = 2 * Math.PI
const between = (min: number, max: number) => min + Math.random() * (max - min)
const pick = <T,>(values: readonly T[]): T => values[Math.floor(Math.random() * values.length)]

function playCelestialCelebration(ctx: AudioContext, fullHarp = true) {
  try {
    const now = ctx.currentTime;

    // 1. Tiếng bật mở êm ái (Soft Velvet Pop)
    const popOsc = ctx.createOscillator();
    const popGain = ctx.createGain();
    popOsc.type = 'sine';
    popOsc.frequency.setValueAtTime(160, now);
    popOsc.frequency.exponentialRampToValueAtTime(52, now + 0.14);

    popGain.gain.setValueAtTime(0.22, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    popOsc.connect(popGain);
    popGain.connect(ctx.destination);
    popOsc.start(now);
    popOsc.stop(now + 0.16);

    // 2. Tiếng gió lấp lánh rất nhẹ (Shimmering Stardust)
    const bufferLen = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferLen; i++) {
      const env = Math.sin((i / bufferLen) * Math.PI);
      data[i] = (Math.random() * 2 - 1) * env * 0.35;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.Q.setValueAtTime(2.5, now);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.09, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.26);

    // 3. Hợp âm đàn hạc mộng mơ (C Lydian: C5 - E5 - G5 - B5 - D6 - F#6)
    const notes = fullHarp
      ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1479.98]
      : [987.77, 1174.66, 1479.98];

    notes.forEach((freq, idx) => {
      const t = now + 0.03 + idx * 0.065;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(freq * 2, t);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.015, t);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(fullHarp ? 0.065 : 0.045, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);

      osc.connect(gain);
      overtone.connect(overtoneGain);
      overtoneGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t);
      overtone.start(t);
      osc.stop(t + 0.88);
      overtone.stop(t + 0.88);
    });
  } catch {
    // Bỏ qua nếu trình duyệt chưa cho phép phát âm thanh trước tương tác
  }
}

type Particle = {
  x: number; y: number; vx: number; vy: number; size: number
  angle: number; spin: number; phase: number; life: number; age: number
  color: string; shape: (typeof shapes)[number]
}

function paint(ctx: CanvasRenderingContext2D, p: Particle) {
  const glow = 0.8 + 0.2 * Math.sin(p.phase + p.age * 0.13)
  ctx.save()
  ctx.translate(p.x, p.y)
  ctx.rotate(p.angle)
  ctx.globalAlpha = Math.min(1, (1 - p.age / p.life) * 2) * glow
  ctx.strokeStyle = ctx.fillStyle = ctx.shadowColor = p.color
  ctx.shadowBlur = 12
  ctx.beginPath()
  const r = p.size
  if (p.shape === 'moon') {
    ctx.arc(0, 0, r, 0.4, tau - 0.4)
    ctx.quadraticCurveTo(-r * 0.5, 0, r * Math.cos(0.4), r * Math.sin(0.4))
  } else if (p.shape === 'brush') {
    ctx.moveTo(-r * 1.6, 0)
    ctx.quadraticCurveTo(0, -r, r * 1.6, 0)
    ctx.lineWidth = r * 0.35
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.restore()
    return
  } else if (p.shape === 'dust') {
    ctx.arc(0, 0, r * 0.35, 0, tau)
  } else {
    const tips = p.shape === 'spark' ? 4 : 5
    for (let i = 0; i < tips * 2; i++) {
      const a = i * Math.PI / tips - Math.PI / 2
      const radius = i % 2 ? r * 0.28 : r
      if (i === 0) ctx.moveTo(Math.cos(a) * radius, Math.sin(a) * radius)
      else ctx.lineTo(Math.cos(a) * radius, Math.sin(a) * radius)
    }
  }
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

export default function StarryCelebration({ trigger }: { trigger: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!trigger) return
    const mode = pick(modes)
    const audio = getCelebrationAudio()
    if (audio) playCelestialCelebration(audio)

    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!canvas || !ctx || motion.matches) return
    let width = 0
    let height = 0
    let animation = 0
    const particles: Particle[] = []
    const resize = () => {
      width = canvas.clientWidth
      height = canvas.clientHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    const spawn = (x: number, y: number, direction: number, spread: number, count: number, speed: number) => {
      for (let i = 0; i < count; i++) {
        const a = direction + between(-spread / 2, spread / 2)
        const velocity = speed * between(0.42, 1.15)
        particles.push({
          x, y, vx: Math.cos(a) * velocity, vy: Math.sin(a) * velocity,
          size: between(3, 10), angle: between(0, tau), spin: between(-0.05, 0.05),
          phase: between(0, tau), life: between(68, 126), age: 0,
          color: pick(palette), shape: pick(shapes),
        })
      }
    }

    resize()
    window.addEventListener('resize', resize)
    if (mode === 'corners') {
      const reach = Math.min(28, Math.max(16, width * 0.025))
      spawn(0, height * 0.86, -0.91, 0.8, 32, reach)
      spawn(width, height * 0.86, -2.23, 0.8, 32, reach)
    } else if (mode === 'burst') {
      spawn(width * 0.5, height * 0.46, 0, tau, 62, Math.min(19, width * 0.04))
    }

    const start = performance.now()
    let previous = start
    let nextFall = 0
    const tick = (now: number) => {
      const elapsed = now - start
      const dt = Math.min(3, (now - previous) / (1000 / 60))
      previous = now
      ctx.clearRect(0, 0, width, height)
      if (motion.matches) return
      if (mode === 'starfall' && elapsed < 3400 && elapsed >= nextFall) {
        spawn(width * between(0.08, 0.92), -12, Math.PI / 2, 0.8, 7, 5.5)
        nextFall += 240
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i]
        p.age += dt
        if (p.age >= p.life || p.y > height + 30) {
          particles.splice(i, 1)
          continue
        }
        const drag = (mode === 'starfall' ? 0.986 : 0.962) ** dt
        p.vx *= drag
        p.vy = p.vy * drag + 0.15 * dt
        p.x += (p.vx + Math.sin(p.phase + p.age * 0.045) * 1.15) * dt
        p.y += p.vy * dt
        p.angle += p.spin * dt
        paint(ctx, p)
      }
      if (particles.length || (mode === 'starfall' && elapsed < 3400)) animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(animation)
      window.removeEventListener('resize', resize)
      ctx.clearRect(0, 0, width, height)
    }
  }, [trigger])

  return trigger > 0 ? createPortal(
    <canvas ref={canvasRef} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[100] h-full w-full" />,
    document.body,
  ) : null
}
