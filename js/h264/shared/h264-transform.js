/*
 * h264-transform.js：H.264 第 2 步，整數版 DCT
 *
 * JPEG 用小數計算餘弦，不同裝置可能差一點點；影片每一幀都參考前一幀，
 * 小誤差會越滾越大。所以 H.264 改用只有整數加減與位移的 4x4 DCT，
 * 保證每台裝置算出來的結果完全相同。
 */

/* ---------- 4x4 整數 DCT ---------- */

/* 正向 4x4 整數 DCT。block 是 16 個殘差，直接改寫成係數。 */
function h264ForwardTransform(block) {
  // 先處理每一列，再處理每一行，兩次的算法一樣
  for (let i = 0; i < 4; i += 1) {
    h264ForwardLine(block, i * 4, 1);
  }
  for (let i = 0; i < 4; i += 1) {
    h264ForwardLine(block, i, 4);
  }
}

/* 處理 4 個數字。step 是 1 代表一列，是 4 代表一行。 */
function h264ForwardLine(block, start, step) {
  const a = block[start];
  const b = block[start + step];
  const c = block[start + step * 2];
  const d = block[start + step * 3];
  const outerSum = a + d;
  const innerSum = b + c;
  const outerDifference = a - d;
  const innerDifference = b - c;
  block[start] = outerSum + innerSum;
  block[start + step] = 2 * outerDifference + innerDifference;
  block[start + step * 2] = outerSum - innerSum;
  block[start + step * 3] = outerDifference - 2 * innerDifference;
}

/* 反向 4x4 整數 DCT，結果是還原的殘差。 */
function h264InverseTransform(block) {
  for (let i = 0; i < 4; i += 1) {
    h264InverseLine(block, i * 4, 1);
  }
  for (let i = 0; i < 4; i += 1) {
    h264InverseLine(block, i, 4);
  }
  for (let i = 0; i < 16; i += 1) {
    block[i] = (block[i] + 32) >> 6; // 除以 64 並四捨五入
  }
}

/* h264ForwardLine 的反向。 */
function h264InverseLine(block, start, step) {
  const a = block[start];
  const b = block[start + step];
  const c = block[start + step * 2];
  const d = block[start + step * 3];
  const e = a + c;
  const f = a - c;
  const g = (b >> 1) - d;
  const h = b + (d >> 1);
  block[start] = e + h;
  block[start + step] = f + g;
  block[start + step * 2] = f - g;
  block[start + step * 3] = e - h;
}

/* ---------- Hadamard：把各小塊的 DC 再轉換一次 ---------- */

/*
 * Hadamard 轉換：只有加減的 4x4 轉換。
 * INTRA16 模式下，16 個小塊的平均值彼此仍然很像，
 * 所以把 16 個 DC 收集起來再轉換一次，進一步集中能量。
 */
function h264Hadamard4x4(block) {
  for (let i = 0; i < 4; i += 1) {
    h264HadamardLine(block, i * 4, 1);
  }
  for (let i = 0; i < 4; i += 1) {
    h264HadamardLine(block, i, 4);
  }
}

/* 處理 4 個數字，start、step 的意思和 h264ForwardLine 相同。 */
function h264HadamardLine(block, start, step) {
  const a = block[start];
  const b = block[start + step];
  const c = block[start + step * 2];
  const d = block[start + step * 3];
  block[start] = a + b + c + d;
  block[start + step] = a + b - c - d;
  block[start + step * 2] = a - b - c + d;
  block[start + step * 3] = a - b + c - d;
}

/* 2x2 Hadamard：色度的 4 個 DC 用。 */
function h264Hadamard2x2(values, offset) {
  const a = values[offset];
  const b = values[offset + 1];
  const c = values[offset + 2];
  const d = values[offset + 3];
  values[offset] = a + b + c + d;
  values[offset + 1] = a - b + c - d;
  values[offset + 2] = a + b - c - d;
  values[offset + 3] = a - b - c + d;
}
