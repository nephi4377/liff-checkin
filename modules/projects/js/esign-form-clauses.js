/**
 * form_layout: 'clauses' 的畫面（裝修事項說明）：每條可收合、附圖、流程表、底部同意欄。
 */

const FIGURE_BASE = './data/esign-forms/';

export function isClauseLayout(tpl) {
  return !!tpl && tpl.form_layout === 'clauses';
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 範本可能來自後端回應，只收同資料夾下的相對圖檔。 */
export function figureUrl(src) {
  const s = String(src || '');
  if (!/^[a-z0-9-]+\/[a-z0-9-]+\.(webp|jpg|png)$/i.test(s)) return '';
  return FIGURE_BASE + s;
}

function figuresHtml(art, lazy) {
  const figs = (art.figures || [])
    .map((f) => {
      const url = figureUrl(f.src);
      if (!url) return '';
      return (
        '<figure><img src="' + url + '" alt="' + esc(f.caption) + '"' +
        (f.sha256 ? ' data-sha256="' + esc(f.sha256) + '"' : '') +
        (lazy ? ' loading="lazy"' : '') +
        ' /><figcaption>' + esc(f.caption) + '</figcaption></figure>'
      );
    })
    .join('');
  if (!figs) return '';
  const note = art.figure_note ? '<p class="figure-note">' + esc(art.figure_note) + '</p>' : '';
  return '<div class="figures">' + figs + '</div>' + note;
}

/** 六欄表在手機會左右捲，改成一個階段一張卡。 */
function stagesHtml(table) {
  if (!table) return '';
  const cols = table.columns || [];
  return (table.rows || [])
    .map(
      (row) =>
        '<div class="stage"><h4>' + esc(row[0]) + '</h4><dl>' +
        row
          .slice(1)
          .map((cell, i) => '<dt>' + esc(cols[i + 1]) + '</dt><dd>' + esc(cell) + '</dd>')
          .join('') +
        '</dl></div>'
    )
    .join('');
}

function clauseBodyHtml(art, lazy) {
  return (
    '<div class="body">' + esc(art.body) + '</div>' +
    (art.callout ? '<div class="callout">' + esc(art.callout) + '</div>' : '') +
    figuresHtml(art, lazy) +
    stagesHtml(art.table) +
    (art.after ? '<div class="body after">' + esc(art.after) + '</div>' : '')
  );
}

export function buildClausesHtml(tpl) {
  const items = (tpl.articles || [])
    .map(
      (art) =>
        '<details class="clause" data-clause="' + esc(art.no) + '"><summary>' +
        '<span class="no">' + esc(art.no) + '</span><span class="t">' + esc(art.title) + '</span>' +
        (art.draft ? '<span class="draft">草稿</span>' : '') +
        '</summary><div class="clause-body">' +
        (art.draft ? '<p class="draft-note">草稿：本條文字尚未定稿。</p>' : '') +
        clauseBodyHtml(art, true) +
        '</div></details>'
    )
    .join('');
  return (
    '<div class="clause-tools"><span>共 ' + (tpl.articles || []).length + ' 條，點標題展開</span>' +
    '<button type="button" id="btnToggleClauses" class="secondary">全部展開</button></div>' +
    items
  );
}

export function buildAgreementHtml(tpl, values, readOnly) {
  const f = (tpl.fields || []).find((x) => x.type === 'checkbox');
  if (!f) return '';
  return (
    '<p class="closing">' + esc(tpl.closing_statement) + '</p>' +
    '<label class="check agree"><input type="checkbox" data-field-key="' + esc(f.key) + '"' +
    (values[f.key] ? ' checked' : '') + (readOnly ? ' disabled' : '') +
    ' /><span>' + esc(f.label) + '<span class="req">*</span></span></label>'
  );
}

export function buildDateHtml(tpl, values, readOnly) {
  const f = (tpl.fields || []).find((x) => x.type === 'date');
  if (!f) return '';
  return (
    '<label class="field"><span>' + esc(f.label) + '<span class="req">*</span></span>' +
    '<input type="date" data-field-key="' + esc(f.key) + '" value="' + esc(values[f.key]) + '"' +
    (readOnly ? ' disabled' : '') + ' /></label>'
  );
}

export function buildClausesPrintHtml(tpl, answers, sigUrl, signedAt) {
  const a = answers || {};
  const agree = (tpl.fields || []).find((f) => f.type === 'checkbox');
  const sig = String(sigUrl || '');
  return (
    '<h1>' + esc(tpl.title) + '</h1><p class="print-sub">' + esc(tpl.company) + '　' + esc(tpl.subtitle) + '</p>' +
    (tpl.articles || [])
      .map(
        (art) =>
          '<section class="print-clause"><h3>' + esc(art.no) + '. ' + esc(art.title) +
          (art.draft ? '（草稿）' : '') + '</h3>' + clauseBodyHtml(art, false) + '</section>'
      )
      .join('') +
    '<div class="print-sign"><p>' + esc(tpl.closing_statement) + '</p>' +
    (agree ? '<p>' + (a[agree.key] ? '■ ' : '□ ') + esc(agree.label) + '</p>' : '') +
    '<p>' + esc(tpl.closing_block_title) + '：' +
    (sig.indexOf('data:image/') === 0 ? '<img class="sig-img" src="' + esc(sig) + '" alt="簽名" />' : '') +
    '</p><p>日期：' + esc(a.signed_date) + '</p>' +
    (signedAt ? '<p>簽署時間（台北）：' + esc(signedAt) + '</p>' : '') +
    '</div>'
  );
}

export function bindClauseToggle(root) {
  const btn = root.querySelector('#btnToggleClauses');
  if (!btn) return;
  const clauses = Array.from(root.querySelectorAll('details.clause'));
  const sync = () => {
    btn.textContent = clauses.every((d) => d.open) ? '全部收合' : '全部展開';
  };
  btn.addEventListener('click', () => {
    const open = !clauses.every((d) => d.open);
    clauses.forEach((d) => {
      d.open = open;
    });
    sync();
  });
  clauses.forEach((d) => d.addEventListener('toggle', sync));
}
