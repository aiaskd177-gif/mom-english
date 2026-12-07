const PHRASES_KEY = 'mom_english_phrases_v1';
const SETTINGS_KEY = 'mom_english_settings_v1';
const SEEDED_KEY = 'mom_english_seeded_v1';

export const DEFAULT_SETTINGS = {
  apiKey: '',
  model: 'gemini-2.5-flash',
  aiVoice: 'Kore', // Gemini 원어민 AI 목소리 (Kore | Aoede | Charon | Puck)
  voiceURI: '',
  rate: 0.95,
  slowRate: 0.72,
  fontSize: 'normal', // normal | large | xlarge
  showIpa: false,
  appTitle: '엄마의 영어노트',
  bookTitle: '엄마의 나만의 영어 회화 노트',
  bookSubtitle: '매일 한 문장씩 쌓아 올린 소중한 기록'
};

const INITIAL_SAMPLE_PHRASES = [
  {
    id: 'sample-1',
    korean: '죄송한데, 조금 천천히 말씀해 주실래요?',
    english: 'Excuse me, could you speak a little more slowly?',
    ipa: '/ɪkˈskjuːz miː, kʊd juː spiːk ə ˈlɪtəl mɔːr ˈsloʊli/',
    phonetic: 'could you를 끊지 않고 자연스럽게 연음해서 말하고, slowly에 강세를 두어 끝을 살짝 올려주세요.',
    literalMeaning: '실례합니다, 조금 더 천천히 말씀해 주실 수 있나요?',
    keyWords: ['Excuse me (실례합니다)', 'slowly (천천히)'],
    alternatives: [
      { english: 'Could you say that again, slowly?', note: '다시 천천히 말씀해 주시겠어요?' },
      { english: 'Sorry, a bit slower please.', note: '더 짧고 간단한 표현' }
    ],
    category: '인사/일상',
    memo: '해외에서 상대방 말이 빠를 때 꼭 쓰는 필수 문장',
    favorite: true,
    mastered: false,
    createdAt: Date.now() - 600000
  },
  {
    id: 'sample-2',
    korean: '이거 포장해 주실 수 있나요?',
    english: 'Could I get this to go, please?',
    ipa: '/kʊd aɪ ɡɛt ðɪs tə ɡoʊ, pliːz/',
    phonetic: '미국·캐나다에서는 포장을 "to go"라고 해요. Could I를 한 덩어리처럼 이어 말하면 자연스러워요.',
    literalMeaning: '이것을 가져가는 걸로 받을 수 있을까요?',
    keyWords: ['to go (포장/테이크아웃)', 'please (부탁해요)'],
    alternatives: [
      { english: 'Can I have this wrapped up?', note: '선물/물건 포장 부탁할 때' },
      { english: 'To go, please.', note: '카페에서 짧게 말할 때' }
    ],
    category: '식당/카페',
    memo: '카페나 식당에서 남은 음식/음료 포장할 때',
    favorite: true,
    mastered: false,
    createdAt: Date.now() - 500000
  },
  {
    id: 'sample-3',
    korean: '화장실이 어디에 있나요?',
    english: 'Excuse me, where is the restroom?',
    ipa: '/ɪkˈskjuːz miː, wɛər ɪz ðə ˈrɛstruːm/',
    phonetic: '미국에서는 toilet보다 restroom이 훨씬 공손해요. restroom의 첫 음절 rest에 강세를 주세요.',
    literalMeaning: '실례합니다, 화장실이 어디 있나요?',
    keyWords: ['where is (~이 어디인가요)', 'restroom (화장실)'],
    alternatives: [
      { english: 'Could you tell me where the bathroom is?', note: '조금 더 정중한 표현' },
      { english: 'Where is the washroom?', note: '캐나다에서 자주 쓰는 표현' }
    ],
    category: '여행/공항',
    memo: '공항, 백화점, 식당 어디서나 유용해요',
    favorite: false,
    mastered: true,
    createdAt: Date.now() - 400000
  },
  {
    id: 'sample-4',
    korean: '이거 얼마예요? 카드로 계산할게요.',
    english: "How much is this? I'll pay by card.",
    ipa: '/haʊ mʌtʃ ɪz ðɪs? aɪl peɪ baɪ kɑːrd/',
    phonetic: "much와 card에 분명하게 강세를 두고, I'll은 가볍게 이어서 말하면 원어민 리듬이 살아요.",
    literalMeaning: '이것 얼마인가요? 카드로 지불할게요.',
    keyWords: ['How much (얼마)', 'pay by card (카드로 결제하다)'],
    alternatives: [
      { english: 'Can I pay with a credit card?', note: '카드 결제 되나요?' },
      { english: 'How much does this cost?', note: '조금 더 또렷하게 가격 묻기' }
    ],
    category: '쇼핑/결제',
    memo: '가게에서 물건 살 때 바로 쓰는 문장',
    favorite: false,
    mastered: false,
    createdAt: Date.now() - 300000
  },
  {
    id: 'sample-5',
    korean: '오늘 날씨가 정말 좋네요!',
    english: 'The weather is so nice today!',
    ipa: '/ðə ˈwɛðər ɪz soʊ naɪs təˈdeɪ/',
    phonetic: 'so nice를 밝고 길게 강조해서 말하면 기분 좋은 감정이 잘 전달돼요.',
    literalMeaning: '오늘 날씨가 정말 좋네요!',
    keyWords: ['weather (날씨)', 'today (오늘)'],
    alternatives: [
      { english: "It's a lovely day, isn't it?", note: '이웃과 반갑게 인사할 때' },
      { english: 'What a beautiful day!', note: '감탄할 때 쓰는 표현' }
    ],
    category: '인사/일상',
    memo: '누구와도 편하게 대화를 시작할 수 있는 인사말',
    favorite: false,
    mastered: true,
    createdAt: Date.now() - 200000
  },
  {
    id: 'sample-6',
    korean: '도와주셔서 정말 감사합니다.',
    english: 'Thank you so much for your help.',
    ipa: '/θæŋk juː soʊ mʌtʃ fɔːr jʊr hɛlp/',
    phonetic: 'Thank의 th는 혀끝을 윗니 사이에 살짝 대고 바람을 빼며 발음하고, so much를 힘주어 말하세요.',
    literalMeaning: '당신의 도움에 정말 많이 감사드립니다.',
    keyWords: ['so much (정말 많이)', 'help (도움)'],
    alternatives: [
      { english: 'I really appreciate your help.', note: '격식 있게 깊이 감사할 때' },
      { english: 'Thanks a lot!', note: '가볍고 친근하게 고마움을 전할 때' }
    ],
    category: '인사/일상',
    memo: '누군가 친절을 베풀어 주었을 때',
    favorite: true,
    mastered: false,
    createdAt: Date.now() - 100000
  }
];

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(partial) {
  const current = loadSettings();
  const next = { ...current, ...partial };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  return next;
}

export function loadPhrases() {
  try {
    const raw = localStorage.getItem(PHRASES_KEY);
    if (!raw) {
      if (!localStorage.getItem(SEEDED_KEY)) {
        localStorage.setItem(PHRASES_KEY, JSON.stringify(INITIAL_SAMPLE_PHRASES));
        localStorage.setItem(SEEDED_KEY, '1');
        return [...INITIAL_SAMPLE_PHRASES];
      }
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function savePhrases(list) {
  localStorage.setItem(PHRASES_KEY, JSON.stringify(list));
  return list;
}

export function createPhrase(data) {
  const list = loadPhrases();
  const item = {
    id: 'p-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
    korean: (data.korean || '').trim(),
    english: (data.english || '').trim(),
    ipa: (data.ipa || '').trim(),
    phonetic: (data.phonetic || '').trim(),
    literalMeaning: (data.literalMeaning || '').trim(),
    keyWords: Array.isArray(data.keyWords) ? data.keyWords : [],
    alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
    category: data.category || '인사/일상',
    memo: (data.memo || '').trim(),
    favorite: Boolean(data.favorite),
    mastered: Boolean(data.mastered),
    createdAt: Date.now()
  };
  list.unshift(item);
  savePhrases(list);
  return item;
}

export function updatePhrase(id, updates) {
  const list = loadPhrases();
  const idx = list.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  list[idx] = { ...list[idx], ...updates };
  savePhrases(list);
  return list[idx];
}

export function deletePhrase(id) {
  const list = loadPhrases().filter((p) => p.id !== id);
  savePhrases(list);
  return list;
}

export function buildBackupPayload() {
  const settings = loadSettings();
  const safeSettings = { ...settings, apiKey: '' };
  return {
    app: 'mom-english-note',
    version: 2,
    exportedAt: new Date().toISOString(),
    settings: safeSettings,
    phrases: loadPhrases()
  };
}

export function importBackupPayload(jsonText) {
  const parsed = JSON.parse(jsonText);
  const incoming = Array.isArray(parsed) ? parsed : parsed.phrases;
  if (!Array.isArray(incoming)) {
    throw new Error('올바른 백업 파일 형식이 아니에요.');
  }

  const existing = loadPhrases();
  const existingKeys = new Set(
    existing.map((p) => `${(p.korean || '').trim()}||${(p.english || '').trim().toLowerCase()}`)
  );

  let added = 0;
  const merged = [...existing];
  for (const item of incoming) {
    if (!item || !item.english) continue;
    const key = `${(item.korean || '').trim()}||${(item.english || '').trim().toLowerCase()}`;
    if (!existingKeys.has(key)) {
      merged.unshift({
        id: item.id || 'imp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
        korean: (item.korean || '').trim(),
        english: (item.english || '').trim(),
        ipa: (item.ipa || '').trim(),
        phonetic: (item.phonetic || '').trim(),
        literalMeaning: (item.literalMeaning || '').trim(),
        keyWords: Array.isArray(item.keyWords) ? item.keyWords : [],
        alternatives: Array.isArray(item.alternatives) ? item.alternatives : [],
        category: item.category || '인사/일상',
        memo: (item.memo || '').trim(),
        favorite: Boolean(item.favorite),
        mastered: Boolean(item.mastered),
        createdAt: item.createdAt || Date.now()
      });
      existingKeys.add(key);
      added++;
    }
  }

  savePhrases(merged);
  return { added, total: merged.length };
}
