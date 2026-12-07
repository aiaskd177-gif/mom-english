import {
  loadSettings,
  saveSettings,
  loadPhrases,
  createPhrase,
  updatePhrase,
  deletePhrase,
  buildBackupPayload,
  importBackupPayload
} from './storage.js';
import {
  loadVoices,
  speakText,
  stopSpeaking,
  playPhraseSequence,
  startListening,
  stopListening,
  isSttSupported
} from './speech.js';
import { translateKoreanToEnglish, testGeminiKey, checkServerGeminiReady } from './translator.js';
import { evaluateSpokenEnglish, shuffleArray, buildListeningChoices } from './quiz.js';
import { renderBookHtml, buildPlainText, downloadTxtFile, downloadWordDoc, printBook } from './exporter.js';

// ==================== 앱 상태 ====================
const state = {
  settings: loadSettings(),
  phrases: loadPhrases(),
  serverReady: false,
  serverChecked: false,
  activeTab: 'speak',
  isKoListening: false,
  isQuizListening: false,
  isPlayingAll: false,
  playingPhraseId: null,
  currentResult: null,
  notebookFilter: 'all',
  notebookCategory: 'ALL',
  notebookSearch: '',
  quiz: {
    mode: 'voice', // voice | listening | flashcard
    items: [],
    index: 0,
    results: [],
    answered: false
  },
  bookLayout: 'handbook'
};

// ==================== DOM 헬퍼 ====================
const $ = (id) => document.getElementById(id);
let toastTimer = null;

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ==================== 초기 설정 반영 ====================
function applySettingsToUI() {
  const s = state.settings;
  document.body.classList.remove('font-normal', 'font-large', 'font-xlarge');
  document.body.classList.add(`font-${s.fontSize || 'normal'}`);

  const fontLabels = { normal: '보통', large: '크게', xlarge: '아주 크게' };
  $('font-size-label').textContent = fontLabels[s.fontSize || 'normal'];
  $('header-title').textContent = s.appTitle || '엄마의 영어노트';
  document.title = `${s.appTitle || '엄마의 영어노트'} - 나만의 영어 회화 공부`;

  // 서버 연결 또는 로컬 키가 있으면 배너 완전히 숨김 (서버 확인 전에도 깜빡이지 않게 숨김 유지)
  const aiReady = state.serverReady || Boolean(s.apiKey && s.apiKey.trim());
  $('api-status-banner').classList.toggle('hidden', !state.serverChecked || aiReady);

  const serverStatusEl = $('server-ai-status');
  if (serverStatusEl) {
    serverStatusEl.textContent = state.serverReady
      ? '✅ AI 회화 선생님이 자동 연결되어 있어요. 따로 설정하지 않으셔도 됩니다!'
      : 'ℹ️ 현재 기본 모드예요. 관리자(자녀)가 Netlify 환경변수(GEMINI_API_KEY)를 등록하면 자동 연결돼요.';
  }

  // 책 제목 기본값 반영
  if (!$('book-title-input').dataset.userEdited) {
    $('book-title-input').value = s.bookTitle || '엄마의 나만의 영어 회화 노트';
  }
  if (!$('book-subtitle-input').dataset.userEdited) {
    $('book-subtitle-input').value = s.bookSubtitle || '매일 한 문장씩 쌓아 올린 소중한 기록';
  }
}

function updateNoteCountBadge() {
  $('nav-note-count').textContent = state.phrases.length;
}

function switchTab(tabName) {
  stopListening();
  stopAllPlayback();
  state.activeTab = tabName;

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });

  if (tabName === 'notebook') {
    renderNotebook();
  } else if (tabName === 'book') {
    renderBookPreview();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// ==================== 1. 말하기 (번역) 탭 ====================
function setKoMicUI(listening, statusText) {
  state.isKoListening = listening;
  const btn = $('btn-mic-ko');
  btn.classList.toggle('listening', listening);
  btn.setAttribute('aria-pressed', String(listening));
  $('mic-ko-label').textContent = listening ? '듣고 있어요 (누르면 끝)' : '눌러서 말하기';
  if (statusText !== undefined) {
    $('mic-ko-status').textContent = statusText;
  }
}

function toggleKoMic() {
  if (state.isKoListening) {
    stopListening();
    setKoMicUI(false, '말하기를 마쳤어요. 아래 [영어 회화로 바꾸기]를 눌러보세요.');
    return;
  }

  let captured = '';
  const started = startListening({
    lang: 'ko-KR',
    onStart: () => {
      setKoMicUI(true, '🎙️ 지금 한국어로 편하게 말씀해 주세요...');
    },
    onInterim: (text) => {
      captured = text;
      $('korean-input').value = text;
      $('mic-ko-status').textContent = `"${text}"`;
    },
    onResult: (finalText) => {
      captured = finalText;
      $('korean-input').value = finalText;
    },
    onError: (msg) => {
      setKoMicUI(false, msg);
      showToast(msg);
    },
    onEnd: (finalText) => {
      const text = finalText || captured;
      setKoMicUI(false, text ? '인식 완료! 영어 회화로 바꾸고 있어요...' : '버튼을 누르고 한국어로 말씀하세요');
      if (text && text.trim()) {
        runTranslate(text.trim());
      }
    }
  });

  if (!started && !isSttSupported()) {
    $('mic-ko-status').textContent = '이 브라우저에서는 마이크 인식이 지원되지 않아 아래 입력창에 직접 적어주세요.';
  }
}

async function runTranslate(inputText) {
  const text = (inputText !== undefined ? inputText : $('korean-input').value).trim();
  if (!text) {
    showToast('한국어 문장을 먼저 말씀하거나 입력해 주세요.');
    $('korean-input').focus();
    return;
  }

  $('translate-loading').classList.remove('hidden');
  $('result-card').classList.add('hidden');
  $('btn-translate').disabled = true;

  try {
    const res = await translateKoreanToEnglish(text, state.settings, { serverReady: state.serverReady });
    state.currentResult = res;
    renderTranslationResult(res);
  } catch (err) {
    showToast(err.message || '변환 중 오류가 생겼어요.');
  } finally {
    $('translate-loading').classList.add('hidden');
    $('btn-translate').disabled = false;
  }
}

function renderTranslationResult(res) {
  $('result-category-badge').textContent = res.category || '인사/일상';
  $('result-engine-badge').textContent = res.engine || '회화 변환';
  $('result-korean').textContent = res.korean;
  $('result-english').textContent = res.english;

  const pronEl = $('result-pronunciation');
  if (state.settings.showIpa && res.ipa) {
    pronEl.textContent = res.ipa;
    pronEl.classList.remove('hidden');
  } else {
    pronEl.classList.add('hidden');
  }

  // 팁 영역
  const hasPhonetic = Boolean(res.phonetic);
  const hasMeaning = Boolean(res.literalMeaning);
  const hasKeywords = Array.isArray(res.keyWords) && res.keyWords.length > 0;

  $('result-phonetic-row').classList.toggle('hidden', !hasPhonetic);
  $('result-phonetic').textContent = res.phonetic || '';

  $('result-meaning-row').classList.toggle('hidden', !hasMeaning);
  $('result-meaning').textContent = res.literalMeaning || '';

  $('result-keywords-row').classList.toggle('hidden', !hasKeywords);
  $('result-keywords').textContent = hasKeywords ? res.keyWords.join('  ·  ') : '';

  $('result-tips-box').classList.toggle('hidden', !(hasPhonetic || hasMeaning || hasKeywords));

  // 대안 표현 (듣기 + 개별 저장 버튼)
  const altWrap = $('result-alternatives-wrap');
  const altList = $('result-alternatives');
  if (Array.isArray(res.alternatives) && res.alternatives.length > 0) {
    altList.innerHTML = res.alternatives
      .map((alt, i) => {
        const alreadySaved = state.phrases.some(
          (p) => p.english.toLowerCase() === (alt.english || '').trim().toLowerCase()
        );
        return `
        <div class="alt-item">
          <div class="alt-text">
            <div class="alt-en">${escapeHtml(alt.english)}</div>
            <div class="alt-note">${escapeHtml(alt.note || '')}</div>
          </div>
          <div class="alt-actions">
            <button class="btn btn-outline btn-sm" type="button" data-alt-speak="${i}">🔊 듣기</button>
            <button class="btn ${alreadySaved ? 'btn-ghost' : 'btn-accent'} btn-sm" type="button" data-alt-save="${i}" ${alreadySaved ? 'disabled' : ''}>
              ${alreadySaved ? '✓ 저장됨' : '💾 저장'}
            </button>
          </div>
        </div>`;
      })
      .join('');
    altWrap.classList.remove('hidden');
  } else {
    altWrap.classList.add('hidden');
  }

  $('save-category').value = res.category || '인사/일상';
  $('save-memo').value = '';
  $('btn-save-phrase').textContent = '💾 내 노트에 저장하기';
  $('btn-save-phrase').disabled = false;

  $('result-card').classList.remove('hidden');
  $('result-card').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

let activeTtsLoadCount = 0;

function setTtsLoadingUI(loading, triggerBtn = null) {
  const pill = $('tts-loading-pill');
  if (loading) {
    activeTtsLoadCount++;
    pill.classList.remove('hidden');
    if (triggerBtn && !triggerBtn.dataset.origHtml) {
      triggerBtn.dataset.origHtml = triggerBtn.innerHTML;
      triggerBtn.innerHTML = '<span class="btn-spinner" aria-hidden="true"></span> 불러오는 중...';
      triggerBtn.disabled = true;
    }
  } else {
    activeTtsLoadCount = Math.max(0, activeTtsLoadCount - 1);
    if (activeTtsLoadCount === 0) {
      pill.classList.add('hidden');
    }
    if (triggerBtn && triggerBtn.dataset.origHtml) {
      triggerBtn.innerHTML = triggerBtn.dataset.origHtml;
      delete triggerBtn.dataset.origHtml;
      triggerBtn.disabled = false;
    }
  }
}

function speakEnglish(text, slow = false, triggerBtn = null) {
  if (!text) return;
  const rate = slow ? state.settings.slowRate || 0.72 : state.settings.rate || 0.95;
  speakText(text, {
    lang: 'en-US',
    rate,
    voiceURI: state.settings.voiceURI,
    aiVoice: state.settings.aiVoice || 'Kore',
    useNativeAi: true,
    onLoadingChange: (loading) => setTtsLoadingUI(loading, triggerBtn)
  });
}

function saveAlternativePhrase(index, btnEl) {
  if (!state.currentResult) return;
  const alt = state.currentResult.alternatives?.[index];
  if (!alt || !alt.english) return;

  const dup = state.phrases.some(
    (p) => p.english.toLowerCase() === alt.english.trim().toLowerCase()
  );
  if (dup) {
    showToast('이미 내 노트에 저장되어 있는 표현이에요!');
    if (btnEl) {
      btnEl.textContent = '✓ 저장됨';
      btnEl.disabled = true;
    }
    return;
  }

  const userMemo = $('save-memo').value.trim();
  const combinedMemo = [alt.note, userMemo].filter(Boolean).join(' · ');

  createPhrase({
    korean: state.currentResult.korean,
    english: alt.english.trim(),
    ipa: '',
    phonetic: alt.note || '',
    literalMeaning: state.currentResult.literalMeaning || '',
    keyWords: state.currentResult.keyWords || [],
    alternatives: [],
    category: $('save-category').value || state.currentResult.category || '인사/일상',
    memo: combinedMemo
  });

  state.phrases = loadPhrases();
  updateNoteCountBadge();
  if (btnEl) {
    btnEl.textContent = '✓ 저장됨';
    btnEl.classList.remove('btn-accent');
    btnEl.classList.add('btn-ghost');
    btnEl.disabled = true;
  }
  showToast('비슷한 표현도 내 노트에 저장했어요! 📚');
}

function saveCurrentResult() {
  if (!state.currentResult) return;
  const dup = state.phrases.some(
    (p) => p.english.toLowerCase() === state.currentResult.english.toLowerCase()
  );
  if (dup) {
    showToast('이미 내 노트에 저장되어 있는 문장이에요!');
    return;
  }

  createPhrase({
    ...state.currentResult,
    category: $('save-category').value,
    memo: $('save-memo').value.trim()
  });
  state.phrases = loadPhrases();
  updateNoteCountBadge();
  $('btn-save-phrase').textContent = '✓ 내 노트에 저장했어요!';
  $('btn-save-phrase').disabled = true;
  showToast('내 노트에 저장되었어요! 📚');
}

// ==================== 2. 내 노트 탭 ====================
function getFilteredNotebookPhrases() {
  const q = state.notebookSearch.trim().toLowerCase();
  return state.phrases.filter((p) => {
    if (state.notebookCategory !== 'ALL' && p.category !== state.notebookCategory) return false;
    if (state.notebookFilter === 'favorite' && !p.favorite) return false;
    if (state.notebookFilter === 'mastered' && !p.mastered) return false;
    if (state.notebookFilter === 'unmastered' && p.mastered) return false;
    if (q) {
      const hay = `${p.korean} ${p.english} ${p.koreanPronunciation || ''} ${p.memo || ''} ${p.category || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderNotebook() {
  state.phrases = loadPhrases();
  updateNoteCountBadge();

  // 통계 갱신
  const total = state.phrases.length;
  const mastered = state.phrases.filter((p) => p.mastered).length;
  const favs = state.phrases.filter((p) => p.favorite).length;
  $('stat-total').textContent = total;
  $('stat-mastered').textContent = mastered;
  $('stat-favorites').textContent = favs;

  const list = getFilteredNotebookPhrases();
  const container = $('notebook-list');
  const emptyEl = $('notebook-empty');

  if (!list.length) {
    container.innerHTML = '';
    emptyEl.classList.remove('hidden');
    return;
  }

  emptyEl.classList.add('hidden');
  container.innerHTML = list
    .map((p) => {
      const isPlaying = state.playingPhraseId === p.id;
      const pronHtml =
        state.settings.showIpa && p.ipa
          ? `<div class="phrase-pron">${escapeHtml(p.ipa)}</div>`
          : '';
      const noteText = [p.phonetic, p.memo ? `메모: ${p.memo}` : ''].filter(Boolean).join(' · ');
      const noteHtml = noteText ? `<div class="phrase-meta-note">💡 ${escapeHtml(noteText)}</div>` : '';

      return `
        <article class="phrase-card ${isPlaying ? 'playing-now' : ''}" data-id="${escapeHtml(p.id)}">
          <div class="phrase-card-top">
            <span class="tag-badge">${escapeHtml(p.category || '기타')}</span>
            <div class="phrase-toggles">
              <button class="toggle-chip ${p.favorite ? 'fav-active' : ''}" type="button" data-action="fav">
                ${p.favorite ? '★ 중요' : '☆ 중요'}
              </button>
              <button class="toggle-chip ${p.mastered ? 'master-active' : ''}" type="button" data-action="master">
                ${p.mastered ? '✓ 외움' : '외우기'}
              </button>
            </div>
          </div>
          <div class="phrase-ko">${escapeHtml(p.korean)}</div>
          <div class="phrase-en">${escapeHtml(p.english)}</div>
          ${pronHtml}
          ${noteHtml}
          <div class="phrase-actions">
            <button class="btn btn-tts btn-sm" type="button" data-action="speak">🔊 듣기</button>
            <button class="btn btn-tts-slow btn-sm" type="button" data-action="slow">🐢 천천히</button>
            <div class="phrase-actions-right">
              <button class="btn btn-ghost btn-sm" type="button" data-action="edit">수정</button>
              <button class="btn btn-ghost btn-sm btn-danger-text" type="button" data-action="delete">삭제</button>
            </div>
          </div>
        </article>`;
    })
    .join('');
}

function stopAllPlayback() {
  stopSpeaking();
  state.isPlayingAll = false;
  state.playingPhraseId = null;
  $('btn-play-all').classList.remove('hidden');
  $('btn-stop-all').classList.add('hidden');
  $('playlist-status').textContent = '현재 목록의 문장을 한국어 → 영어 순으로 읽어드려요';
  document.querySelectorAll('.phrase-card.playing-now').forEach((el) => el.classList.remove('playing-now'));
}

function startPlayAll() {
  const list = getFilteredNotebookPhrases();
  if (!list.length) {
    showToast('들을 문장이 없어요.');
    return;
  }
  state.isPlayingAll = true;
  $('btn-play-all').classList.add('hidden');
  $('btn-stop-all').classList.remove('hidden');

  playPhraseSequence(list, state.settings, {
    onItemStart: (item, idx, total) => {
      state.playingPhraseId = item.id;
      $('playlist-status').textContent = `재생 중 (${idx + 1}/${total}): ${item.korean}`;
      document.querySelectorAll('.phrase-card').forEach((el) => {
        const active = el.dataset.id === item.id;
        el.classList.toggle('playing-now', active);
        if (active) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    },
    onFinish: () => {
      stopAllPlayback();
    }
  });
}

// 직접 추가 / 수정 모달
function openEditModal(phrase = null) {
  $('edit-modal-title').textContent = phrase ? '✏️ 문장 수정하기' : '➕ 새 문장 직접 추가';
  $('edit-id').value = phrase ? phrase.id : '';
  $('edit-korean').value = phrase ? phrase.korean : '';
  $('edit-english').value = phrase ? phrase.english : '';
  $('edit-pron').value = phrase ? phrase.ipa || '' : '';
  $('edit-phonetic').value = phrase ? phrase.phonetic || '' : '';
  $('edit-category').value = phrase ? phrase.category || '인사/일상' : '인사/일상';
  $('edit-memo').value = phrase ? phrase.memo || '' : '';
  $('edit-modal').classList.remove('hidden');
}

function saveEditModal() {
  const id = $('edit-id').value;
  const korean = $('edit-korean').value.trim();
  const english = $('edit-english').value.trim();
  if (!korean || !english) {
    showToast('한국어 문장과 영어 문장을 모두 입력해 주세요.');
    return;
  }
  const payload = {
    korean,
    english,
    ipa: $('edit-pron').value.trim(),
    phonetic: $('edit-phonetic').value.trim(),
    category: $('edit-category').value,
    memo: $('edit-memo').value.trim()
  };

  if (id) {
    updatePhrase(id, payload);
    showToast('문장을 수정했어요.');
  } else {
    createPhrase(payload);
    showToast('새 문장을 추가했어요!');
  }

  $('edit-modal').classList.add('hidden');
  renderNotebook();
}

// ==================== 3. 시험보기 (퀴즈) 탭 ====================
function startQuiz() {
  const scope = $('quiz-scope').value;
  const maxCount = Number($('quiz-count').value) || 5;

  let pool = [...state.phrases];
  if (scope === 'unmastered') pool = pool.filter((p) => !p.mastered);
  if (scope === 'favorite') pool = pool.filter((p) => p.favorite);

  if (!pool.length) {
    showToast('선택한 범위에 문장이 없어요. 출제 범위를 ‘전체 문장’으로 바꿔보세요.');
    return;
  }

  if (state.quiz.mode === 'listening' && state.phrases.length < 2) {
    showToast('듣고 뜻 맞히기 시험은 최소 2문장 이상 저장되어 있어야 해요.');
    return;
  }

  state.quiz.items = shuffleArray(pool).slice(0, maxCount);
  state.quiz.index = 0;
  state.quiz.results = [];
  state.quiz.answered = false;

  $('quiz-setup').classList.add('hidden');
  $('quiz-summary').classList.add('hidden');
  $('quiz-stage').classList.remove('hidden');

  renderQuizQuestion();
}

function currentQuizItem() {
  return state.quiz.items[state.quiz.index];
}

function renderQuizQuestion() {
  stopSpeaking();
  stopListening();
  state.quiz.answered = false;

  const item = currentQuizItem();
  const total = state.quiz.items.length;
  const idx = state.quiz.index;

  $('quiz-progress-text').textContent = `${idx + 1} / ${total}`;
  $('quiz-progress-bar').style.width = `${((idx + 1) / total) * 100}%`;

  const modeNames = {
    voice: '🎤 영어로 말하기',
    listening: '👂 듣고 뜻 맞히기',
    flashcard: '🃏 카드 뒤집기'
  };
  $('quiz-mode-badge').textContent = modeNames[state.quiz.mode];

  $('quiz-voice-view').classList.add('hidden');
  $('quiz-listening-view').classList.add('hidden');
  $('quiz-flashcard-view').classList.add('hidden');
  $('quiz-next-wrap').classList.add('hidden');

  if (state.quiz.mode === 'voice') {
    $('quiz-voice-view').classList.remove('hidden');
    $('qv-korean').textContent = item.korean;
    $('qv-hint-text').classList.add('hidden');
    $('qv-feedback').classList.add('hidden');
    $('qv-typing-input').value = '';
    setQuizMicUI(false, '마이크를 누르고 영어로 말씀해 보세요');
  } else if (state.quiz.mode === 'listening') {
    $('quiz-listening-view').classList.remove('hidden');
    $('ql-feedback').classList.add('hidden');
    const choices = buildListeningChoices(item, state.phrases, 4);
    $('ql-options').innerHTML = choices
      .map(
        (c) => `
        <button class="option-choice-btn" type="button" data-choice-id="${escapeHtml(c.id)}">
          ${escapeHtml(c.korean)}
        </button>`
      )
      .join('');
    // 자동 발음 1회 재생
    setTimeout(() => speakEnglish(item.english, false), 220);
  } else {
    $('quiz-flashcard-view').classList.remove('hidden');
    $('qf-korean').textContent = item.korean;
    $('qf-english').textContent = item.english;
    const pron = $('qf-pron');
    if (state.settings.showIpa && item.ipa) {
      pron.textContent = item.ipa;
      pron.classList.remove('hidden');
    } else {
      pron.classList.add('hidden');
    }
    $('qf-answer-area').classList.add('hidden');
    $('btn-qf-reveal').classList.remove('hidden');
    $('qf-judge-row').classList.add('hidden');
  }
}

function setQuizMicUI(listening, statusText) {
  state.isQuizListening = listening;
  const btn = $('btn-quiz-mic');
  btn.classList.toggle('listening', listening);
  btn.setAttribute('aria-pressed', String(listening));
  $('quiz-mic-label').textContent = listening ? '듣고 있어요...' : '눌러서 영어로 말하기';
  if (statusText !== undefined) {
    $('quiz-mic-status').textContent = statusText;
  }
}

function toggleQuizMic() {
  if (state.isQuizListening) {
    stopListening();
    setQuizMicUI(false, '채점하고 있어요...');
    return;
  }

  let spoken = '';
  startListening({
    lang: 'en-US',
    onStart: () => setQuizMicUI(true, '🎤 지금 영어로 천천히 말씀해 보세요!'),
    onInterim: (text) => {
      spoken = text;
      $('quiz-mic-status').textContent = `"${text}"`;
    },
    onResult: (finalText) => {
      spoken = finalText;
    },
    onError: (msg) => {
      setQuizMicUI(false, msg);
      showToast(msg);
    },
    onEnd: (finalText) => {
      const answer = (finalText || spoken).trim();
      setQuizMicUI(false, answer ? '채점이 완료되었어요!' : '다시 버튼을 누르고 말씀해 보세요');
      if (answer) {
        gradeVoiceAnswer(answer);
      }
    }
  });
}

function gradeVoiceAnswer(spokenText) {
  const item = currentQuizItem();
  const evalRes = evaluateSpokenEnglish(item.english, spokenText);

  const badge = $('qv-score-badge');
  badge.textContent = `${evalRes.score}점`;
  badge.classList.remove('mid', 'low');
  if (evalRes.score < 60) badge.classList.add('low');
  else if (evalRes.score < 85) badge.classList.add('mid');

  $('qv-praise').textContent = evalRes.praise;
  $('qv-spoken').textContent = `"${spokenText}"`;
  $('qv-word-diff').innerHTML = evalRes.wordResults
    .map((w) => `<span class="${w.hit ? 'w-hit' : 'w-miss'}">${escapeHtml(w.token)}</span>`)
    .join(' ');

  const pronEl = $('qv-answer-pron');
  if (state.settings.showIpa && item.ipa) {
    pronEl.textContent = item.ipa;
    pronEl.classList.remove('hidden');
  } else {
    pronEl.classList.add('hidden');
  }

  $('qv-feedback').classList.remove('hidden');
  recordQuizResult(item, evalRes.passed, `${evalRes.score}점`);
  showNextQuizButton();
}

function handleListeningChoice(choiceId, btnEl) {
  if (state.quiz.answered) return;
  const item = currentQuizItem();
  const isCorrect = choiceId === item.id;

  document.querySelectorAll('.option-choice-btn').forEach((b) => {
    b.disabled = true;
    if (b.dataset.choiceId === item.id) b.classList.add('correct');
  });
  if (!isCorrect) btnEl.classList.add('wrong');

  $('ql-result-msg').textContent = isCorrect ? '🎉 정답이에요! 잘 들으셨어요!' : '아쉬워요! 정답 문장을 확인해 보세요.';
  $('ql-english-reveal').textContent = item.english;
  const pronEl = $('ql-pron-reveal');
  if (state.settings.showIpa && item.ipa) {
    pronEl.textContent = item.ipa;
    pronEl.classList.remove('hidden');
  } else {
    pronEl.classList.add('hidden');
  }
  $('ql-feedback').classList.remove('hidden');

  recordQuizResult(item, isCorrect, isCorrect ? '정답' : '오답');
  showNextQuizButton();
}

function recordQuizResult(item, passed, detail) {
  const existingIdx = state.quiz.results.findIndex((r) => r.item.id === item.id);
  const entry = { item, passed, detail };
  if (existingIdx >= 0) {
    state.quiz.results[existingIdx] = entry;
  } else {
    state.quiz.results.push(entry);
  }
  state.quiz.answered = true;
}

function showNextQuizButton() {
  const isLast = state.quiz.index >= state.quiz.items.length - 1;
  $('btn-quiz-next').textContent = isLast ? '🏁 시험 결과 보기' : '다음 문제로 →';
  $('quiz-next-wrap').classList.remove('hidden');
}

function advanceQuiz() {
  if (state.quiz.index < state.quiz.items.length - 1) {
    state.quiz.index++;
    renderQuizQuestion();
  } else {
    showQuizSummary();
  }
}

function showQuizSummary() {
  stopSpeaking();
  stopListening();
  $('quiz-stage').classList.add('hidden');
  $('quiz-summary').classList.remove('hidden');

  const total = state.quiz.results.length;
  const passedCount = state.quiz.results.filter((r) => r.passed).length;
  $('quiz-summary-score').textContent = `${total}문제 중 ${passedCount}문제 성공!`;

  let msg = '꾸준히 연습하시는 모습이 정말 멋져요!';
  if (passedCount === total && total > 0) {
    msg = '와, 전부 다 맞추셨어요! 정말 대단해요 👏';
  } else if (passedCount >= total / 2) {
    msg = '아주 잘하셨어요! 헷갈린 문장만 한 번 더 들어보세요.';
  }
  $('quiz-summary-msg').textContent = msg;

  $('quiz-review-list').innerHTML = state.quiz.results
    .map(
      (r, i) => `
      <div class="review-item ${r.passed ? 'ok' : 'retry'}">
        <div>
          <div style="font-size:0.85rem;color:#666;">${escapeHtml(r.item.korean)}</div>
          <div style="font-weight:800;color:#1F4E5F;">${escapeHtml(r.item.english)}</div>
          <div style="font-size:0.8rem;color:${r.passed ? '#2A7B57' : '#D96B43'};font-weight:700;">
            ${r.passed ? '✓ 성공' : '↺ 복습 추천'} (${escapeHtml(r.detail)})
          </div>
        </div>
        <button class="btn btn-outline btn-sm" type="button" data-review-speak="${i}">🔊 듣기</button>
      </div>`
    )
    .join('');
}

// ==================== 4. 책 만들기 탭 ====================
function getBookPhrasesAndOptions() {
  const filter = $('book-filter-select').value;
  const cat = $('book-category-select').value;

  const list = state.phrases.filter((p) => {
    if (cat !== 'ALL' && p.category !== cat) return false;
    if (filter === 'favorite' && !p.favorite) return false;
    if (filter === 'unmastered' && p.mastered) return false;
    return true;
  });

  const options = {
    title: $('book-title-input').value.trim() || '엄마의 나만의 영어 회화 노트',
    subtitle: $('book-subtitle-input').value.trim(),
    layout: state.bookLayout,
    includePron: $('opt-include-pron').checked,
    includeTips: $('opt-include-tips').checked,
    includeCheck: $('opt-include-check').checked
  };

  return { list, options };
}

function renderBookPreview() {
  state.phrases = loadPhrases();
  const { list, options } = getBookPhrasesAndOptions();
  $('book-count-label').textContent = list.length;
  $('book-preview-container').innerHTML = renderBookHtml(list, options);
}

// ==================== 5. 설정 모달 & 백업 ====================
function populateVoiceSelect(voices) {
  const select = $('setting-voice');
  const current = state.settings.voiceURI || '';
  select.innerHTML = `<option value="">자동 선택 (가장 자연스러운 영어 목소리)</option>`;
  voices.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    if (v.voiceURI === current) opt.selected = true;
    select.appendChild(opt);
  });
}

function openSettingsModal() {
  const s = state.settings;
  $('setting-api-key').value = s.apiKey || '';
  $('setting-model').value = s.model || 'gemini-2.5-flash';
  $('setting-ai-voice').value = s.aiVoice || 'Kore';
  $('setting-rate').value = s.rate || 0.95;
  $('rate-val').textContent = s.rate || 0.95;
  $('setting-slow-rate').value = s.slowRate || 0.72;
  $('slow-rate-val').textContent = s.slowRate || 0.72;
  $('setting-show-pron').checked = Boolean(s.showIpa);
  $('setting-app-title').value = s.appTitle || '엄마의 영어노트';
  $('api-test-result').textContent = '';
  populateVoiceSelect(loadVoices());
  $('settings-modal').classList.remove('hidden');
}

function saveSettingsFromModal() {
  state.settings = saveSettings({
    apiKey: $('setting-api-key').value.trim(),
    model: $('setting-model').value,
    aiVoice: $('setting-ai-voice').value,
    voiceURI: $('setting-voice').value,
    rate: Number($('setting-rate').value),
    slowRate: Number($('setting-slow-rate').value),
    showIpa: $('setting-show-pron').checked,
    appTitle: $('setting-app-title').value.trim() || '엄마의 영어노트'
  });
  applySettingsToUI();
  if (state.activeTab === 'notebook') renderNotebook();
  $('settings-modal').classList.add('hidden');
  showToast('설정을 저장했어요!');
}

async function handleTestApiKey() {
  const key = $('setting-api-key').value.trim();
  const model = $('setting-model').value;
  const resultEl = $('api-test-result');
  resultEl.textContent = '연결 확인 중...';

  try {
    await testGeminiKey(key, model);
    state.settings = saveSettings({ apiKey: key, model });
    applySettingsToUI();
    resultEl.textContent = '✅ 연결 성공! 이제 Gemini AI 회화를 바로 쓸 수 있어요.';
    showToast('Gemini AI 연결 성공!');
  } catch (err) {
    resultEl.textContent = `❌ ${err.message}`;
  }
}

function handleExportBackup() {
  const payload = buildBackupPayload();
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  a.href = url;
  a.download = `엄마의_영어노트_백업_${ymd}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 250);
  showToast('백업 파일(.json)을 저장했어요! 카톡이나 메일로 PC에 보내세요.');
}

function handleImportBackup(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const { added, total } = importBackupPayload(String(reader.result || ''));
      state.phrases = loadPhrases();
      updateNoteCountBadge();
      if (state.activeTab === 'notebook') renderNotebook();
      if (state.activeTab === 'book') renderBookPreview();
      showToast(`불러오기 완료! 새 문장 ${added}개 추가 (총 ${total}문장)`);
    } catch (err) {
      showToast(err.message || '백업 파일을 읽지 못했어요.');
    }
  };
  reader.readAsText(file, 'utf-8');
}

// ==================== 이벤트 바인딩 ====================
function bindEvents() {
  // 탭 전환
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 글자 크기 토글
  $('btn-font-size').addEventListener('click', () => {
    const order = ['normal', 'large', 'xlarge'];
    const next = order[(order.indexOf(state.settings.fontSize || 'normal') + 1) % order.length];
    state.settings = saveSettings({ fontSize: next });
    applySettingsToUI();
    const names = { normal: '보통 글씨', large: '큰 글씨', xlarge: '아주 큰 글씨' };
    showToast(`${names[next]}로 바꿨어요.`);
  });

  // 설정 모달
  $('btn-open-settings').addEventListener('click', openSettingsModal);
  $('btn-banner-settings').addEventListener('click', openSettingsModal);
  $('btn-close-settings').addEventListener('click', () => $('settings-modal').classList.add('hidden'));
  $('btn-save-settings').addEventListener('click', saveSettingsFromModal);
  $('btn-test-api').addEventListener('click', handleTestApiKey);
  $('setting-rate').addEventListener('input', (e) => ($('rate-val').textContent = e.target.value));
  $('setting-slow-rate').addEventListener('input', (e) => ($('slow-rate-val').textContent = e.target.value));
  $('btn-backup-export').addEventListener('click', handleExportBackup);
  $('input-backup-import').addEventListener('change', (e) => {
    handleImportBackup(e.target.files?.[0]);
    e.target.value = '';
  });

  // 말하기 탭
  $('btn-mic-ko').addEventListener('click', toggleKoMic);
  $('btn-translate').addEventListener('click', () => runTranslate());
  $('btn-clear-input').addEventListener('click', () => {
    $('korean-input').value = '';
    $('korean-input').focus();
  });
  $('korean-input').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') runTranslate();
  });

  document.querySelectorAll('.chip-btn').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('korean-input').value = chip.dataset.sample;
      runTranslate(chip.dataset.sample);
    });
  });

  $('btn-speak-normal').addEventListener('click', (e) => {
    if (state.currentResult) speakEnglish(state.currentResult.english, false, e.currentTarget);
  });
  $('btn-speak-slow').addEventListener('click', (e) => {
    if (state.currentResult) speakEnglish(state.currentResult.english, true, e.currentTarget);
  });
  $('result-alternatives').addEventListener('click', (e) => {
    const speakBtn = e.target.closest('[data-alt-speak]');
    if (speakBtn && state.currentResult) {
      const alt = state.currentResult.alternatives?.[Number(speakBtn.dataset.altSpeak)];
      if (alt) speakEnglish(alt.english, false, speakBtn);
      return;
    }
    const saveBtn = e.target.closest('[data-alt-save]');
    if (saveBtn && state.currentResult) {
      saveAlternativePhrase(Number(saveBtn.dataset.altSave), saveBtn);
    }
  });
  $('btn-save-phrase').addEventListener('click', saveCurrentResult);

  // 내 노트 탭
  $('btn-go-speak').addEventListener('click', () => switchTab('speak'));
  $('btn-play-all').addEventListener('click', startPlayAll);
  $('btn-stop-all').addEventListener('click', stopAllPlayback);
  $('btn-add-manual').addEventListener('click', () => openEditModal(null));
  $('btn-close-edit').addEventListener('click', () => $('edit-modal').classList.add('hidden'));
  $('btn-save-edit').addEventListener('click', saveEditModal);

  $('notebook-search').addEventListener('input', (e) => {
    state.notebookSearch = e.target.value;
    renderNotebook();
  });
  $('notebook-category-filter').addEventListener('change', (e) => {
    state.notebookCategory = e.target.value;
    renderNotebook();
  });
  document.querySelectorAll('.filter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
      pill.classList.add('active');
      state.notebookFilter = pill.dataset.filter;
      renderNotebook();
    });
  });

  $('notebook-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    const card = e.target.closest('.phrase-card');
    if (!btn || !card) return;
    const id = card.dataset.id;
    const item = state.phrases.find((p) => p.id === id);
    if (!item) return;

    const action = btn.dataset.action;
    if (action === 'speak') {
      speakEnglish(item.english, false, btn);
    } else if (action === 'slow') {
      speakEnglish(item.english, true, btn);
    } else if (action === 'fav') {
      updatePhrase(id, { favorite: !item.favorite });
      renderNotebook();
    } else if (action === 'master') {
      updatePhrase(id, { mastered: !item.mastered });
      renderNotebook();
    } else if (action === 'edit') {
      openEditModal(item);
    } else if (action === 'delete') {
      if (confirm(`"${item.korean}" 문장을 삭제할까요?`)) {
        deletePhrase(id);
        renderNotebook();
        showToast('문장을 삭제했어요.');
      }
    }
  });

  // 시험보기 탭
  document.querySelectorAll('.quiz-mode-card').forEach((card) => {
    card.addEventListener('click', () => {
      document.querySelectorAll('.quiz-mode-card').forEach((c) => c.classList.remove('active'));
      card.classList.add('active');
      state.quiz.mode = card.dataset.mode;
    });
  });

  $('btn-start-quiz').addEventListener('click', startQuiz);
  $('btn-quit-quiz').addEventListener('click', () => {
    stopSpeaking();
    stopListening();
    $('quiz-stage').classList.add('hidden');
    $('quiz-setup').classList.remove('hidden');
  });
  $('btn-quiz-mic').addEventListener('click', toggleQuizMic);

  $('btn-qv-hint').addEventListener('click', () => {
    const item = currentQuizItem();
    if (!item) return;
    const words = item.english.split(/\s+/);
    const hint = words.slice(0, Math.min(2, words.length)).join(' ') + ' ...';
    $('qv-hint-text').textContent = `💡 힌트: "${hint}"`;
    $('qv-hint-text').classList.remove('hidden');
  });
  $('btn-qv-peek-audio').addEventListener('click', (e) => {
    const item = currentQuizItem();
    if (item) speakEnglish(item.english, true, e.currentTarget);
  });
  $('btn-qv-typing-check').addEventListener('click', () => {
    const val = $('qv-typing-input').value.trim();
    if (!val) {
      showToast('영어 문장을 입력해 주세요.');
      return;
    }
    gradeVoiceAnswer(val);
  });
  $('qv-typing-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') $('btn-qv-typing-check').click();
  });
  $('btn-qv-listen').addEventListener('click', (e) => {
    const item = currentQuizItem();
    if (item) speakEnglish(item.english, false, e.currentTarget);
  });
  $('btn-qv-listen-slow').addEventListener('click', (e) => {
    const item = currentQuizItem();
    if (item) speakEnglish(item.english, true, e.currentTarget);
  });
  $('btn-qv-retry').addEventListener('click', () => {
    $('qv-feedback').classList.add('hidden');
    toggleQuizMic();
  });

  // 듣기 시험
  $('btn-ql-play').addEventListener('click', (e) => {
    const item = currentQuizItem();
    if (item) speakEnglish(item.english, false, e.currentTarget);
  });
  $('btn-ql-slow').addEventListener('click', (e) => {
    const item = currentQuizItem();
    if (item) speakEnglish(item.english, true, e.currentTarget);
  });
  $('ql-options').addEventListener('click', (e) => {
    const btn = e.target.closest('.option-choice-btn');
    if (btn) handleListeningChoice(btn.dataset.choiceId, btn);
  });

  // 플래시카드
  $('btn-qf-reveal').addEventListener('click', () => {
    const item = currentQuizItem();
    $('qf-answer-area').classList.remove('hidden');
    $('btn-qf-reveal').classList.add('hidden');
    $('qf-judge-row').classList.remove('hidden');
    if (item) speakEnglish(item.english, false);
  });
  $('btn-qf-play').addEventListener('click', (e) => {
    const item = currentQuizItem();
    if (item) speakEnglish(item.english, false, e.currentTarget);
  });
  $('btn-qf-slow').addEventListener('click', (e) => {
    const item = currentQuizItem();
    if (item) speakEnglish(item.english, true, e.currentTarget);
  });
  $('btn-qf-know').addEventListener('click', () => {
    const item = currentQuizItem();
    if (item) {
      updatePhrase(item.id, { mastered: true });
      state.phrases = loadPhrases();
      recordQuizResult(item, true, '외웠어요');
    }
    advanceQuiz();
  });
  $('btn-qf-again').addEventListener('click', () => {
    const item = currentQuizItem();
    if (item) {
      updatePhrase(item.id, { mastered: false });
      state.phrases = loadPhrases();
      recordQuizResult(item, false, '다시 보기');
    }
    advanceQuiz();
  });

  $('btn-quiz-next').addEventListener('click', advanceQuiz);
  $('btn-quiz-restart').addEventListener('click', startQuiz);
  $('btn-quiz-back').addEventListener('click', () => {
    $('quiz-summary').classList.add('hidden');
    $('quiz-setup').classList.remove('hidden');
  });
  $('quiz-review-list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-review-speak]');
    if (!btn) return;
    const entry = state.quiz.results[Number(btn.dataset.reviewSpeak)];
    if (entry) speakEnglish(entry.item.english, false, btn);
  });

  // 책 만들기 탭
  $('book-title-input').addEventListener('input', (e) => {
    e.target.dataset.userEdited = '1';
    saveSettings({ bookTitle: e.target.value });
    renderBookPreview();
  });
  $('book-subtitle-input').addEventListener('input', (e) => {
    e.target.dataset.userEdited = '1';
    saveSettings({ bookSubtitle: e.target.value });
    renderBookPreview();
  });
  ['book-filter-select', 'book-category-select', 'opt-include-pron', 'opt-include-tips', 'opt-include-check'].forEach(
    (id) => {
      $(id).addEventListener('change', renderBookPreview);
    }
  );
  document.querySelectorAll('.layout-option').forEach((opt) => {
    opt.addEventListener('click', () => {
      document.querySelectorAll('.layout-option').forEach((o) => o.classList.remove('active'));
      opt.classList.add('active');
      state.bookLayout = opt.dataset.layout;
      renderBookPreview();
    });
  });

  $('btn-export-print').addEventListener('click', () => {
    const { list, options } = getBookPhrasesAndOptions();
    if (!list.length) return showToast('인쇄할 문장이 없어요.');
    printBook(list, options, $('print-sheet'));
  });
  $('btn-export-word').addEventListener('click', () => {
    const { list, options } = getBookPhrasesAndOptions();
    if (!list.length) return showToast('저장할 문장이 없어요.');
    downloadWordDoc(list, options);
    showToast('WORD(.doc) 파일을 저장했어요! 워드나 한컴오피스에서 바로 열려요.');
  });
  $('btn-export-txt').addEventListener('click', () => {
    const { list, options } = getBookPhrasesAndOptions();
    if (!list.length) return showToast('저장할 문장이 없어요.');
    downloadTxtFile(list, options);
    showToast('TXT 파일을 저장했어요!');
  });
  $('btn-export-copy').addEventListener('click', async () => {
    const { list, options } = getBookPhrasesAndOptions();
    if (!list.length) return showToast('복사할 문장이 없어요.');
    const text = buildPlainText(list, options);
    try {
      await navigator.clipboard.writeText(text);
      showToast('전체 내용을 복사했어요! 카카오톡 등에 붙여넣기 해보세요.');
    } catch {
      showToast('복사에 실패했어요. TXT 저장을 이용해 주세요.');
    }
  });

  // 모달 바깥 클릭 시 닫기
  [$('settings-modal'), $('edit-modal')].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });
}

// ==================== 초기화 ====================
function init() {
  applySettingsToUI();
  updateNoteCountBadge();
  bindEvents();
  loadVoices((voices) => populateVoiceSelect(voices));

  // 서버(Netlify Function) AI 자동 연결 상태 확인
  checkServerGeminiReady().then((ready) => {
    state.serverReady = ready;
    state.serverChecked = true;
    applySettingsToUI();
  });

  // Service Worker 등록 (PWA 오프라인 지원)
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // 로컬 테스트 환경에서 실패해도 앱 동작에는 영향 없음
    });
  }
}

init();
