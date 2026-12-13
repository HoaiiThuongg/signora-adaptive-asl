import type { StudyCatalogItem } from '../api/study'

function shuffle<T>(items: T[]) {
  const output = [...items]
  for (let index = output.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[output[index], output[swap]] = [output[swap], output[index]]
  }
  return output
}

function catalogLabel(item: StudyCatalogItem) {
  return item.canonical_label ?? item.label.trim().toUpperCase()
}

function balancedPairs(catalog: StudyCatalogItem[]) {
  const byLabel = new Map(catalog.map((item) => [catalogLabel(item), item]))
  const groups = new Map<number, StudyCatalogItem[]>()
  for (const item of byLabel.values()) {
    const difficulty = item.difficulty ?? 1
    const group = groups.get(difficulty) ?? []
    group.push(item)
    groups.set(difficulty, group)
  }
  const pairs: [StudyCatalogItem, StudyCatalogItem][] = []
  for (const group of groups.values()) {
    const shuffled = shuffle(group)
    for (let index = 1; index < shuffled.length; index += 2) {
      pairs.push([shuffled[index - 1], shuffled[index]])
    }
  }
  return shuffle(pairs)
}

export function makeStudySets(catalog: StudyCatalogItem[], staticCount: number, dynamicCount = 0) {
  if (![staticCount, dynamicCount].every((count) => Number.isInteger(count) && count >= 0)
    || staticCount + dynamicCount < 1 || staticCount + dynamicCount > 26) {
    throw new Error('Chọn từ 1 đến 26 ký hiệu cho mỗi bộ.')
  }
  const select = (kind: 'static' | 'dynamic', count: number) => {
    const pairs = balancedPairs(catalog.filter((item) => (item.item_type ?? 'static') === kind))
    if (count > pairs.length) {
      throw new Error(`Kho hiện tạo được tối đa ${pairs.length} ký hiệu ${kind === 'static' ? 'tĩnh' : 'động'} mỗi bộ với độ khó cân bằng.`)
    }
    return pairs.slice(0, count)
  }
  const selected = [...select('static', staticCount), ...select('dynamic', dynamicCount)]
  const uniqueLabels = new Set(selected.flat().map(catalogLabel))
  if (uniqueLabels.size !== 2 * selected.length) throw new Error('Danh mục đang có ký hiệu trùng giữa hai loại. Hãy tạo lại bộ.')
  return { a: selected.map(([a]) => a), b: selected.map(([, b]) => b) }
}
