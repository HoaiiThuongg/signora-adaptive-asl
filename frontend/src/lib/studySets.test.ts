import { describe, expect, it } from 'vitest'
import { makeStudySets } from './studySets'

describe('study set generation', () => {
  const catalog = [
    { id: 1, label: 'A', difficulty: 1 }, { id: 2, label: 'B', difficulty: 1 },
    { id: 3, label: 'C', difficulty: 2 }, { id: 4, label: 'D', difficulty: 2 },
    { id: 5, label: 'A', difficulty: 1 },
  ]

  it('balances both sets by difficulty and never repeats a letter', () => {
    const { a, b } = makeStudySets(catalog, 2)
    expect(a.map((item) => item.difficulty)).toEqual(b.map((item) => item.difficulty))
    expect(new Set([...a, ...b].map((item) => item.label)).size).toBe(4)
  })

  it('rejects a larger request when no balanced pairs remain', () => {
    expect(() => makeStudySets(catalog, 3)).toThrow('tối đa 2')
  })

  it('allocates a matching number of static and dynamic signs in each set', () => {
    const { a, b } = makeStudySets([
      ...catalog,
      { id: 6, label: 'J', difficulty: 2, item_type: 'dynamic' },
      { id: 7, label: 'Z', difficulty: 2, item_type: 'dynamic' },
    ], 1, 1)
    expect(a.map((item) => item.item_type ?? 'static')).toEqual(['static', 'dynamic'])
    expect(b.map((item) => item.item_type ?? 'static')).toEqual(['static', 'dynamic'])
    expect([a[1].label, b[1].label].sort()).toEqual(['J', 'Z'])
  })
})
