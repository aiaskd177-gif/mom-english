// Netlify Serverless Function: 브라우저에 API 키를 노출하지 않고 고품질 AI 영어 회화 변환 수행
// 서로 다른 계열의 고품질 AI 모델(Gemini Flash / Flash-Lite / Pro / Gemma 3)을
// 라운드별 병렬 경주(Promise.any)로 호출해, 한 모델이 503 혼잡이어도 2~4초 안에 고품질 응답을 반환합니다.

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

let cachedModelPool = null;
let cachedPoolTime = 0;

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

async function discoverModelPool(apiKey) {
  if (cachedModelPool && Date.now() - cachedPoolTime < 10 * 60 * 1000) {
    return cachedModelPool;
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
        !name.includes('computer-use') &&
        !name.includes('thinking') &&
        !name.includes('deep')
    );

  const sortByQuality = (arr) =>
    [...arr].sort((a, b) => {
      const score = (n) => {
        let s = 0;
        if (!n.includes('preview') && !n.includes('exp')) s += 10;
        if (n.includes('latest')) s += 8;
        if (n.includes('27b')) s += 10;
        else if (n.includes('12b')) s += 6;
        return s;
      };
      return score(b) - score(a);
    });

  // 서로 다른 백엔드 풀(Flash / Flash-Lite / Pro / Gemma 3)로 분류해 병렬 라운드에 고르게 배치
  const flash = sortByQuality(names.filter((n) => n.includes('gemini') && n.includes('flash') && !n.includes('lite')));
  const lite = sortByQuality(names.filter((n) => n.includes('gemini') && n.includes('lite')));
  const pro = sortByQuality(names.filter((n) => n.includes('gemini') && n.includes('pro')));
  const gemma = sortByQuality(names.filter((n) => n.includes('gemma-3')));

  const pool = [];
  const buckets = [flash, lite, gemma, pro];
  const maxLen = Math.max(...buckets.map((b) => b.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const bucket of buckets) {
      if (bucket[i]) pool.push(bucket[i]);
    }
  }

  cachedModelPool = [...new Set(pool)];
  cachedPoolTime = Date.now();
  return cachedModelPool;
}

async function callModel(koreanText, apiKey, model, parentSignal, timeoutMs = 9000) {
  const cleanModel = String(model).replace(/^models\//, '');
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const generationConfig = {
    temperature: 0.35,
    maxOutputTokens: 700
  };
  if (cleanModel.includes('gemini')) {
    generationConfig.responseMimeType = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('TIMEOUT')), timeoutMs);
  const onParentAbort = () => controller.abort(new Error('ABORTED'));
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      throw new Error('ABORTED');
    }
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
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
      signal: controller.signal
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
      error.model = cleanModel;
      throw error;
    }

    const data = await response.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const textPart = [...parts].reverse().find((p) => typeof p.text === 'string' && !p.thought) || parts[0];
    const parsed = extractJsonObject(textPart?.text || '');
    if (!parsed || !parsed.english) {
      const err = new Error('Empty english response');
      err.model = cleanModel;
      throw err;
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
      engine: cleanModel.includes('gemma') ? 'Google AI' : 'Gemini AI'
    };
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
  }
}

async function raceModels(koreanText, apiKey, models, timeoutMs = 9000) {
  if (!models.length) {
    throw new Error('No models to race');
  }
  const raceController = new AbortController();
  const tasks = models.map((m) =>
    callModel(koreanText, apiKey, m, raceController.signal, timeoutMs).then((res) => {
      raceController.abort(); // 1등 응답 도착 즉시 나머지 요청 취소
      return res;
    })
  );
  return await Promise.any(tasks);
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

  const pool = await discoverModelPool(apiKey);
  const allCandidates = [...new Set([envModel, ...pool].filter(Boolean))];

  // 1라운드: 서로 다른 계열 상위 3개 모델 동시 경주 (예: Flash + Flash-Lite + Gemma 3)
  const round1 = allCandidates.slice(0, 3);
  // 2라운드: 예비 상위 3개 모델 동시 경주
  const round2 = allCandidates.slice(3, 6);

  const errorSummary = [];

  for (const [idx, group] of [round1, round2].entries()) {
    if (!group.length) continue;
    try {
      const result = await raceModels(koreanText, apiKey, group, idx === 0 ? 9500 : 10500);
      return {
        statusCode: 200,
        headers: JSON_HEADERS,
        body: JSON.stringify(result)
      };
    } catch (aggErr) {
      const errs = aggErr?.errors || [aggErr];
      for (const e of errs) {
        const code = e?.status || e?.message || 'ERR';
        if (e?.model) errorSummary.push(`${e.model}:${code}`);
        if (e?.status === 401 || e?.status === 403) {
          return {
            statusCode: e.status,
            headers: JSON_HEADERS,
            body: JSON.stringify({ error: 'API 키 권한을 확인해 주세요.' })
          };
        }
      }
      console.error(`[translate] round ${idx + 1} failed:`, errorSummary.join(', '));
    }
  }

  return {
    statusCode: 503,
    headers: JSON_HEADERS,
    body: JSON.stringify({
      error: '지금 AI 선생님이 잠시 바빠요. 3초 뒤에 [영어 회화로 바꾸기]를 한 번 더 눌러주세요!'
    })
  };
}
