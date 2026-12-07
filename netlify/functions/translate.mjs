// Netlify Serverless Function: 브라우저에 API 키를 노출하지 않고 Gemini 회화 변환 수행
// Netlify 대시보드 > Site configuration > Environment variables 에 GEMINI_API_KEY 등록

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

function sanitizeCategory(cat) {
  return VALID_CATEGORIES.includes(cat) ? cat : '인사/일상';
}

async function callGemini(koreanText, apiKey, model) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const prompt = `당신은 한국의 어머니(초급~중급 성인 학습자)를 따뜻하고 쉽게 가르치는 영어 회화 선생님입니다.
사용자가 한국어로 말한 아래 문장을 원어민이 실제 일상 회화에서 가장 자연스럽게 쓰는 영어 문장으로 바꿔 주세요.
어렵고 딱딱한 번역투 대신, 입에 잘 붙는 실전 구어체로 작성해 주세요.

한국어 문장: "${koreanText}"

반드시 아래 JSON 형식으로만 답하세요:
{
  "english": "가장 자연스러운 실전 회화 영어 문장 1개",
  "koreanPronunciation": "영어를 읽기 편하도록 자연스러운 한글 발음 표기 (예: 익스큐즈 미, 쿠쥬...)",
  "phonetic": "어머니가 따라 읽기 좋은 발음·강세 팁 1문장 (따뜻한 존댓말)",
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.4,
        responseMimeType: 'application/json'
      }
    })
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
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned);

  return {
    korean: koreanText,
    english: (parsed.english || '').trim(),
    koreanPronunciation: (parsed.koreanPronunciation || '').trim(),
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
  const defaultModel = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();

  // 상태 확인용 GET 요청: 키 값은 절대 반환하지 않고 준비 여부만 반환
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

  const primaryModel = body.model || defaultModel;
  const fallbackModel = primaryModel === 'gemini-2.5-flash' ? 'gemini-2.0-flash' : 'gemini-2.5-flash';

  try {
    const result = await callGemini(koreanText, apiKey, primaryModel);
    return {
      statusCode: 200,
      headers: JSON_HEADERS,
      body: JSON.stringify(result)
    };
  } catch (err) {
    // 1차 모델 일시 오류 시 예비 모델로 1회 자동 폴백
    if (err.status === 404 || err.status === 429 || err.status >= 500) {
      try {
        const result = await callGemini(koreanText, apiKey, fallbackModel);
        return {
          statusCode: 200,
          headers: JSON_HEADERS,
          body: JSON.stringify(result)
        };
      } catch (err2) {
        return {
          statusCode: err2.status || 500,
          headers: JSON_HEADERS,
          body: JSON.stringify({ error: '잠시 AI 응답이 늦어지고 있어요. 10초 뒤에 다시 눌러주세요.' })
        };
      }
    }
    return {
      statusCode: err.status || 500,
      headers: JSON_HEADERS,
      body: JSON.stringify({ error: err.message || '번역 중 오류가 발생했어요.' })
    };
  }
}
