import { describe, expect, it } from 'vitest'
import { VCaptureTrigger } from './captureTrigger'
import type { TrackerState } from './vision'

const joints = [
  [0.5, 0.8], [0.42, 0.74], [0.4, 0.68], [0.42, 0.64], [0.45, 0.64],
  [0.46, 0.62], [0.43, 0.55], [0.40, 0.48], [0.37, 0.41],
  [0.51, 0.6], [0.54, 0.51], [0.57, 0.42], [0.6, 0.33],
  [0.57, 0.63], [0.58, 0.57], [0.6, 0.6], [0.6, 0.65],
  [0.62, 0.66], [0.63, 0.62], [0.65, 0.65], [0.65, 0.69],
]
const v = joints.map(([x, y]) => ({ x, y, z: 0, visibility: 1 })) as NonNullable<TrackerState['landmarks']>

describe('V capture trigger', () => {
  it('arms only after a steady V and starts a single clip on release', () => {
    const trigger = new VCaptureTrigger()
    expect(trigger.update(v, 0)).toBeNull()
    expect(trigger.update(v, 420)).toBeNull()
    expect(trigger.update(v, 480)).toBe('armed')
    expect(trigger.update(v, 860)).toBeNull()
    expect(trigger.update(null, 940)).toBe('start')
    expect(trigger.update(null, 980)).toBeNull()
  })

  it('ignores a brief V and a pose with the ring finger extended', () => {
    const trigger = new VCaptureTrigger()
    const threeFingers = v.map((point, index) =>
      index >= 14 && index <= 16 ? { ...point, x: v[13].x, y: v[13].y - (index - 13) * 0.06 } : point)
    expect(trigger.update(v, 0)).toBeNull()
    expect(trigger.update(null, 250)).toBeNull()
    expect(trigger.update(threeFingers, 300)).toBeNull()
    expect(trigger.update(threeFingers, 950)).toBeNull()
    expect(trigger.update(null, 1000)).toBeNull()
  })
})
