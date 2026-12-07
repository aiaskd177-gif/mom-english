// Netlify Serverless Function: Gemini Native Audio TTS (진짜 원어민 영어 발음 생성)
// 반환된 16-bit PCM(L16)에 44바이트 WAV 헤더를 붙여 모든 모바일/PC 브라우저에서 즉시 재생되는 audio/wav를 제공합니다.

const ALLOWED_VOICES = ['Kore', 'Aoede', 'Puck', 'Charon', 'Zephyr', 'Fenrir'];

let cachedTtsModels = null;
let cachedTtsTime = 0;
let cachedWorkingTtsModel = null;

function buildWavBuffer(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRate(mimeType) {
  const match = String(mimeType || '').match(/rate=(\d+)/i);
  return match ? Number(match[1]) : 24000;
}

async function discoverTtsModels(apiKey) {
  if (cachedTtsModels && Date.now() - cachedTtsTime < 10 * 60 * 1000) {
    return cachedTtsModels;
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
    .filter((name) => name.includes('tts'));

  // flash-tts 우선
  names.sort((a, b) => {
    const score = (n) => {
      let s = 0;
      if (n.includes('flash')) s += 20;
      if (n.includes('lite')) s += 5;
      if (!n.includes('pro')) s += 5;
      return s;
    };
    return score(b) - score(a);
  });

  cachedTtsModels = names;
  cachedTtsTime = Date.now();
  return names;
}

async function generateAudio(text, apiKey, model, voiceName) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: `Read the following English sentence naturally and clearly in standard American English pronunciation. Output only the spoken sentence:\n${text}`
            }
          ]
        }
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName
            }
          }
        }
      }
    }),
    signal: AbortSignal.timeout(12000)
  });

  if (!response.ok) {
    let detail = '';
    try {
      const err = await response.json();
      detail = err?.error?.message || '';
    } catch {
      // ignore
    }
    const err = new Error(detail || `TTS HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }

  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p?.inlineData?.data);
  if (!audioPart) {
    throw new Error('오디오 데이터가 응답에 포함되지 않았습니다.');
  }

  const mimeType = audioPart.inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000';
  const rawBuf = Buffer.from(audioPart.inlineData.data, 'base64');

  if (mimeType.toLowerCase().includes('pcm') || mimeType.toLowerCase().includes('l16')) {
    const rate = parseSampleRate(mimeType);
    return {
      contentType: 'audio/wav',
      buffer: buildWavBuffer(rawBuf, rate)
    };
  }

  return {
    contentType: mimeType,
    buffer: rawBuf
  };
}

export async function handler(event) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return {
      statusCode: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ error: 'API 키가 설정되지 않았습니다.' })
    };
  }

  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ ready: true })
    };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 400, body: 'Invalid JSON' };
  }

  const text = String(body.text || '').trim().slice(0, 300);
  if (!text) {
    return { statusCode: 400, body: 'Text is required' };
  }

  const voiceName = ALLOWED_VOICES.includes(body.voiceName) ? body.voiceName : 'Kore';
  const discovered = await discoverTtsModels(apiKey);
  const candidates = [
    ...new Set([
      cachedWorkingTtsModel,
      ...discovered,
      'gemini-2.5-flash-preview-tts',
      'gemini-2.5-pro-preview-tts'
    ].filter(Boolean))
  ].slice(0, 4);

  const logs = [];
  let lastErr = null;
  for (const model of candidates) {
    try {
      const audio = await generateAudio(text, apiKey, model, voiceName);
      cachedWorkingTtsModel = model;
      return {
        statusCode: 200,
        headers: {
          'Content-Type': audio.contentType,
          'Cache-Control': 'public, max-age=86400'
        },
        body: audio.buffer.toString('base64'),
        isBase64Encoded: true
      };
    } catch (err) {
      lastErr = err;
      logs.push(`${model}:${err.status || err.name}`);
      console.error(`[tts] ${model} failed:`, err.message);
      if (err.status === 401 || err.status === 403) break;
    }
  }

  return {
    statusCode: lastErr?.status || 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      error: `원어민 음성 생성 실패 [${logs.join(', ')}]: ${(lastErr?.message || '').slice(0, 120)}`
    })
  };
}
