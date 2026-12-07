// 음성 말하기 채점 및 퀴즈 유틸리티

const CONTRACTIONS = {
  "i'm": 'i am',
  "i'll": 'i will',
  "i've": 'i have',
  "i'd": 'i would',
  "you're": 'you are',
  "you'll": 'you will',
  "you've": 'you have',
  "he's": 'he is',
  "she's": 'she is',
  "it's": 'it is',
  "we're": 'we are',
  "they're": 'they are',
  "that's": 'that is',
  "what's": 'what is',
  "where's": 'where is',
  "there's": 'there is',
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "can't": 'cannot',
  "couldn't": 'could not',
  "wouldn't": 'would not',
  "won't": 'will not',
  "isn't": 'is not',
  "aren't": 'are not',
  "let's": 'let us',
  "gonna": 'going to',
  "wanna": 'want to'
};

function normalizeText(text) {
  let s = (text || '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = s.split(' ').filter(Boolean);
  const expanded = [];
  for (const w of words) {
    if (CONTRACTIONS[w]) {
      expanded.push(...CONTRACTIONS[w].split(' '));
    } else {
      expanded.push(w.replace(/'/g, ''));
    }
  }
  return expanded.filter(Boolean);
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function isWordMatch(targetWord, spokenWord) {
  if (targetWord === spokenWord) return true;
  if (targetWord.length >= 4 && spokenWord.length >= 4) {
    return levenshtein(targetWord, spokenWord) <= 1;
  }
  return false;
}

export function evaluateSpokenEnglish(expectedSentence, spokenSentence) {
  const spokenNorm = normalizeText(spokenSentence);
  const displayTokens = (expectedSentence || '').trim().split(/\s+/).filter(Boolean);

  if (!displayTokens.length) {
    return { score: 0, passed: false, praise: '다시 시도해 보세요.', wordResults: [] };
  }

  const remainingSpoken = [...spokenNorm];
  let matchedUnits = 0;
  let totalUnits = 0;

  const wordResults = displayTokens.map((rawToken) => {
    const unitWords = normalizeText(rawToken);
    if (!unitWords.length) {
      return { token: rawToken, hit: true };
    }
    let tokenHitCount = 0;
    for (const uw of unitWords) {
      totalUnits++;
      const idx = remainingSpoken.findIndex((sw) => isWordMatch(uw, sw));
      if (idx !== -1) {
        remainingSpoken.splice(idx, 1);
        matchedUnits++;
        tokenHitCount++;
      }
    }
    return {
      token: rawToken,
      hit: tokenHitCount === unitWords.length
    };
  });

  const score = totalUnits > 0 ? Math.round((matchedUnits / totalUnits) * 100) : 0;
  const passed = score >= 75;

  let praise = '조금 아쉽지만 괜찮아요! 정답을 듣고 한 번 더 따라 말해 볼까요?';
  if (score === 100) {
    praise = '완벽해요! 원어민처럼 멋지게 말씀하셨어요!';
  } else if (score >= 85) {
    praise = '정말 잘하셨어요! 실전에서도 아주 잘 통할 거예요!';
  } else if (score >= 70) {
    praise = '거의 다 맞았어요! 아주 훌륭해요!';
  } else if (score >= 45) {
    praise = '좋은 시도예요! 주황색 단어만 한 번 더 확인해 볼까요?';
  }

  return {
    score,
    passed,
    praise,
    wordResults
  };
}

export function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function buildListeningChoices(target, allPhrases, maxChoices = 4) {
  const distractors = shuffleArray(
    allPhrases.filter((p) => p.id !== target.id && p.korean !== target.korean)
  ).slice(0, maxChoices - 1);
  return shuffleArray([target, ...distractors]);
}
