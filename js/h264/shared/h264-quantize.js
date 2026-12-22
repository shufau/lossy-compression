/*
 * h264-quantize.js：H.264 第 3 步，量化（失真主要發生在這裡）
 *
 * 和 JPEG 一樣是「除以一個數，捨去細節」，除數由 QP（量化參數）決定：
 * QP 每增加 6，除數就變成 2 倍。
 */

/* ---------- 量化 ---------- */

/*
 * 量化一個係數：等於除以量化步階再捨去。
 * 為了避免除法，先乘上預先算好的倍數再右移。
 * rounding 小於一半，會讓接近 0 的係數更容易變成 0，省下更多位元。
 */
function h264QuantizeValue(value, scale, rounding, shift) {
  let level = (Math.abs(value) * scale + rounding) >> shift;
  if (level > 2000) {
    level = 2000; // CAVLC 能表示的範圍有限
  }
  if (value < 0) {
    return -level;
  }
  return level;
}

/*
 * 量化 4x4 方塊，依 Zigzag 順序存進 levels（從 offset 開始）。
 * firstIndex 是 1 時略過 DC，由別的地方另外處理。
 * 回傳非零係數的個數。
 */
function h264QuantizeBlock(block, qp, isIntra, firstIndex, levels, offset) {
  const scales = H264_QUANT_SCALE[qp % 6];
  const shift = 15 + Math.floor(qp / 6);
  let rounding = Math.floor((1 << shift) / 6);
  if (isIntra) {
    rounding = Math.floor((1 << shift) / 3);
  }
  let nonZeroCount = 0;
  for (let k = firstIndex; k < 16; k += 1) {
    const position = H264_ZIGZAG[k];
    const scale = scales[H264_POSITION_CLASS[position]];
    const level = h264QuantizeValue(block[position], scale, rounding, shift);
    levels[offset + k] = level;
    if (level !== 0) {
      nonZeroCount += 1;
    }
  }
  return nonZeroCount;
}

/* 量化 INTRA16 的 16 個 DC（block 用列、行排列）。回傳非零個數。 */
function h264QuantizeLumaDc(block, qp, levels) {
  h264Hadamard4x4(block);
  const shift = 16 + Math.floor(qp / 6);
  const rounding = Math.floor((1 << shift) / 3);
  const scale = H264_QUANT_SCALE[qp % 6][0];
  let nonZeroCount = 0;
  for (let k = 0; k < 16; k += 1) {
    const half = block[H264_ZIGZAG[k]] >> 1;
    levels[k] = h264QuantizeValue(half, scale, rounding, shift);
    if (levels[k] !== 0) {
      nonZeroCount += 1;
    }
  }
  return nonZeroCount;
}

/* ---------- 反量化 ---------- */

/* 反量化 4x4 方塊，從 Zigzag 順序放回原本位置。 */
function h264DequantizeBlock(levels, offset, qp, firstIndex, block) {
  const scales = H264_DEQUANT_SCALE[qp % 6];
  const shift = Math.floor(qp / 6);
  for (let k = firstIndex; k < 16; k += 1) {
    const position = H264_ZIGZAG[k];
    block[position] = (levels[offset + k] * scales[H264_POSITION_CLASS[position]]) << shift;
  }
}

/* 還原 INTRA16 的 16 個 DC。 */
function h264DequantizeLumaDc(levels, qp, block) {
  for (let k = 0; k < 16; k += 1) {
    block[H264_ZIGZAG[k]] = levels[k];
  }
  h264Hadamard4x4(block);
  const scale = H264_DEQUANT_SCALE[qp % 6][0];
  const step = Math.floor(qp / 6);
  for (let i = 0; i < 16; i += 1) {
    if (qp >= 12) {
      block[i] = (block[i] * scale) << (step - 2);
    } else {
      block[i] = (block[i] * scale + (1 << (1 - step))) >> (2 - step);
    }
  }
}
