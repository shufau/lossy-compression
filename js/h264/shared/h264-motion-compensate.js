/*
 * h264-motion-compensate.js：H.264 第 1 步之三，動態補償：從前一幀取出預測
 *
 * 對照教材 zip-video.pdf 第 8、33 頁。
 * 白話：影片相鄰兩幀很像，所以照著移動向量（MV），
 * 從前一幀把那一塊抄過來當作預測。
 *
 * 移動向量的單位是 1/4 像素，例如 6 代表 1.5 個像素，
 * 落在像素之間的值要用周圍的像素推算。
 * 怎麼找到移動向量在 h264-motion-search.js。
 */

/* ---------- 亮度 ---------- */

// 計算半像素需要往外多拿一圈，所以暫存區是 21 x 21（16 + 左上 2 + 右下 3）
const H264_WINDOW = 21;
const h264LumaWindow = new Int32Array(H264_WINDOW * H264_WINDOW);

const h264Half = {
  first: new Int32Array(256),
  second: new Int32Array(256)
};

/*
 * 從參考畫面取出 16x16 亮度預測。
 * positionX、positionY 是在參考畫面中的位置，單位 1/4 像素。
 */
function h264PredictLuma(reference, positionX, positionY, output) {
  const wholeX = positionX >> 2;
  const wholeY = positionY >> 2;
  const fractionX = positionX & 3;
  const fractionY = positionY & 3;
  h264LoadWindow(reference.y, reference.width, reference.height, wholeX - 2, wholeY - 2);

  // 整數位置：直接照抄
  if (fractionX === 0 && fractionY === 0) {
    h264CopyWhole(0, 0, output);
    return;
  }

  // 其他 15 種小數位置，都是由兩個基本結果取平均而來。
  // 決定要用哪兩個，規則來自標準文件 8.4.2.2.1。
  const first = h264Half.first;
  const second = h264Half.second;
  let needAverage = true;

  if (fractionY === 0) {
    // 只有水平移動
    h264HalfHorizontal(0, first);
    if (fractionX === 2) {
      needAverage = false;
    } else {
      h264CopyWhole(fractionX >> 1, 0, second);
    }
  } else if (fractionX === 0) {
    // 只有垂直移動
    h264HalfVertical(0, first);
    if (fractionY === 2) {
      needAverage = false;
    } else {
      h264CopyWhole(0, fractionY >> 1, second);
    }
  } else if (fractionX === 2) {
    h264HalfCenter(first);
    if (fractionY === 2) {
      needAverage = false;
    } else {
      h264HalfHorizontal(fractionY >> 1, second);
    }
  } else if (fractionY === 2) {
    h264HalfCenter(first);
    h264HalfVertical(fractionX >> 1, second);
  } else {
    // 四個斜角的 1/4 位置
    h264HalfHorizontal(fractionY >> 1, first);
    h264HalfVertical(fractionX >> 1, second);
  }

  for (let i = 0; i < 256; i += 1) {
    if (needAverage) {
      output[i] = (first[i] + second[i] + 1) >> 1;
    } else {
      output[i] = first[i];
    }
  }
}

/* 把參考畫面的 21x21 區域抄到暫存區；超出畫面的地方重複邊緣像素。 */
function h264LoadWindow(plane, width, height, left, top) {
  const window = h264LumaWindow;
  const isInside = left >= 0 && top >= 0 &&
                   left + H264_WINDOW <= width && top + H264_WINDOW <= height;
  for (let y = 0; y < H264_WINDOW; y += 1) {
    if (isInside) {
      const row = (top + y) * width + left;
      for (let x = 0; x < H264_WINDOW; x += 1) {
        window[y * H264_WINDOW + x] = plane[row + x];
      }
    } else {
      const sourceY = Math.max(0, Math.min(height - 1, top + y));
      for (let x = 0; x < H264_WINDOW; x += 1) {
        const sourceX = Math.max(0, Math.min(width - 1, left + x));
        window[y * H264_WINDOW + x] = plane[sourceY * width + sourceX];
      }
    }
  }
}

/* 整數位置：直接照抄暫存區裡的 16x16。 */
function h264CopyWhole(shiftX, shiftY, output) {
  for (let y = 0; y < 16; y += 1) {
    const row = (y + 2 + shiftY) * H264_WINDOW + 2 + shiftX;
    for (let x = 0; x < 16; x += 1) {
      output[y * 16 + x] = h264LumaWindow[row + x];
    }
  }
}

/* 六點濾波器：用左右各 3 個像素推算正中間的半像素。 */
function h264SixTap(values, center, step) {
  return values[center - 2 * step] - 5 * values[center - step] +
         20 * values[center] + 20 * values[center + step] -
         5 * values[center + 2 * step] + values[center + 3 * step];
}

/* 水平方向的半像素。 */
function h264HalfHorizontal(shiftY, output) {
  for (let y = 0; y < 16; y += 1) {
    const row = (y + 2 + shiftY) * H264_WINDOW + 2;
    for (let x = 0; x < 16; x += 1) {
      output[y * 16 + x] = h264Clamp((h264SixTap(h264LumaWindow, row + x, 1) + 16) >> 5);
    }
  }
}

/* 垂直方向的半像素。 */
function h264HalfVertical(shiftX, output) {
  for (let y = 0; y < 16; y += 1) {
    const row = (y + 2) * H264_WINDOW + 2 + shiftX;
    for (let x = 0; x < 16; x += 1) {
      const sum = h264SixTap(h264LumaWindow, row + x, H264_WINDOW);
      output[y * 16 + x] = h264Clamp((sum + 16) >> 5);
    }
  }
}

const h264CenterRows = new Int32Array(16 * H264_WINDOW);

/* 水平、垂直都在半像素：先做水平（保留精度），再做垂直。 */
function h264HalfCenter(output) {
  for (let y = 0; y < H264_WINDOW; y += 1) {
    const row = y * H264_WINDOW + 2;
    for (let x = 0; x < 16; x += 1) {
      h264CenterRows[y * 16 + x] = h264SixTap(h264LumaWindow, row + x, 1);
    }
  }
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const sum = h264SixTap(h264CenterRows, (y + 2) * 16 + x, 16);
      output[y * 16 + x] = h264Clamp((sum + 512) >> 10);
    }
  }
}

/* ---------- 色度 ---------- */

/*
 * 取出 8x8 色度預測。色度長寬只有一半，所以同一個向量變成 1/8 像素單位，
 * 用周圍 4 個像素依距離加權平均。
 */
function h264PredictChroma(plane, width, height, positionX, positionY, output) {
  const wholeX = positionX >> 3;
  const wholeY = positionY >> 3;
  const fractionX = positionX & 7;
  const fractionY = positionY & 7;
  for (let y = 0; y < 8; y += 1) {
    const row0 = Math.max(0, Math.min(height - 1, wholeY + y)) * width;
    const row1 = Math.max(0, Math.min(height - 1, wholeY + y + 1)) * width;
    for (let x = 0; x < 8; x += 1) {
      const x0 = Math.max(0, Math.min(width - 1, wholeX + x));
      const x1 = Math.max(0, Math.min(width - 1, wholeX + x + 1));
      const sum = (8 - fractionX) * (8 - fractionY) * plane[row0 + x0] +
                  fractionX * (8 - fractionY) * plane[row0 + x1] +
                  (8 - fractionX) * fractionY * plane[row1 + x0] +
                  fractionX * fractionY * plane[row1 + x1];
      output[y * 8 + x] = (sum + 32) >> 6;
    }
  }
}
