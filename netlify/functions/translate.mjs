// Netlify Serverless Function: 브라우저에 API 키를 노출하지 않고 Gemini 회화 변환 수행
// 현재 계정에 활성화된 최신 Gemini 모델을 자동 탐색·캐싱하고,
// 일시적 혼잡(503/429) 시 다른 정상 모델로 즉시 자동 전환합니다.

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

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

let cachedModelList = null;
let cachedListTime = 0;
let cachedWorkingModel = null;

function sanitizeCategory(cat) {
  return VALID_CATEGORIES.includes(cat) ? cat : '인사/일상';
}

function buildPrompt(koreanText) {
  return `당신은 한국의 어머니(초급~중급 성인 학습자)를 따뜻하고 쉽게 가르치는 영어 회화 선생님입니다.
사용자가 한국어로 말한 아래 문장을 원어민이 실제 일상 회화에서 가장 자연스럽게 쓰는 영어 문장으로 바꿔 주세요.
어렵고 딱딱한 번역투 대신, 입에 잘 붙는 실전 구어체로 작성해 주세요.

한국어 문장: "${koreanText}"

반드시 아래 JSON 형식으로만 답하세요:
{
  "english": "가장 자연스러운 실전 회화 영어 문장 1개",
  "ipa": "원어민 미국 영어 발음 기호 (예: /wʌt ʃʊd wi hæv fɔːr ˈdɪnər təˈnaɪt/)",
  "phonetic": "한글로 소리 적지 말고, 원어민처럼 자연스럽게 말하는 연음·강세·억양 팁 1문장 (따뜻한 존댓말)",
  "literalMeaning": "문장 구조나 직역 뉘앙스를 쉽게 풀어쓴 한 줄 설명",
  "keyWords": ["핵심단어1 (한글뜻)", "핵심단어2 (한글뜻)"],
  "alternatives": [
    {"english": "비슷한 다른 영어 표현 1", "note": "언제 쓰면 좋은지 짧은 한글 설명"},
    {"english": "더 짧거나 공손한 영어 표현 2", "note": "언제 쓰면 좋은지 짧은 한글 설명"}
  ],
  "category": "다음 중 정확히 하나 선택: 인사/일상, 여행/공항, 식당/카페, 쇼핑/결제, 길찾기/교통, 병원/도움, 가족/대화, 기타"
}`;
}

async function discoverAvailableModels(apiKey) {
  // 10분간 모델 목록 캐시
  if (cachedModelList && Date.now() - cachedListTime < 10 * 60 * 1000) {
    return cachedModelList;
  }

  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
    method: 'GET',
    headers: { 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) return [];
  const data = await res.json();
  const models = Array.isArray(data.models) ? data.models : [];

  const names = models
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter(
      (name) =>
        name.includes('gemini') &&
        !name.includes('embedding') &&
        !name.includes('tts') &&
        !name.includes('image') &&
        !name.includes('robotics') &&
        !name.includes('computer-use')
    );

  // 정식 flash 우선 -> flash-lite -> latest -> pro 순으로 다양하게 배치
  names.sort((a, b) => {
    const score = (n) => {
      let s = 0;
      if (n.includes('flash') && !n.includes('lite')) s += 30;
      else if (n.includes('flash-lite')) s += 24;
      else if (n.includes('pro')) s += 15;
      if (!n.includes('preview') && !n.includes('exp')) s += 8;
      if (n.includes('latest')) s += 6;
      if (n.includes('thinking') || n.includes('deep')) s -= 15;
      return s;
    };
    return score(b) - score(a);
  });

  // 같은 계열(lite 등)이 몰려서 동시에 503 나지 않도록 비-lite와 lite를 섞어서 상위 후보 구성
  const nonLite = names.filter((n) => !n.includes('lite'));
  const lite = names.filter((n) => n.includes('lite'));
  const mixed = [];
  const maxLen = Math.max(nonLite.length, lite.length);
  for (let i = 0; i < maxLen; i++) {
    if (nonLite[i]) mixed.push(nonLite[i]);
    if (lite[i]) mixed.push(lite[i]);
  }

  cachedModelList = mixed;
  cachedListTime = Date.now();
  return mixed;
}

async function callGemini(koreanText, apiKey, model) {
  const cleanModel = String(model).replace(/^models\//, '');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: buildPrompt(koreanText) }] }],
      generationConfig: {
        temperature: 0.35,
        maxOutputTokens: 700,
        responseMimeType: 'application/json'
      }
    }),
    signal: AbortSignal.timeout(9000)
  });

  if (!response.ok) {
    let detail = '';
    try {
      const err = await response.json();
      detail = err?.error?.message || '';
    } catch {
      // ignore
    }
    const error = new Error(detail || `Gemini HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  // thinking 파트가 있을 경우 최종 텍스트 파트 선택
  const textPart = [...parts].reverse().find((p) => typeof p.text === 'string' && !p.thought) || parts[0];
  const rawText = textPart?.text || '';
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
    engine: 'Gemini AI'
  };
}

export async function handler(event) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const envModel = (process.env.GEMINI_MODEL || '').trim();

  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify({ ready: Boolean(apiKey) })
    };
  }

  if (event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: JSON_HEADERS,
      body: JSON.stringify({ error: 'Method Not Allowed' })
    };
  }

  if (!apiKey) {
    return {
      statusCode: 503,
      headers: JSON_HEADERS,
      body: JSON.stringify({ error: '서버에 GEMINI_API_KEY 환경변수가 아직 등록되지 않았어요.' })
    };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return {
      statusCode: 400,
      headers: JSON_HEADERS,
      body: JSON.stringify({ error: '요청 형식이 올바르지 않아요.' })
    };
  }

  const koreanText = String(body.text || '').trim().slice(0, 400);
  if (!koreanText) {
    return {
      statusCode: 400,
      headers: JSON_HEADERS,
      body: JSON.stringify({ error: '번역할 한국어 문장이 비어 있어요.' })
    };
  }

  const startTime = Date.now();
  const discovered = await discoverAvailableModels(apiKey);
  const candidates = [...new Set([cachedWorkingModel, envModel, ...discovered].filter(Boolean))].slice(0, 6);

  const logs = [];
  let lastErr = null;

  for (const model of candidates) {
    // 전체 함수 타임아웃(30초) 방지: 22초 경과 시 루프 중단
    if (Date.now() - startTime > 22000) break;
    try {
      const result = await callGemini(koreanText, apiKey, model);
      cachedWorkingModel = model;
      return {
        statusCode: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify(result)
      };
    } catch (err) {
      lastErr = err;
      const code = err.name === 'TimeoutError' ? 'TIMEOUT' : (err.status || err.name);
      logs.push(`${model}:${code}`);
      console.error(`[translate] ${model} failed:`, code, err.message);
      if (err.status === 401 || err.status === 403) {
        break;
      }
    }
  }

  const status = lastErr?.status || 503;
  const detail = (lastErr?.message || '').slice(0, 140);
  return {
    statusCode: status,
    headers: JSON_HEADERS,
    body: JSON.stringify({
      error: `AI 연결 오류 (${status}) [${logs.join(', ')}]${detail ? ': ' + detail : ''}`
    })
  };
}
