type Question = {
  key: string
  metric: string
  prompt: string
  labels: readonly [string, string, string, string, string]
  canMarkNotApplicable?: boolean
}

const ease = ['Rất khó', 'Khó', 'Bình thường', 'Dễ', 'Rất dễ'] as const
const extent = ['Hoàn toàn không', 'Ít', 'Vừa phải', 'Nhiều', 'Rất nhiều'] as const
const willingness = ['Hoàn toàn không muốn', 'Không muốn', 'Chưa rõ', 'Muốn', 'Rất muốn'] as const

export const usabilityQuestions: readonly Question[] = [
  { key: 'learnability', metric: 'Dễ làm quen', prompt: 'Khi mới vào trang luyện tập, bạn thấy việc bắt đầu dễ hay khó?', labels: ease },
  { key: 'efficiency', metric: 'Dễ thao tác', prompt: 'Trong lúc luyện, bạn thấy các thao tác trên trang dễ hay khó thực hiện?', labels: ease },
  { key: 'effectiveness', metric: 'Theo dõi tiến độ', prompt: 'Bạn có dễ biết mình còn bao nhiêu ký hiệu cần luyện không?', labels: ease },
  { key: 'recovery', metric: 'Tiếp tục sau lỗi', prompt: 'Khi hệ thống báo lỗi thao tác, bạn có dễ biết phải làm gì để tiếp tục không?', labels: ease },
  { key: 'clarity', metric: 'Độ rõ của hướng dẫn', prompt: 'Hướng dẫn thực hiện ký hiệu có dễ hiểu không?', labels: ease },
  { key: 'appearance', metric: 'Hình thức', prompt: 'Bạn thấy giao diện trang luyện tập đẹp đến mức nào?', labels: ['Rất không đẹp', 'Không đẹp', 'Bình thường', 'Đẹp', 'Rất đẹp'] },
  { key: 'engagement', metric: 'Độ cuốn hút', prompt: 'Giao diện khiến bạn muốn tiếp tục luyện đến mức nào?', labels: extent },
  { key: 'satisfaction', metric: 'Hài lòng chung', prompt: 'Nhìn chung, bạn hài lòng đến mức nào với trải nghiệm luyện tập?', labels: ['Rất không hài lòng', 'Không hài lòng', 'Bình thường', 'Hài lòng', 'Rất hài lòng'] },
]

export const adaptiveQuestions: readonly Question[] = [
  { key: 'adaptive_actionable', metric: 'Biết cần sửa gì', prompt: 'Khi làm sai, gợi ý có giúp bạn biết cần chỉnh chỗ nào trên tay hoặc trong động tác không?', labels: extent, canMarkNotApplicable: true },
  { key: 'adaptive_timing', metric: 'Gợi ý đúng lúc', prompt: 'Khi bạn thử vài lần mà vẫn chưa làm được, gợi ý chi tiết xuất hiện có đúng lúc bạn cần không?', labels: ['Không bao giờ đúng lúc', 'Hiếm khi', 'Đôi khi', 'Thường xuyên', 'Luôn đúng lúc'], canMarkNotApplicable: true },
  { key: 'adaptive_detail', metric: 'Biết cách sửa', prompt: 'Sau khi đọc hoặc xem gợi ý, bạn có biết phải sửa như thế nào ở lần thử tiếp theo không?', labels: ['Hoàn toàn không biết', 'Biết rất ít', 'Biết một phần', 'Khá rõ', 'Biết rất rõ'], canMarkNotApplicable: true },
  { key: 'adaptive_preference', metric: 'Muốn dùng tiếp', prompt: 'Khi học ký hiệu mới, bạn có muốn dùng lại kiểu gợi ý này không?', labels: willingness },
]
