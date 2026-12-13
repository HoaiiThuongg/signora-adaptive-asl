export interface LearningSign {
  id: string;
  code: string;
  name: string;
  hint: string;
  steps?: string[];
}

// 24 Static letters: A -> Y excluding J and Z
const STATIC_LETTERS = [
  'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I',
  'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S',
  'T', 'U', 'V', 'W', 'X', 'Y',
];

const STATIC_HINTS: Record<string, string> = {
  A: 'Nắm nhẹ bốn ngón tay vào lòng bàn tay, ngón cái đặt thẳng áp sát cạnh ngón trỏ.',
  B: 'Duỗi thẳng bốn ngón tay khép sát hướng lên trên, ngón cái gập ngang trước lòng bàn tay.',
  C: 'Cong đều bàn tay và các ngón tạo thành hình vòng cung chữ C rõ nét.',
  D: 'Giơ thẳng ngón trỏ lên cao, đầu ngón cái chạm nhẹ các ngón còn lại tạo vòng tròn.',
  E: 'Gập cong đầu bốn ngón tay chạm vào cạnh trên của ngón cái đang thu gọn.',
  F: 'Chạm đầu ngón trỏ và ngón cái thành vòng tròn, ba ngón còn lại xòe thẳng tự nhiên.',
  G: 'Duỗi thẳng ngón trỏ và ngón cái song song hướng ngang, các ngón khác nắm gọn.',
  H: 'Duỗi thẳng ngón trỏ và ngón giữa khép sát hướng ngang, ngón cái giữ hai ngón còn lại.',
  I: 'Giơ thẳng ngón út lên trên, bốn ngón còn lại nắm gọn trong lòng bàn tay.',
  K: 'Giơ ngón trỏ và ngón giữa mở chữ V, đầu ngón cái đặt tựa vào giữa hai ngón.',
  L: 'Duỗi thẳng ngón trỏ hướng lên và ngón cái hướng ngang tạo góc vuông chữ L.',
  M: 'Đặt ba ngón trỏ, giữa, áp út gập phủ lên ngón cái đang nằm ngang.',
  N: 'Đặt hai ngón trỏ và ngón giữa gập phủ lên ngón cái đang nằm ngang.',
  O: 'Chụm đầu tất cả các ngón tay chạm vào ngón cái tạo thành hình tròn chữ O.',
  P: 'Tạo dáng tương tự chữ K nhưng chúc cổ tay hướng nhẹ xuống phía trước.',
  Q: 'Giơ ngón trỏ và ngón cái song song chúc nhẹ xuống dưới, các ngón khác nắm gọn.',
  R: 'Duỗi thẳng ngón trỏ và ngón giữa bắt chéo nhẹ lên nhau hướng lên trên.',
  S: 'Nắm chặt bàn tay thành nắm đấm tròn, ngón cái đặt vắt ngang phía trước các ngón.',
  T: 'Nắm bàn tay và luồn đầu ngón cái nhô nhẹ lên giữa ngón trỏ và ngón giữa.',
  U: 'Duỗi thẳng ngón trỏ và ngón giữa khép sát nhau hướng thẳng lên trên.',
  V: 'Giơ thẳng ngón trỏ và ngón giữa tách rộng tạo thành hình chữ V.',
  W: 'Giơ thẳng ba ngón trỏ, giữa và áp út tách đều tạo thành hình chữ W.',
  X: 'Nắm bàn tay và nâng ngón trỏ cong gập hình móc câu hướng về phía trước.',
  Y: 'Mở rộng ngón cái và ngón út sang hai bên, ba ngón giữa gập gọn vào lòng bàn tay.',
};

export const STATIC_LESSONS: LearningSign[] = STATIC_LETTERS.map((letter) => ({
  id: `static-${letter.toLowerCase()}`,
  code: letter,
  name: `Chữ ${letter}`,
  hint:
    STATIC_HINTS[letter] ||
    `Giữ dáng bàn tay tĩnh đặc trưng cho chữ ${letter} ổn định trong khung hình.`,
  steps: [
    'Đưa bàn tay vào vùng sáng trung tâm khung hình',
    `Tạo dáng bàn tay chuẩn theo ký hiệu chữ ${letter}`,
    'Giữ tay ổn định khoảng 2 giây',
  ],
}));

export const DYNAMIC_LESSONS: LearningSign[] = [
  { id: 'dynamic-j', code: 'J', name: 'Chữ J', hint: 'Duỗi ngón út như chữ I, rồi dùng đầu ngón út vẽ nét chữ J.' },
  { id: 'dynamic-z', code: 'Z', name: 'Chữ Z', hint: 'Duỗi ngón trỏ rồi dùng đầu ngón vẽ ba nét liền nhau thành chữ Z.' },
  {
    id: 'dynamic-xin-chao',
    code: '👋',
    name: 'Xin chào',
    hint: 'Duỗi thẳng các ngón tay khép sát, đặt cạnh trán rồi đưa tay ra ngoài như lời chào.',
    steps: [
      'Duỗi thẳng các ngón tay và khép sát nhau.',
      'Đặt đầu ngón tay cạnh trán, giống chào kiểu chú bộ đội.',
      'Đưa tay ra xa khỏi trán.',
    ],
  },
  {
    id: 'dynamic-cam-on',
    code: '🙏',
    name: 'Cảm ơn',
    hint: 'Chạm nhẹ đầu các ngón tay gần cằm rồi đưa bàn tay mềm mại hướng về phía trước.',
    steps: [
      'Duỗi thẳng các ngón tay và khép sát nhau.',
      'Chạm đầu ngón tay vào cằm.',
      'Đưa tay ra phía trước, hơi chúc xuống.',
    ],
  },
  {
    id: 'dynamic-vui-ve',
    code: '✨',
    name: 'Vui vẻ',
    hint: 'Đưa bàn tay mở vuốt nhẹ hướng lên trên trước ngực với nhịp điệu rạng rỡ.',
    steps: [
      'Mở thẳng bàn tay, lòng bàn tay hướng vào ngực.',
      'Đặt tay trước ngực.',
      'Vuốt nhẹ bàn tay hướng lên trên về phía vai.',
    ],
  },
  {
    id: 'dynamic-buon',
    code: '😢',
    name: 'Buồn',
    hint: 'Xòe cả hai bàn tay hướng vào mặt rồi trượt nhẹ thẳng xuống dưới.',
    steps: [
      'Xòe cả hai bàn tay, lòng bàn tay hướng vào mặt.',
      'Đặt hai bàn tay trước mặt ngang tầm mắt và má.',
      'Trượt nhẹ cả hai bàn tay thẳng xuống dưới trước mặt.',
    ],
  },
  {
    id: 'dynamic-lam-on',
    code: '🤍',
    name: 'Làm ơn',
    hint: 'Đặt lòng bàn tay mở lên giữa ngực và xoay tròn chậm rãi.',
    steps: [
      'Mở phẳng bàn tay, các ngón khép sát nhau.',
      'Đặt lòng bàn tay áp nhẹ vào giữa ngực.',
      'Xoa nhẹ bàn tay theo vòng tròn trên ngực.',
    ],
  },
  {
    id: 'dynamic-nuoc',
    code: '💧',
    name: 'Nước',
    hint: 'Giơ ba ngón tay hình chữ W rồi chạm nhẹ đầu ngón trỏ vào cằm.',
    steps: [
      'Giơ thẳng ba ngón trỏ, giữa và áp út tách hình chữ W, ngón cái giữ ngón út.',
      'Đưa tay lên trước cằm, lòng bàn tay hướng vào trong.',
      'Chạm nhẹ ngón trỏ vào cằm một đến hai nhịp rõ ràng.',
    ],
  },
  {
    id: 'dynamic-may-bay',
    code: '✈️',
    name: 'Máy bay',
    hint: 'Mở ngón cái, ngón trỏ và ngón út rồi đưa tay bay chéo lên phía trước.',
    steps: [
      'Mở ngón cái, ngón trỏ và ngón út, gập ngón giữa và ngón áp út vào lòng bàn tay.',
      'Giơ tay lên ngang vai, lòng bàn tay hướng xuống.',
      'Đưa tay bay chéo lên phía trước như chiếc máy bay cất cánh.',
    ],
  },
  {
    id: 'dynamic-doi-bung',
    code: '🍽️',
    name: 'Đói bụng',
    hint: 'Cong bàn tay thành hình chữ C áp vào giữa ngực rồi kéo thẳng xuống phía bụng.',
    steps: [
      'Cong đều bàn tay và các ngón thành hình chữ C.',
      'Đặt cạnh bàn tay chữ C áp vào giữa ngực.',
      'Kéo thẳng bàn tay từ ngực trượt xuống phía bụng.',
    ],
  },
  {
    id: 'dynamic-xong-roi',
    code: '✅',
    name: 'Xong rồi',
    hint: 'Xòe cả hai bàn tay trước ngực rồi xoay mạnh cổ tay để lòng bàn tay quay ra ngoài.',
    steps: [
      'Xòe cả hai bàn tay, lòng bàn tay hướng vào người.',
      'Giơ hai tay lên trước ngực.',
      'Xoay mạnh cổ tay để lòng bàn tay quay ra ngoài.',
    ],
  },
  {
    id: 'dynamic-hen-gap-lai',
    code: '🌙',
    name: 'Tạm biệt',
    hint: 'Giơ bàn tay mở ngang vai rồi gập nhẹ các ngón tay vẫy chào tạm biệt.',
    steps: [
      'Mở thẳng bàn tay, lòng bàn tay hướng ra phía trước.',
      'Giơ tay lên ngang vai.',
      'Gập mở bốn ngón tay xuống rồi lên như vẫy chào tạm biệt.',
    ],
  },
];

