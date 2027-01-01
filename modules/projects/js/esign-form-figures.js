/** 已簽表單的附圖：逐張核對雜湊，畫面與列印只用核對過的那份內容。 */

async function sha256Hex(buf) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** @returns {Promise<string>} 與雜湊相符時回傳 blob 網址，否則空字串 */
export async function verifiedFigureUrl(src, sha256) {
  try {
    const res = await fetch(src);
    if (!res.ok) return '';
    const buf = await res.arrayBuffer();
    if ((await sha256Hex(buf)) !== sha256) return '';
    return URL.createObjectURL(new Blob([buf], { type: res.headers.get('content-type') || 'image/webp' }));
  } catch (e) {
    return '';
  }
}

/** @returns {Promise<number>} 讀不到或與簽署時不同的張數 */
export async function lockFigures(root) {
  const results = await Promise.all(
    Array.from(root.querySelectorAll('img[data-sha256]')).map(async (img) => {
      const url = await verifiedFigureUrl(img.src, img.dataset.sha256);
      if (url) {
        img.src = url;
        return true;
      }
      const note = document.createElement('p');
      note.className = 'figure-missing';
      note.textContent = '附圖讀不到，或和簽署時不同，因此不顯示。';
      img.replaceWith(note);
      return false;
    })
  );
  return results.filter((ok) => !ok).length;
}
