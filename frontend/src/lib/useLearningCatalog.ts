import { useEffect, useState } from 'react'
import type { LessonItem } from '../api/types'
import { loadSigns } from './learning'

export function useLearningCatalog() {
  const [catalog, setCatalog] = useState<{ items: LessonItem[] | null; error: string }>({ items: null, error: '' })
  const [retryCount, setRetryCount] = useState(0)

  useEffect(() => {
    let active = true
    void loadSigns().then(
      (items) => { if (active) setCatalog({ items, error: '' }) },
      () => { if (active) setCatalog({ items: null, error: 'Chưa kết nối được backend bài học.' }) },
    )
    return () => { active = false }
  }, [retryCount])

  function retry() {
    setCatalog({ items: null, error: '' })
    setRetryCount((value) => value + 1)
  }
  return { ...catalog, retry }
}

