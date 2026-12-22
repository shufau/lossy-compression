/*
 * drop-art.js：畫上傳區的背景圖案，每一頁的圖案都來自該頁的演算法
 *
 *   照片    DCT 的 64 種紋理（教材 zip-transform.pdf 第 28 頁）
 *   影片    巨集區塊與移動向量
 *   解壓縮  從大方塊逐漸還原成細節
 */

/* 重畫目前看得到的上傳區圖案。 */
function drawAllArt() {
  drawArt("photo-art", drawDctArt);
  drawArt("video-art", drawMotionArt);
  drawArt("photo-unpack-art", drawRestoreArt);
  drawArt("video-unpack-art", drawRestoreArt);
}

/* 準備好 canvas 的大小與顏色，再呼叫 draw 畫圖。 */
function drawArt(canvasId, draw) {
  const canvas = byId(canvasId);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) {
    return; // 這一頁目前沒有顯示
  }
  const density = Math.min(window.devicePixelRatio, 2);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const context = canvas.getContext("2d");
  context.scale(density, density);
  const styles = getComputedStyle(canvas);
  draw(context, width, height, styles.color);
}

/* 每一格是一種紋理：往右水平變化越快，往下垂直變化越快。 */
function drawDctArt(context, width, height, color) {
  const tile = Math.max(width, height) / 8;
  const gap = tile * 0.08;
  const cell = (tile - gap) / 8;
  context.fillStyle = color;
  for (let v = 0; v < 8; v += 1) {
    for (let u = 0; u < 8; u += 1) {
      for (let y = 0; y < 8; y += 1) {
        for (let x = 0; x < 8; x += 1) {
          const value = Math.cos(((2 * x + 1) * u * Math.PI) / 16) *
                        Math.cos(((2 * y + 1) * v * Math.PI) / 16);
          context.globalAlpha = (value + 1) / 2;
          context.fillRect(u * tile + gap / 2 + x * cell, v * tile + gap / 2 + y * cell,
            cell + 0.4, cell + 0.4);
        }
      }
    }
  }
}

/* 每個方塊畫一支箭頭，代表它從前一幀的哪裡移過來。 */
function drawMotionArt(context, width, height, color) {
  const size = Math.max(36, width / 18);
  context.strokeStyle = color;
  context.fillStyle = color;
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      const centerX = x + size / 2;
      const centerY = y + size / 2;
      const angle = Math.sin(centerX / width * 4) * 0.9 + Math.cos(centerY / height * 3) * 0.7;
      const length = size * (0.18 + 0.24 * Math.abs(Math.sin(centerX / 90 + centerY / 130)));
      const tipX = centerX + Math.cos(angle) * length;
      const tipY = centerY + Math.sin(angle) * length;

      context.globalAlpha = 0.28;
      context.lineWidth = 1;
      context.strokeRect(x + 0.5, y + 0.5, size, size);
      context.globalAlpha = 0.95;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(centerX - Math.cos(angle) * length, centerY - Math.sin(angle) * length);
      context.lineTo(tipX, tipY);
      context.stroke();
      context.beginPath();
      context.arc(tipX, tipY, 3.2, 0, Math.PI * 2);
      context.fill();
    }
  }
}

/* 左邊是大方塊，越往右方塊越小。 */
function drawRestoreArt(context, width, height, color) {
  const sizes = [64, 32, 16, 8];
  const bandWidth = width / sizes.length;
  context.fillStyle = color;
  for (let band = 0; band < sizes.length; band += 1) {
    const size = sizes[band];
    const left = band * bandWidth;
    context.save();
    context.beginPath();
    context.rect(left, 0, bandWidth + 1, height);
    context.clip();
    for (let y = 0; y < height; y += size) {
      for (let x = Math.floor(left / size) * size; x < left + bandWidth; x += size) {
        const u = (x + size / 2) / width;
        const v = (y + size / 2) / height;
        const wave = Math.sin(u * 9 + Math.sin(v * 5) * 1.6) * Math.cos(v * 6 - u * 3);
        context.globalAlpha = 0.08 + 0.85 * (wave + 1) / 2;
        context.fillRect(x, y, size, size);
      }
    }
    context.restore();
  }
}
