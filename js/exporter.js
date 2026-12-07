// 나만의 영어 책 / 암기종이 렌더링 및 PDF(인쇄), WORD(.doc), TXT 내보내기

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateKr() {
  const d = new Date();
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function groupByCategory(phrases) {
  const map = new Map();
  for (const p of phrases) {
    const cat = p.category || '기타';
    if (!map.has(cat)) map.set(cat, []);
    map.get(cat).push(p);
  }
  return Array.from(map.entries());
}

export function renderBookHtml(phrases, options) {
  const {
    title = '엄마의 나만의 영어 회화 노트',
    subtitle = '매일 한 문장씩 쌓아 올린 소중한 기록',
    layout = 'handbook', // handbook | foldsheet | largeprint
    includePron = true,
    includeTips = true,
    includeCheck = true
  } = options;

  if (!phrases.length) {
    return `<p style="text-align:center;color:#666;padding:30px 0;">선택한 조건에 해당하는 문장이 없어요. 필터를 ‘전체 문장’으로 바꿔보세요.</p>`;
  }

  const today = formatDateKr();

  if (layout === 'foldsheet') {
    const rows = phrases
      .map((p, idx) => {
        const check = includeCheck ? '☐ ' : '';
        const pronHtml =
          includePron && p.koreanPronunciation
            ? `<div class="handbook-pron">[${escapeHtml(p.koreanPronunciation)}]</div>`
            : '';
        const tipHtml =
          includeTips && (p.phonetic || p.memo)
            ? `<div class="handbook-tip">${escapeHtml(p.memo || p.phonetic)}</div>`
            : '';
        return `
          <tr>
            <td>
              <div><strong>${check}${idx + 1}.</strong> ${escapeHtml(p.korean)}</div>
              <div style="font-size:0.78em;color:#777;margin-top:3px;">${escapeHtml(p.category || '')}</div>
            </td>
            <td>
              <div style="font-weight:800;color:#1F4E5F;">${escapeHtml(p.english)}</div>
              ${pronHtml}
              ${tipHtml}
            </td>
          </tr>`;
      })
      .join('');

    return `
      <div class="book-cover compact-cover">
        <div class="book-cover-kicker">접어서 외우는 나만의 암기 종이</div>
        <div class="book-cover-title">${escapeHtml(title)}</div>
        <div class="book-cover-meta">${escapeHtml(subtitle)} · 총 ${phrases.length}문장 · ${today}</div>
      </div>
      <div class="fold-guide">✂️ 가운데 점선을 따라 반으로 접어 한국어만 보고 영어로 말해 보세요!</div>
      <table class="fold-table">
        <thead>
          <tr>
            <th>한국어 (보고 말하기)</th>
            <th>실전 영어 회화 (정답 확인)</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  if (layout === 'largeprint') {
    const cards = phrases
      .map((p, idx) => {
        const check = includeCheck ? '☐ ' : '';
        const pronHtml =
          includePron && p.koreanPronunciation
            ? `<div class="large-card-pron">발음: ${escapeHtml(p.koreanPronunciation)}</div>`
            : '';
        const tipText = [p.phonetic, p.memo].filter(Boolean).join(' · ');
        const tipHtml =
          includeTips && tipText ? `<div class="handbook-tip" style="font-size:0.95rem;">💡 ${escapeHtml(tipText)}</div>` : '';
        return `
          <div class="large-card-item">
            <div class="large-card-ko">${check}<strong>${idx + 1}.</strong> ${escapeHtml(p.korean)}</div>
            <div class="large-card-en">${escapeHtml(p.english)}</div>
            ${pronHtml}
            ${tipHtml}
          </div>`;
      })
      .join('');

    return `
      <div class="book-cover compact-cover">
        <div class="book-cover-kicker">큰 글씨 영어 복습지</div>
        <div class="book-cover-title">${escapeHtml(title)}</div>
        <div class="book-cover-sub">${escapeHtml(subtitle)}</div>
        <div class="book-cover-meta">총 ${phrases.length}문장 · ${today}</div>
      </div>
      ${cards}
    `;
  }

  // 기본: 나만의 영어 핸드북 (표지 + 카테고리별 챕터)
  const groups = groupByCategory(phrases);
  let num = 1;
  const chaptersHtml = groups
    .map(([cat, items], chapterIdx) => {
      const itemsHtml = items
        .map((p) => {
          const check = includeCheck ? '☐ ' : '';
          const pronHtml =
            includePron && p.koreanPronunciation
              ? `<div class="handbook-pron">🗣️ ${escapeHtml(p.koreanPronunciation)}</div>`
              : '';
          const tipParts = [];
          if (p.phonetic) tipParts.push(p.phonetic);
          if (p.memo) tipParts.push(`메모: ${p.memo}`);
          const tipHtml =
            includeTips && tipParts.length
              ? `<div class="handbook-tip">💡 ${escapeHtml(tipParts.join(' / '))}</div>`
              : '';
          const rowNum = num++;
          return `
            <div class="handbook-item">
              <div class="handbook-head">
                <span class="handbook-num">${check}${String(rowNum).padStart(2, '0')}.</span>
                <span class="handbook-en">${escapeHtml(p.english)}</span>
              </div>
              <div class="handbook-ko">${escapeHtml(p.korean)}</div>
              ${pronHtml}
              ${tipHtml}
            </div>`;
        })
        .join('');

      return `
        <section>
          <h3 class="book-chapter-title">Chapter ${chapterIdx + 1}. ${escapeHtml(cat)} (${items.length}문장)</h3>
          ${itemsHtml}
        </section>`;
    })
    .join('');

  return `
    <div class="book-cover">
      <div class="book-cover-kicker">MY ENGLISH HANDBOOK</div>
      <div class="book-cover-title">${escapeHtml(title)}</div>
      <div class="book-cover-sub">${escapeHtml(subtitle)}</div>
      <div class="book-cover-meta">수록 문장: 총 ${phrases.length}문장 · 만든 날: ${today}</div>
    </div>
    ${chaptersHtml}
  `;
}

export function buildPlainText(phrases, options) {
  const {
    title = '엄마의 나만의 영어 회화 노트',
    subtitle = '매일 한 문장씩 쌓아 올린 소중한 기록',
    includePron = true,
    includeTips = true,
    includeCheck = true
  } = options;

  const lines = [];
  lines.push('==================================================');
  lines.push(`  ${title}`);
  if (subtitle) lines.push(`  ${subtitle}`);
  lines.push(`  수록 문장: 총 ${phrases.length}문장 | 만든 날: ${formatDateKr()}`);
  lines.push('==================================================');
  lines.push('');

  const groups = groupByCategory(phrases);
  let num = 1;
  for (const [cat, items] of groups) {
    lines.push(`[ ${cat} ]`);
    lines.push('--------------------------------------------------');
    for (const p of items) {
      const check = includeCheck ? '[ ] ' : '';
      lines.push(`${check}${num}. ${p.korean}`);
      lines.push(`    -> ${p.english}`);
      if (includePron && p.koreanPronunciation) {
        lines.push(`    발음: ${p.koreanPronunciation}`);
      }
      if (includeTips) {
        if (p.phonetic) lines.push(`    팁: ${p.phonetic}`);
        if (p.memo) lines.push(`    메모: ${p.memo}`);
      }
      lines.push('');
      num++;
    }
  }
  return lines.join('\r\n');
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 300);
}

function safeFileName(title, ext) {
  const base = (title || '엄마의_영어노트').replace(/[\\/:*?"<>|]/g, '').trim() || '엄마의_영어노트';
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `${base}_${ymd}.${ext}`;
}

export function downloadTxtFile(phrases, options) {
  const text = buildPlainText(phrases, options);
  // UTF-8 BOM을 넣어 윈도우 메모장에서도 한글이 깨지지 않게 함
  const blob = new Blob(['\uFEFF' + text], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, safeFileName(options.title, 'txt'));
}

export function downloadWordDoc(phrases, options) {
  const bodyHtml = renderBookHtml(phrases, options);
  const wordDoc = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40" lang="ko">
<head>
<meta charset="UTF-8" />
<title>${escapeHtml(options.title || '엄마의 영어노트')}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: 'Malgun Gothic', '맑은 고딕', sans-serif; color: #1F2428; line-height: 1.6; font-size: 11pt; }
  .book-cover { border: 2px solid #1F4E5F; padding: 24px 18px; text-align: center; margin-bottom: 20px; background: #FAF8F5; }
  .book-cover-kicker { font-size: 9pt; color: #D96B43; font-weight: bold; letter-spacing: 2px; }
  .book-cover-title { font-size: 20pt; font-weight: bold; color: #1F4E5F; margin: 6px 0; }
  .book-cover-sub { font-size: 11pt; color: #555; margin-bottom: 8px; }
  .book-cover-meta { font-size: 9.5pt; color: #666; }
  .book-chapter-title { font-size: 13pt; font-weight: bold; color: #1F4E5F; border-bottom: 2px solid #1F4E5F; padding-bottom: 4px; margin: 18px 0 10px; }
  .handbook-item { border-bottom: 1px solid #DDD; padding: 8px 0; }
  .handbook-num { font-weight: bold; color: #D96B43; }
  .handbook-en { font-size: 13pt; font-weight: bold; color: #111; }
  .handbook-ko { font-size: 10.5pt; color: #333; margin-top: 2px; }
  .handbook-pron { font-size: 9.5pt; color: #9A3F20; font-weight: bold; margin-top: 2px; }
  .handbook-tip { font-size: 9pt; color: #555; margin-top: 2px; }
  .fold-guide { text-align: center; font-size: 9.5pt; color: #666; margin-bottom: 8px; }
  .fold-table { width: 100%; border-collapse: collapse; }
  .fold-table th { background: #1F4E5F; color: #FFF; padding: 8px; text-align: left; }
  .fold-table td { border: 1px solid #CCC; padding: 8px; vertical-align: top; width: 50%; }
  .large-card-item { border: 1.5px solid #99B3BC; padding: 14px; margin-bottom: 12px; }
  .large-card-ko { font-size: 12.5pt; color: #444; margin-bottom: 4px; }
  .large-card-en { font-size: 18pt; font-weight: bold; color: #1F4E5F; margin-bottom: 4px; }
  .large-card-pron { font-size: 12pt; color: #9A3F20; font-weight: bold; }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;

  const blob = new Blob(['\uFEFF' + wordDoc], { type: 'application/msword;charset=utf-8' });
  triggerDownload(blob, safeFileName(options.title, 'doc'));
}

export function printBook(phrases, options, printSheetEl) {
  printSheetEl.innerHTML = renderBookHtml(phrases, options);
  window.print();
}
