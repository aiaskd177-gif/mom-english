// 한국어 -> 실전 영어 회화 변환 모듈 (Gemini API + 오프라인/무료 폴백)

const VALID_CATEGORIES = [
  '인사/일상',
  '여행/공항',
  '식당/카페',
  '쇼핑/결제',
  '길찾기/교통',
  '병원/도움',
  '가족/대화',
  '기타'
];

// API 키 없이도 바로 체험해볼 수 있는 내장 실전 회화 사전
const BUILTIN_DICTIONARY = [
  {
    keys: ['천천히 말씀', '천천히 말해', '너무 빨라'],
    result: {
      english: 'Excuse me, could you speak a little more slowly?',
      ipa: '/ɪkˈskjuːz miː, kʊd juː spiːk ə ˈlɪtəl mɔːr ˈsloʊli/',
      phonetic: 'could you를 끊지 않고 자연스럽게 연음해서 말하고, slowly에 강세를 두세요.',
      literalMeaning: '실례지만 조금 더 천천히 말씀해 주실 수 있을까요?',
      keyWords: ['Excuse me (실례합니다)', 'a little more slowly (조금 더 천천히)'],
      alternatives: [
        { english: 'Could you say that again, please?', note: '다시 한 번 말씀해 주시겠어요?' },
        { english: 'Sorry, a bit slower please.', note: '짧고 쉬운 표현' }
      ],
      category: '인사/일상'
    }
  },
  {
    keys: ['포장해', '테이크아웃', '싸주'],
    result: {
      english: 'Could I get this to go, please?',
      ipa: '/kʊd aɪ ɡɛt ðɪs tə ɡoʊ, pliːz/',
      phonetic: '미국·캐나다 식당·카페에서는 포장을 "to go"라고 말하면 바로 통해요.',
      literalMeaning: '이걸 가져가는 걸로 받을 수 있을까요?',
      keyWords: ['get this (이걸 받다)', 'to go (포장)'],
      alternatives: [
        { english: 'Can I have a to-go box, please?', note: '남은 음식 담을 상자 부탁할 때' },
        { english: 'To go, please.', note: '카운터에서 짧게 말할 때' }
      ],
      category: '식당/카페'
    }
  },
  {
    keys: ['화장실', '변소'],
    result: {
      english: 'Excuse me, where is the restroom?',
      ipa: '/ɪkˈskjuːz miː, wɛər ɪz ðə ˈrɛstruːm/',
      phonetic: 'restroom의 첫 음절 rest에 강세를 두고 부드럽게 질문 억양으로 말해보세요.',
      literalMeaning: '실례합니다, 화장실이 어디에 있나요?',
      keyWords: ['where is (~이 어디인가요)', 'restroom (화장실)'],
      alternatives: [
        { english: 'Could you tell me where the bathroom is?', note: '더 공손하게 물을 때' },
        { english: 'Is there a restroom nearby?', note: '근처에 화장실이 있나요?' }
      ],
      category: '여행/공항'
    }
  },
  {
    keys: ['얼마예요', '얼마에요', '카드'],
    result: {
      english: "How much is this? I'll pay by card.",
      ipa: '/haʊ mʌtʃ ɪz ðɪs? aɪl peɪ baɪ kɑːrd/',
      phonetic: "much와 card에 강세를 두고, I'll을 가볍게 이어서 말하면 자연스러워요.",
      literalMeaning: '이거 얼마인가요? 카드로 계산할게요.',
      keyWords: ['How much (얼마)', 'pay by card (카드로 계산하다)'],
      alternatives: [
        { english: 'Do you take credit cards?', note: '신용카드 받으시나요?' },
        { english: 'Can I tap my card?', note: '카드를 태그해서 결제해도 될까요?' }
      ],
      category: '쇼핑/결제'
    }
  },
  {
    keys: ['날씨', '좋네요', '화창'],
    result: {
      english: 'The weather is so nice today!',
      ipa: '/ðə ˈwɛðər ɪz soʊ naɪs təˈdeɪ/',
      phonetic: 'so nice를 조금 길게 강조해서 밝게 말하면 기분 좋은 느낌이 살아요.',
      literalMeaning: '오늘 날씨가 정말 좋네요!',
      keyWords: ['weather (날씨)', 'nice (좋은)'],
      alternatives: [
        { english: "It's such a beautiful day!", note: '정말 아름다운 날이네요!' },
        { english: "Lovely weather today, isn't it?", note: '오늘 날씨 참 좋죠?' }
      ],
      category: '인사/일상'
    }
  },
  {
    keys: ['길 좀', '어디로 가', '어떻게 가'],
    result: {
      english: 'Excuse me, how can I get there?',
      koreanPronunciation: '익스큐즈 미, 하우 캔 아이 겟 데어?',
      phonetic: 'get there는 "겟 데어"로 또렷하게 끊어 읽어도 잘 통해요.',
      literalMeaning: '실례합니다, 거기까지 어떻게 갈 수 있나요?',
      keyWords: ['how can I (어떻게 ~할 수 있나요)', 'get there (거기에 도착하다)'],
      alternatives: [
        { english: 'Could you show me on the map?', note: '지도에서 좀 보여주시겠어요?' },
        { english: 'Am I going the right way?', note: '제가 맞는 길로 가고 있나요?' }
      ],
      category: '길찾기/교통'
    }
  },
  {
    keys: ['물 좀', '물 한 잔', '물 주'],
    result: {
      english: 'Could I have a glass of water, please?',
      koreanPronunciation: '쿠다이 해브 어 글래스 오브 워터, 플리즈?',
      phonetic: 'water는 미국식으로 "워러"처럼 부드럽게 발음해요.',
      literalMeaning: '물 한 잔 주실 수 있을까요?',
      keyWords: ['a glass of (한 잔의)', 'water (물)'],
      alternatives: [
        { english: 'Can I get some warm water, please?', note: '따뜻한 물 좀 주실 수 있나요?' },
        { english: 'Water, please.', note: '짧게 요청할 때' }
      ],
      category: '식당/카페'
    }
  },
  {
    keys: ['도와주', '도움이 필요'],
    result: {
      english: 'Excuse me, could you help me with this?',
      koreanPronunciation: '익스큐즈 미, 쿠쥬 헬프 미 윋 디스?',
      phonetic: 'help me에 살짝 힘을 주어 또박또박 말하면 좋아요.',
      literalMeaning: '실례지만 이것 좀 도와주실 수 있을까요?',
      keyWords: ['help me (나를 도와주다)', 'with this (이것을)'],
      alternatives: [
        { english: 'I need some help, please.', note: '도움이 좀 필요해요.' },
        { english: 'Could you give me a hand?', note: '손 좀 빌려주시겠어요? (친근한 표현)' }
      ],
      category: '병원/도움'
    }
  }
];

function matchBuiltin(koreanText) {
  const clean = koreanText.replace(/\s+/g, ' ').trim();
  for (const entry of BUILTIN_DICTIONARY) {
    if (entry.keys.some((k) => clean.includes(k))) {
      return {
        korean: clean,
        ...entry.result,
        engine: '기본 실전 사전'
      };
    }
  }
  return null;
}

function sanitizeCategory(cat) {
  return VALID_CATEGORIES.includes(cat) ? cat : '인사/일상';
}

export async function translateWithGemini(koreanText, apiKey, model = 'gemini-2.5-flash') {
  const key = apiKey.trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const prompt = `당신은 한국의 어머니(초급~중급 성인 학습자)를 따뜻하고 쉽게 가르치는 영어 회화 선생님입니다.
사용자가 한국어로 말한 아래 문장을 원어민이 실제 일상 회화에서 가장 자연스럽게 쓰는 영어 문장으로 바꿔 주세요.
어렵고 딱딱한 번역투 대신, 입에 잘 붙는 실전 구어체로 작성해 주세요.

한국어 문장: "${koreanText}"

반드시 아래 JSON 형식으로만 답하세요:
{
  "english": "가장 자연스러운 실전 회화 영어 문장 1개",
  "ipa": "원어민 미국 영어 발음 기호 (예: /wʌt ʃʊd wi hæv fɔːr ˈdɪnər/)",
  "phonetic": "한글로 소리 적지 말고, 원어민처럼 자연스럽게 말하는 연음·강세·억양 팁 1문장 (따뜻한 존댓말)",
  "literalMeaning": "문장 구조나 직역 뉘앙스를 쉽게 풀어쓴 한 줄 설명",
  "keyWords": ["핵심단어1 (한글뜻)", "핵심단어2 (한글뜻)"],
  "alternatives": [
    {"english": "비슷한 다른 영어 표현 1", "note": "언제 쓰면 좋은지 짧은 한글 설명"},
    {"english": "더 짧거나 공손한 영어 표현 2", "note": "언제 쓰면 좋은지 짧은 한글 설명"}
  ],
  "category": "다음 중 정확히 하나 선택: 인사/일상, 여행/공항, 식당/카페, 쇼핑/결제, 길찾기/교통, 병원/도움, 가족/대화, 기타"
}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!response.ok) {
    let errDetail = '';
    try {
      const errJson = await response.json();
      errDetail = errJson?.error?.message || '';
    } catch {
      // 무시
    }
    if (response.status === 400 || response.status === 403) {
      throw new Error('Gemini API 키가 올바르지 않거나 권한이 없어요. 설정에서 키를 다시 확인해 주세요.');
    }
    if (response.status === 429) {
      throw new Error('잠시 요청이 많아요. 10초 뒤에 다시 눌러주세요.');
    }
    throw new Error(`Gemini 연결 오류 (${response.status})${errDetail ? ': ' + errDetail : ''}`);
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned);

  return {
    korean: koreanText,
    english: (parsed.english || '').trim(),
    ipa: (parsed.ipa || '').trim(),
    phonetic: (parsed.phonetic || '').trim(),
    literalMeaning: (parsed.literalMeaning || '').trim(),
    keyWords: Array.isArray(parsed.keyWords) ? parsed.keyWords.slice(0, 4) : [],
    alternatives: Array.isArray(parsed.alternatives) ? parsed.alternatives.slice(0, 2) : [],
    category: sanitizeCategory(parsed.category),
    engine: `Gemini AI (${model})`
  };
}

async function translateWithMyMemory(koreanText) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(koreanText)}&langpair=ko|en`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('무료 번역 서버에 연결하지 못했어요.');
  const json = await res.json();
  const translated = (json?.responseData?.translatedText || '').trim();
  if (!translated) throw new Error('번역 결과를 가져오지 못했어요.');

  return {
    korean: koreanText,
    english: translated,
    koreanPronunciation: '',
    phonetic: '설정에서 무료 Gemini API 키를 연결하면 쉬운 한글 발음과 원어민 회화 팁도 함께 나와요!',
    literalMeaning: '기본 무료 번역으로 변환된 문장이에요. 아래 [🔊 영어 발음 듣기]로 바로 들어보세요.',
    keyWords: [],
    alternatives: [],
    category: '인사/일상',
    engine: '기본 무료 번역'
  };
}

export async function checkServerGeminiReady() {
  try {
    const res = await fetch('/api/translate', {
      method: 'GET',
      cache: 'no-store'
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data && data.ready);
  } catch {
    return false;
  }
}

async function translateViaServer(koreanText, model = 'gemini-2.5-flash') {
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: koreanText, model })
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    // ignore
  }
  if (!res.ok) {
    throw new Error(data?.error || `서버 번역 오류 (${res.status})`);
  }
  return data;
}

export async function translateKoreanToEnglish(koreanText, settings, { serverReady = false } = {}) {
  const text = (koreanText || '').trim();
  if (!text) {
    throw new Error('한국어 문장을 먼저 말씀하거나 입력해 주세요.');
  }

  // 1. 서버(Netlify Function)에 GEMINI_API_KEY가 등록되어 있으면 별도 설정 없이 바로 AI 변환
  if (serverReady) {
    return await translateViaServer(text, settings.model || 'gemini-2.5-flash');
  }

  // 2. 기기 설정에 직접 입력한 Gemini API 키가 있는 경우 (로컬 테스트 등)
  if (settings.apiKey && settings.apiKey.trim()) {
    return await translateWithGemini(text, settings.apiKey.trim(), settings.model || 'gemini-2.5-flash');
  }

  // 3. 키가 없을 때: 내장 실전 회화 사전 매칭 우선
  const builtin = matchBuiltin(text);
  if (builtin) return builtin;

  // 4. 내장 사전에 없는 문장은 무료 공개 번역 API 시도
  return await translateWithMyMemory(text);
}

export async function testGeminiKey(apiKey, model = 'gemini-2.5-flash') {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('API 키를 먼저 입력해 주세요.');
  }
  const res = await translateWithGemini('안녕하세요', apiKey.trim(), model);
  return Boolean(res && res.english);
}
