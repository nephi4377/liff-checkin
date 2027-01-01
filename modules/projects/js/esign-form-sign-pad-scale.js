/**
 * 筆畫以「未縮放座標」保存；畫布變窄或變矮時，回傳能把全部筆畫放進畫布的縮放比（最大 1）。
 * 高度也要算：縮小狀態下補簽的筆畫，換回未縮放座標後可能超出畫布高度。
 */
export function signPadScale(strokes, width, height) {
  let maxX = 0;
  let maxY = 0;
  strokes.forEach((pts) =>
    pts.forEach((p) => {
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }),
  );
  return Math.min(1, maxX ? width / maxX : 1, maxY ? height / maxY : 1);
}
