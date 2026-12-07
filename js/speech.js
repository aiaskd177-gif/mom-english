// 음성 합성(TTS) 및 음성 인식(STT) 경량 모듈

let cachedVoices = [];
let activeRecognition = null;
let playlistCancelled = false;

export function isTtsSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isSttSupported() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function loadVoices(onUpdate) {
  if (!isTtsSupported()) return [];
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
  const voices = cachedVoices.length ? cachedVoices : (isTtsSupported() ? window.speechSynthesis.getVoices() : []);
  return voices
    .filter((v) => v.lang && v.lang.toLowerCase().startsWith('en'))
    .sort((a, b) => {
      const score = (v) => {
        let s = 0;
        if (v.lang.toLowerCase() === 'en-us') s += 4;
        else if (v.lang.toLowerCase() === 'en-gb') s += 2;
        if (/google|natural|samantha|aria|jenny|zira/i.test(v.name)) s += 3;
        return s;
      };
      return score(b) - score(a);
    });
}

function pickVoice(langPrefix, preferredURI) {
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
  if (isTtsSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakText(text, { lang = 'en-US', rate = 0.95, voiceURI = '' } = {}) {
  return new Promise((resolve) => {
    if (!isTtsSupported() || !text) {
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

    // 일부 구형 안드로이드 크롬에서 cancel 직후 speak 지연 필요
    setTimeout(() => {
      window.speechSynthesis.speak(utter);
    }, 40);
  });
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function playPhraseSequence(phrases, settings, { onItemStart, onFinish } = {}) {
  playlistCancelled = false;
  if (!isTtsSupported() || !phrases.length) {
    if (onFinish) onFinish();
    return;
  }

  for (let i = 0; i < phrases.length; i++) {
    if (playlistCancelled) break;
    const item = phrases[i];
    if (onItemStart) onItemStart(item, i, phrases.length);

    // 1. 한국어 뜻 먼저 읽어주기
    if (item.korean) {
      await speakText(item.korean, { lang: 'ko-KR', rate: 1.0 });
      if (playlistCancelled) break;
      await waitMs(450);
    }
    // 2. 영어 천천히 한 번
    await speakText(item.english, {
      lang: 'en-US',
      rate: settings.slowRate || 0.72,
      voiceURI: settings.voiceURI
    });
    if (playlistCancelled) break;
    await waitMs(550);

    // 3. 영어 보통 속도로 한 번 더
    await speakText(item.english, {
      lang: 'en-US',
      rate: settings.rate || 0.95,
      voiceURI: settings.voiceURI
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
      // 무시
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
