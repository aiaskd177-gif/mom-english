// Netlify Serverless Function: 브라우저에 API 키를 노출하지 않고 Gemini 회화 변환 수행
// 3중 무중단 안전망:
// 1) 활성 Gemini 모델 순차 폴백 (503/429 시 즉시 다음 모델 전환)
// 2) 예비 Google Gemma 모델 자동 전환 (같은 API 키 사용, 혼잡 적음)
// 3) 모든 AI 일시 과부하 시 무료 번역 자동 폴백 (어머니 화면에 503 에러가 뜨지 않게 보장)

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

반드시 아래 순수 JSON 객체 하나만 답하세요 (마크다운 설명 없이 JSON만):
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
}

function extractJsonObject(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const jsonSlice = firstBrace !== -1 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  return JSON.parse(jsonSlice);
}

async function discoverAvailableModels(apiKey) {
  if (cachedModelList && Date.now() - cachedListTime < 10 * 60 * 1000) {
    return cachedModelList;
  }

  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
    method: 'GET',
    headers: { 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(4500)
  });
  if (!res.ok) return [];
  const data = await res.json();
  const models = Array.isArray(data.models) ? data.models : [];

  const names = models
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
    .map((m) => String(m.name || '').replace(/^models\//, ''))
    .filter(
      (name) =>
        (name.includes('gemini') || name.includes('gemma-3')) &&
        !name.includes('embedding') &&
        !name.includes('tts') &&
        !name.includes('image') &&
        !name.includes('robotics') &&
        !name.includes('computer-use')
    );

  names.sort((a, b) => {
    const score = (n) => {
      let s = 0;
      if (n.includes('gemini')) s += 40;
      if (n.includes('flash') && !n.includes('lite')) s += 30;
      else if (n.includes('flash-lite')) s += 24;
      else if (n.includes('pro')) s += 15;
      else if (n.includes('gemma-3-27b')) s += 12;
      else if (n.includes('gemma-3-12b')) s += 10;
      if (!n.includes('preview') && !n.includes('exp')) s += 8;
      if (n.includes('latest')) s += 6;
      if (n.includes('thinking') || n.includes('deep')) s -= 15;
      return s;
    };
    return score(b) - score(a);
  });

  const geminiNonLite = names.filter((n) => n.includes('gemini') && !n.includes('lite'));
  const geminiLite = names.filter((n) => n.includes('gemini') && n.includes('lite'));
  const gemma = names.filter((n) => n.includes('gemma'));

  const mixed = [];
  const maxLen = Math.max(geminiNonLite.length, geminiLite.length);
  for (let i = 0; i < maxLen; i++) {
    if (geminiNonLite[i]) mixed.push(geminiNonLite[i]);
    if (geminiLite[i]) mixed.push(geminiLite[i]);
  }
  mixed.push(...gemma);

  cachedModelList = mixed;
  cachedListTime = Date.now();
  return mixed;
}

async function callModel(koreanText, apiKey, model) {
  const cleanModel = String(model).replace(/^models\//, '');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const generationConfig = {
    temperature: 0.35,
    maxOutputTokens: 700
  };
  // Gemma 모델은 responseMimeType: application/json을 지원하지 않을 수 있어 Gemini에만 설정
  if (cleanModel.includes('gemini')) {
    generationConfig.responseMimeType = 'application/json';
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: buildPrompt(koreanText) }] }],
      generationConfig
    }),
    signal: AbortSignal.timeout(6500)
  });

  if (!response.ok) {
    let detail = '';
    try {
      const err = await response.json();
      detail = err?.error?.message || '';
    } catch {
      // ignore
    }
    const error = new Error(detail || `HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const textPart = [...parts].reverse().find((p) => typeof p.text === 'string' && !p.thought) || parts[0];
  const parsed = extractJsonObject(textPart?.text || '');
  if (!parsed || !parsed.english) {
    throw new Error('Empty english response');
  }

  return {
    korean: koreanText,
    english: String(parsed.english || '').trim(),
    ipa: String(parsed.ipa || '').trim(),
    phonetic: String(parsed.phonetic || '').trim(),
    literalMeaning: String(parsed.literalMeaning || '').trim(),
    keyWords: Array.isArray(parsed.keyWords) ? parsed.keyWords.slice(0, 4) : [],
    alternatives: Array.isArray(parsed.alternatives) ? parsed.alternatives.slice(0, 2) : [],
    category: sanitizeCategory(parsed.category),
    engine: cleanModel.includes('gemma') ? 'Google AI (예비)' : 'Gemini AI'
  };
}

async function fallbackFreeTranslate(koreanText) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(koreanText)}&langpair=ko|en`;
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Fallback HTTP ${res.status}`);
  const json = await res.json();
  const translated = String(json?.responseData?.translatedText || '').trim();
  if (!translated) throw new Error('Empty fallback translation');

  return {
    korean: koreanText,
    english: translated,
    ipa: '',
    phonetic: '지금 AI 서버가 잠시 혼잡해 기본 번역으로 먼저 보여드렸어요. 원어민 발음 듣기와 저장은 그대로 이용하실 수 있어요.',
    literalMeaning: '잠시 뒤 다시 변환 버튼을 누르시면 더 풍부한 회화 설명과 비슷한 표현도 함께 받으실 수 있어요.',
    keyWords: [],
    alternatives: [],
    category: '인사/일상',
    engine: '기본 번역 (AI 혼잡 자동 전환)'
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
  const candidates = [...new Set([cachedWorkingModel, envModel, ...discovered].filter(Boolean))].slice(0, 8);

  const logs = [];
  let lastErr = null;

  for (const model of candidates) {
    if (Date.now() - startTime > 20000) break;
    try {
      const result = await callModel(koreanText, apiKey, model);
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

  // 모든 AI 모델이 일시적 혼잡(503/429/타임아웃)일 때 에러 대신 무중단 무료 번역 자동 폴백
  if (!lastErr || (lastErr.status !== 401 && lastErr.status !== 403)) {
    try {
      const fallbackResult = await fallbackFreeTranslate(koreanText);
      return {
        statusCode: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify(fallbackResult)
      };
    } catch (fbErr) {
      console.error('[translate] fallback failed:', fbErr.message);
    }
  }

  const status = lastErr?.status || 503;
  return {
    statusCode: status,
    headers: JSON_HEADERS,
    body: JSON.stringify({
      error: `잠시 연결이 혼잡해요 (${status}). 5초 뒤에 다시 한 번 눌러주세요.`
    })
  };
}
