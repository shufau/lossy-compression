/*
 * h264-motion-guess.js：用鄰居的移動方向猜測移動向量
 *
 * 對照教材 zip-video.pdf 第 36 頁（Motion vector prediction）。
 * 編碼器與解碼器用同樣的規則猜，檔案裡只要存「和猜測差多少」。
 */

/*
 * 相鄰區塊通常往同一個方向移動，所以先用左、上、右上三個鄰居的中位數來猜，
 * 檔案裡只存「實際向量 - 猜測向量」。回傳 { x, y }。
 */
function h264GuessMotion(picture, mbX, mbY) {
  const columns = picture.mbColumns;
  const index = mbY * columns + mbX;
  const a = h264MotionNeighbor(picture, index - 1, mbX > 0);       // 左
  const b = h264MotionNeighbor(picture, index - columns, mbY > 0); // 上
  let c = h264MotionNeighbor(picture, index - columns + 1, mbY > 0 && mbX < columns - 1); // 右上
  if (!c.exists) {
    c = h264MotionNeighbor(picture, index - columns - 1, mbY > 0 && mbX > 0); // 改用左上
  }

  if (!b.exists && !c.exists && a.exists) {
    return { x: a.x, y: a.y };
  }
  // 只有一個鄰居使用動態補償時，直接用它的向量
  const movingCount = a.moving + b.moving + c.moving;
  if (movingCount === 1) {
    if (a.moving === 1) {
      return { x: a.x, y: a.y };
    }
    if (b.moving === 1) {
      return { x: b.x, y: b.y };
    }
    return { x: c.x, y: c.y };
  }
  return { x: h264Median(a.x, b.x, c.x), y: h264Median(a.y, b.y, c.y) };
}

/* 讀出一個鄰居的移動向量。moving 是 1 代表它使用動態補償。 */
function h264MotionNeighbor(picture, index, exists) {
  const neighbor = { exists: exists, moving: 0, x: 0, y: 0 };
  if (exists && !h264IsIntra(picture.mbTypes[index])) {
    neighbor.moving = 1;
    neighbor.x = picture.motionX[index];
    neighbor.y = picture.motionY[index];
  }
  return neighbor;
}

/* 三個數字的中位數。 */
function h264Median(a, b, c) {
  return a + b + c - Math.min(a, b, c) - Math.max(a, b, c);
}

/* SKIP 區塊完全不存向量，由編碼端和解碼端用同樣規則推出來。 */
function h264SkipMotion(picture, mbX, mbY) {
  const index = mbY * picture.mbColumns + mbX;
  const a = h264MotionNeighbor(picture, index - 1, mbX > 0);
  const b = h264MotionNeighbor(picture, index - picture.mbColumns, mbY > 0);
  const aIsStill = a.moving === 1 && a.x === 0 && a.y === 0;
  const bIsStill = b.moving === 1 && b.x === 0 && b.y === 0;
  if (!a.exists || !b.exists || aIsStill || bIsStill) {
    return { x: 0, y: 0 };
  }
  return h264GuessMotion(picture, mbX, mbY);
}
