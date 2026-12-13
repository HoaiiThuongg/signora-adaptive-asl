import type { PracticeSuggestion } from '../api/ai'
import { dynamicLabelKey, studyDynamicLessonOptions } from '../lib/learning'

const lessonNames = new Map(studyDynamicLessonOptions.map(({ label, name }) => [dynamicLabelKey(label), name]))
const fingerNames = { thumb: 'cái', index: 'trỏ', middle: 'giữa', ring: 'áp út', pinky: 'út' }
const phaseNames = { start: 'lúc bắt đầu', middle: 'ở giữa động tác', end: 'lúc kết thúc' }
const lessonName = (label: string) => lessonNames.get(dynamicLabelKey(label)) ?? label

export default function PracticeSuggestionCard({ suggestion }: { suggestion: PracticeSuggestion }) {
  const { reason, suggestions, shared_feature: shared, return_cue: cue, target } = suggestion
  const first = suggestions[0]
  if (!first) return null

  return (
    <aside aria-label="Gợi ý luyện bổ trợ" className="mt-4 rounded-xl border border-sky-300/30 bg-sky-950/50 p-4 text-sm text-sky-100">
      <h3 className="font-semibold">Gợi ý luyện bổ trợ</h3>
      <p className="mt-1">
        Thử <strong>{lessonName(first.sign)}</strong>
        {reason === 'easier_warmup' ? ' để khởi động' : first.similarity ? ` để luyện điểm chung “${first.similarity}”` : ' để luyện động tác tương tự'},
        rồi quay lại <strong>{lessonName(target)}</strong>.
      </p>
      {suggestions.length > 1 && <ul className="mt-2 list-disc pl-5">
        {suggestions.slice(1).map(({ sign, similarity }) => (
          <li key={sign}>Bạn cũng có thể tập <strong>{lessonName(sign)}</strong>{similarity && ` để luyện “${similarity}”`}.</li>
        ))}
      </ul>}
      {shared && <p className="mt-2">
        Khi tập <strong>{lessonName(first.sign)}</strong> hoặc <strong>{lessonName(target)}</strong>, để ý ngón {fingerNames[shared.finger]} {phaseNames[shared.phase]}.
      </p>}
      {cue && <p className="mt-2">
        Khi quay lại bài này, hãy {cue.direction === 'more_curved' ? 'gập' : 'duỗi'} ngón {fingerNames[cue.finger]} {phaseNames[cue.phase]}.
      </p>}
    </aside>
  )
}
