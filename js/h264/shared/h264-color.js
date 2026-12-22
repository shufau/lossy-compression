/*
 * h264-color.js：影片用的色彩轉換
 *
 * 和 JPEG 一樣換成亮度與兩個色差，差別是影片習慣把亮度限制在 16 到 235、
 * 色差限制在 16 到 240（稱為 limited range），係數也因此不同。
 * 顏色長寬各縮小一半（4:2:0）。
 */

/*
 * 把 RGBA 影像寫進 picture 的 y、u、v。
 * 影像不是 16 的倍數時，右邊和下面重複邊緣像素補滿。
 */
function h264RgbaToPicture(rgba, width, height, picture) {
  for (let y = 0; y < picture.height; y += 1) {
    const sourceRow = Math.min(y, height - 1) * width;
    for (let x = 0; x < picture.width; x += 1) {
      const from = (sourceRow + Math.min(x, width - 1)) * 4;
      const value = 16 + 0.256788 * rgba[from] + 0.504129 * rgba[from + 1] +
                    0.097906 * rgba[from + 2];
      picture.y[y * picture.width + x] = Math.round(value);
    }
  }

  const chromaWidth = picture.width / 2;
  const chromaHeight = picture.height / 2;
  for (let y = 0; y < chromaHeight; y += 1) {
    const row0 = Math.min(y * 2, height - 1) * width;
    const row1 = Math.min(y * 2 + 1, height - 1) * width;
    for (let x = 0; x < chromaWidth; x += 1) {
      const x0 = Math.min(x * 2, width - 1);
      const x1 = Math.min(x * 2 + 1, width - 1);
      const a = (row0 + x0) * 4;
      const b = (row0 + x1) * 4;
      const c = (row1 + x0) * 4;
      const d = (row1 + x1) * 4;
      const red = (rgba[a] + rgba[b] + rgba[c] + rgba[d]) / 4;
      const green = (rgba[a + 1] + rgba[b + 1] + rgba[c + 1] + rgba[d + 1]) / 4;
      const blue = (rgba[a + 2] + rgba[b + 2] + rgba[c + 2] + rgba[d + 2]) / 4;
      const at = y * chromaWidth + x;
      picture.u[at] = Math.round(128 - 0.148223 * red - 0.290993 * green + 0.439216 * blue);
      picture.v[at] = Math.round(128 + 0.439216 * red - 0.367788 * green - 0.071427 * blue);
    }
  }
}

/* 把 Y、U、V 轉回 RGBA，播放解壓縮結果時使用。rgba 要是 Uint8ClampedArray。 */
function h264PlanesToRgba(frame, width, height, rgba) {
  const chromaWidth = width / 2;
  for (let y = 0; y < height; y += 1) {
    const chromaRow = (y >> 1) * chromaWidth;
    for (let x = 0; x < width; x += 1) {
      const luma = 1.164384 * (frame.y[y * width + x] - 16);
      const u = frame.u[chromaRow + (x >> 1)] - 128;
      const v = frame.v[chromaRow + (x >> 1)] - 128;
      const to = (y * width + x) * 4;
      rgba[to] = luma + 1.596027 * v;
      rgba[to + 1] = luma - 0.391762 * u - 0.812968 * v;
      rgba[to + 2] = luma + 2.017232 * u;
      rgba[to + 3] = 255;
    }
  }
}
