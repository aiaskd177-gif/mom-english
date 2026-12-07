// 원어민 AI 음성 합성(Gemini TTS /api/tts) + 브라우저 영어 TTS 폴백 + 음성 인식(STT) 모듈

let cachedVoices = [];
let activeRecognition = null;
let playlistCancelled = false;
let currentAudio = null;

// 문장별 원어민 WAV Blob URL 메모리 캐시 (다시 듣기·천천히 듣기 즉시 재생)
const ttsAudioCache = new Map();

export function isTtsSupported() {
  return typeof window !== 'undefined' && (typeof Audio !== 'undefined' || 'speechSynthesis' in window);
}

export function isSttSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function loadVoices(onUpdate) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const update = () => {
    cachedVoices = window.speechSynthesis.getVoices() || [];
    if (onUpdate) onUpdate(getEnglishVoices());
  };
  update();
  if ('onvoiceschanged' in window.speechSynthesis) {
    window.speechSynthesis.onvoiceschanged = update;
  }
  return getEnglishVoices();
}

export function getEnglishVoices() {
  const voices =
    cachedVoices.length
      ? cachedVoices
      : typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis.getVoices()
        : [];
  return voices
    .filter((v) => v.lang && /^en[-_]/i.test(v.lang))
    .sort((a, b) => {
      const score = (v) => {
        let s = 0;
        if (/^en[-_]us$/i.test(v.lang)) s += 5;
        else if (/^en[-_]gb$/i.test(v.lang)) s += 3;
        if (/natural|online|google us english|samantha|aria|jenny|guy/i.test(v.name)) s += 4;
        return s;
      };
      return score(b) - score(a);
    });
}

function pickVoice(langPrefix, preferredURI) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = cachedVoices.length ? cachedVoices : window.speechSynthesis.getVoices();
  if (preferredURI) {
    const exact = voices.find((v) => v.voiceURI === preferredURI);
    if (exact) return exact;
  }
  if (langPrefix.startsWith('en')) {
    const en = getEnglishVoices();
    return en[0] || null;
  }
  return voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(langPrefix.toLowerCase())) || null;
}

export function stopSpeaking() {
  playlistCancelled = true;
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

async function fetchNativeAudioUrl(text, aiVoice = 'Kore') {
  const cacheKey = `${aiVoice}::${text.trim()}`;
  if (ttsAudioCache.has(cacheKey)) {
    return ttsAudioCache.get(cacheKey);
  }

  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: text.trim(), voiceName: aiVoice })
  });

  const contentType = res.headers.get('content-type') || '';
  if (!res.ok || !contentType.startsWith('audio/')) {
    throw new Error(`Native TTS unavailable (${res.status})`);
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  // 캐시가 너무 커지지 않게 최대 40문장 유지
  if (ttsAudioCache.size >= 40) {
    const firstKey = ttsAudioCache.keys().next().value;
    URL.revokeObjectURL(ttsAudioCache.get(firstKey));
    ttsAudioCache.delete(firstKey);
  }
  ttsAudioCache.set(cacheKey, url);
  return url;
}

function playAudioUrl(url, rate = 1.0) {
  return new Promise((resolve) => {
    const audio = new Audio(url);
    audio.playbackRate = Math.max(0.5, Math.min(1.5, rate));
    if ('preservesPitch' in audio) audio.preservesPitch = true;
    currentAudio = audio;

    audio.onended = () => {
      if (currentAudio === audio) currentAudio = null;
      resolve(true);
    };
    audio.onerror = () => {
      if (currentAudio === audio) currentAudio = null;
      resolve(false);
    };

    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (currentAudio === audio) currentAudio = null;
        resolve(false);
      });
    }
  });
}

function speakWithBrowserTts(text, { lang = 'en-US', rate = 0.95, voiceURI = '' } = {}) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
      resolve(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = lang;
    utter.rate = rate;
    utter.pitch = 1.0;

    const voice = pickVoice(lang.slice(0, 2), lang.startsWith('en') ? voiceURI : '');
    if (voice) utter.voice = voice;

    utter.onend = () => resolve(true);
    utter.onerror = () => resolve(false);

    setTimeout(() => {
      window.speechSynthesis.speak(utter);
    }, 40);
  });
}

export async function speakText(
  text,
  { lang = 'en-US', rate = 0.95, voiceURI = '', aiVoice = 'Kore', useNativeAi = true, onLoadingChange } = {}
) {
  if (!text) return false;

  // 기존 재생 중단 (단, playlistCancelled는 건드리지 않음)
  if (currentAudio) {
    try {
      currentAudio.pause();
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }

  // 영어는 먼저 진짜 원어민 AI 음성(/api/tts) 사용
  if (lang.startsWith('en') && useNativeAi) {
    const cacheKey = `${aiVoice}::${text.trim()}`;
    const needsFetch = !ttsAudioCache.has(cacheKey);
    try {
      if (needsFetch && onLoadingChange) onLoadingChange(true);
      const url = await fetchNativeAudioUrl(text, aiVoice);
      const playbackRate = rate < 0.85 ? rate : 1.0;
      const audioPromise = playAudioUrl(url, playbackRate);
      if (needsFetch && onLoadingChange) onLoadingChange(false);
      const ok = await audioPromise;
      if (ok) return true;
    } catch {
      if (needsFetch && onLoadingChange) onLoadingChange(false);
    }
  }

  // 오프라인이거나 한국어일 때는 브라우저 TTS 사용
  return await speakWithBrowserTts(text, { lang, rate, voiceURI });
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function playPhraseSequence(phrases, settings, { onItemStart, onFinish } = {}) {
  playlistCancelled = false;
  if (!phrases.length) {
    if (onFinish) onFinish();
    return;
  }

  for (let i = 0; i < phrases.length; i++) {
    if (playlistCancelled) break;
    const item = phrases[i];
    if (onItemStart) onItemStart(item, i, phrases.length);

    if (item.korean) {
      await speakText(item.korean, { lang: 'ko-KR', rate: 1.0, useNativeAi: false });
      if (playlistCancelled) break;
      await waitMs(450);
    }

    await speakText(item.english, {
      lang: 'en-US',
      rate: settings.slowRate || 0.72,
      voiceURI: settings.voiceURI,
      aiVoice: settings.aiVoice || 'Kore',
      useNativeAi: true
    });
    if (playlistCancelled) break;
    await waitMs(550);

    await speakText(item.english, {
      lang: 'en-US',
      rate: settings.rate || 0.95,
      voiceURI: settings.voiceURI,
      aiVoice: settings.aiVoice || 'Kore',
      useNativeAi: true
    });
    if (playlistCancelled) break;
    await waitMs(900);
  }

  if (onFinish) onFinish();
}

export function stopListening() {
  if (activeRecognition) {
    try {
      activeRecognition.stop();
    } catch {
      // ignore
    }
    activeRecognition = null;
  }
}

export function startListening({ lang = 'ko-KR', onStart, onInterim, onResult, onError, onEnd } = {}) {
  if (!isSttSupported()) {
    if (onError) {
      onError('이 브라우저에서는 음성 인식이 지원되지 않아요. 크롬(Chrome) 브라우저를 사용하거나 키보드로 입력해 주세요.');
    }
    return false;
  }

  stopSpeaking();
  stopListening();

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const recognition = new SpeechRecognition();
  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = false;
  recognition.maxAlternatives = 3;

  let finalTranscript = '';

  recognition.onstart = () => {
    if (onStart) onStart();
  };

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const piece = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += piece;
      } else {
        interim += piece;
      }
    }
    const combined = (finalTranscript + interim).trim();
    if (onInterim && combined) onInterim(combined);
    if (finalTranscript.trim() && onResult) {
      onResult(finalTranscript.trim());
    }
  };

  recognition.onerror = (event) => {
    const code = event.error;
    let msg = '음성을 잘 듣지 못했어요. 다시 한 번 말씀해 주세요.';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      msg = '마이크 사용 권한이 꺼져 있어요. 주소창 옆 자물쇠/권한에서 마이크를 허용해 주세요.';
    } else if (code === 'no-speech') {
      msg = '목소리가 들리지 않았어요. 버튼을 누르고 조금 더 크게 말씀해 보세요.';
    } else if (code === 'network') {
      msg = '인터넷 연결을 확인한 뒤 다시 말씀해 주세요.';
    } else if (code === 'aborted') {
      msg = '';
    }
    if (msg && onError) onError(msg);
  };

  recognition.onend = () => {
    activeRecognition = null;
    if (onEnd) onEnd(finalTranscript.trim());
  };

  activeRecognition = recognition;
  try {
    recognition.start();
    return true;
  } catch {
    activeRecognition = null;
    if (onError) onError('마이크를 시작하지 못했어요. 잠시 후 다시 눌러주세요.');
    return false;
  }
}
