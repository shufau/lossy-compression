/*
 * h264-intra16.js：H.264 第 1 步之一，幀內預測：16x16 亮度與 8x8 色度
 *
 * 對照教材 zip-video.pdf 第 29、32 頁。
 * 白話：用「左邊和上面已經解好的像素」猜整塊長什麼樣子，
 * 例如把上面那一排像素往下拉。適合平坦的區域。
 * 切成 4x4 小塊的預測在 h264-intra4.js。
 *
 * 這裡的函式把預測結果寫進 output，不會修改畫面本身。
 */

/* ---------- 亮度 16x16：4 種模式 ---------- */

/*
 * 模式：0 垂直，上排往下拉；1 水平，左排往右拉；2 DC，取平均；3 平面，斜坡。
 * 需要的鄰居都存在，這種模式才能使用。
 */
function h264CanUseIntra16Mode(mode, mbX, mbY) {
  if (mode === 0) {
    return mbY > 0;
  }
  if (mode === 1) {
    return mbX > 0;
  }
  if (mode === 3) {
    return mbX > 0 && mbY > 0;
  }
  return true; // DC 隨時可用
}

/* 做出 16x16 亮度的預測。 */
function h264PredictIntra16(plane, stride, mbX, mbY, mode, output) {
  h264PredictSquare(plane, stride, mbX, mbY, 16, mode, output);
}

/* ---------- 色度 8x8：4 種模式 ---------- */

/*
 * 色度 8x8 也有同樣 4 種模式，只是標準給的編號不同：
 * 0 DC、1 水平、2 垂直、3 平面。
 */
function h264CanUseChromaMode(mode, mbX, mbY) {
  if (mode === 0) {
    return true;
  }
  if (mode === 1) {
    return mbX > 0;
  }
  if (mode === 2) {
    return mbY > 0;
  }
  return mbX > 0 && mbY > 0;
}

/* 做出 8x8 色度的預測，U 與 V 分別呼叫一次。 */
function h264PredictIntraChroma(plane, stride, mbX, mbY, mode, output) {
  if (mode === 0) {
    h264PredictChromaDc(plane, stride, mbX, mbY, output);
  } else if (mode === 1) {
    h264PredictSquare(plane, stride, mbX, mbY, 8, 1, output);
  } else if (mode === 2) {
    h264PredictSquare(plane, stride, mbX, mbY, 8, 0, output);
  } else {
    h264PredictSquare(plane, stride, mbX, mbY, 8, 3, output);
  }
}

/* 色度的 DC 模式比較特別：8x8 裡的四個 4x4 小塊各自取平均。 */
function h264PredictChromaDc(plane, stride, mbX, mbY, output) {
  const left = mbX * 8;
  const top = mbY * 8;
  for (let block = 0; block < 4; block += 1) {
    const offsetX = (block % 2) * 4;
    const offsetY = Math.floor(block / 2) * 4;
    let useLeft = mbX > 0;
    let useTop = mbY > 0;
    if (block === 1 && useTop) {
      useLeft = false; // 右上小塊離左邊太遠，優先只看上面
    }
    if (block === 2 && useLeft) {
      useTop = false;  // 左下小塊離上面太遠，優先只看左邊
    }

    let sum = 0;
    let count = 0;
    for (let i = 0; i < 4; i += 1) {
      if (useTop) {
        sum += plane[(top - 1) * stride + left + offsetX + i];
        count += 1;
      }
      if (useLeft) {
        sum += plane[(top + offsetY + i) * stride + left - 1];
        count += 1;
      }
    }
    let average = 128;
    if (count > 0) {
      average = Math.floor((sum + count / 2) / count);
    }
    for (let y = 0; y < 4; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        output[(offsetY + y) * 8 + offsetX + x] = average;
      }
    }
  }
}

/* ---------- 亮度與色度共用 ---------- */

/* 16x16 與 8x8 共用的垂直、水平、DC、平面預測。 */
function h264PredictSquare(plane, stride, mbX, mbY, size, mode, output) {
  const left = mbX * size;
  const top = mbY * size;
  const above = (top - 1) * stride + left; // 上面那一排的起點

  if (mode === 0) {
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        output[y * size + x] = plane[above + x];
      }
    }
  } else if (mode === 1) {
    for (let y = 0; y < size; y += 1) {
      const value = plane[(top + y) * stride + left - 1];
      for (let x = 0; x < size; x += 1) {
        output[y * size + x] = value;
      }
    }
  } else if (mode === 2) {
    const average = h264AverageOfNeighbors(plane, stride, left, top, size, mbX > 0, mbY > 0);
    output.fill(average, 0, size * size);
  } else {
    h264PredictPlane(plane, stride, left, top, size, output);
  }
}

/* 左邊與上面鄰居的平均。兩邊都沒有時用中間值 128。 */
function h264AverageOfNeighbors(plane, stride, left, top, size, hasLeft, hasTop) {
  let sum = 0;
  let count = 0;
  if (hasTop) {
    for (let x = 0; x < size; x += 1) {
      sum += plane[(top - 1) * stride + left + x];
    }
    count += size;
  }
  if (hasLeft) {
    for (let y = 0; y < size; y += 1) {
      sum += plane[(top + y) * stride + left - 1];
    }
    count += size;
  }
  if (count === 0) {
    return 128;
  }
  return Math.floor((sum + count / 2) / count);
}

/* 平面預測：估計水平與垂直方向的斜率，做出漸層。 */
function h264PredictPlane(plane, stride, left, top, size, output) {
  const half = size / 2;
  const above = (top - 1) * stride + left;
  let horizontalSum = 0;
  let verticalSum = 0;
  for (let i = 0; i < half; i += 1) {
    horizontalSum += (i + 1) * (plane[above + half + i] - plane[above + half - 2 - i]);
    verticalSum += (i + 1) * (plane[(top + half + i) * stride + left - 1] -
                              plane[(top + half - 2 - i) * stride + left - 1]);
  }
  let factor = 34; // 8x8 色度
  if (size === 16) {
    factor = 5;    // 16x16 亮度
  }
  const slopeX = (factor * horizontalSum + 32) >> 6;
  const slopeY = (factor * verticalSum + 32) >> 6;
  const base = 16 * (plane[(top + size - 1) * stride + left - 1] + plane[above + size - 1]);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const value = (base + slopeX * (x - half + 1) + slopeY * (y - half + 1) + 16) >> 5;
      output[y * size + x] = h264Clamp(value);
    }
  }
}
