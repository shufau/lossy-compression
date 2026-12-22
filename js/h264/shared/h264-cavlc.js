/*
 * h264-cavlc.js：H.264 第 4 步，熵編碼 CAVLC：存量化後的係數（不失真）
 *
 * 利用「大部分是 0、結尾多半是 ±1」的特性，
 * 並依照鄰居有多少非零係數，挑選最合適的代碼表。
 */

/* ---------- 共用 ---------- */

/* 依鄰居的非零個數決定用哪張 coeff_token 表。 */
function h264ChooseTokenTable(context) {
  if (context < 2) {
    return 0;
  }
  if (context < 4) {
    return 1;
  }
  if (context < 8) {
    return 2;
  }
  return 3;
}

const h264NonZeroLevels = new Int32Array(16);
const h264ZeroRuns = new Int32Array(16);

/* 依照剛處理的係數，決定下一個係數的代碼長度。 */
function h264NextSuffixLength(suffixLength, level) {
  let next = suffixLength;
  if (next === 0) {
    next = 1;
  }
  if (Math.abs(level) > (3 << (next - 1)) && next < 6) {
    next += 1;
  }
  return next;
}

/* ---------- 寫入 ---------- */

/*
 * 寫出 levels[offset] 開始的 count 個係數（已經是 Zigzag 順序）。
 * context 是鄰居的平均非零個數；-1 代表這是色度 DC。
 * 回傳非零係數的個數。
 */
function h264WriteCoefficients(writer, levels, offset, count, context) {
  // 從最高頻往回收集非零係數，以及每個係數前面有幾個 0
  let total = 0;
  let totalZeros = 0;
  let run = 0;
  for (let k = count - 1; k >= 0; k -= 1) {
    const level = levels[offset + k];
    if (level !== 0) {
      if (total > 0) {
        h264ZeroRuns[total - 1] = run;
      }
      h264NonZeroLevels[total] = level;
      total += 1;
      run = 0;
    } else if (total > 0) {
      run += 1;
      totalZeros += 1;
    }
  }

  // 結尾連續的 ±1 最多算 3 個，這些只需要存正負號
  let trailingOnes = 0;
  while (trailingOnes < total && trailingOnes < 3 &&
         Math.abs(h264NonZeroLevels[trailingOnes]) === 1) {
    trailingOnes += 1;
  }

  // 1. 非零個數與結尾 ±1 的個數
  const tokenIndex = total * 4 + trailingOnes;
  if (context === -1) {
    bitWriterPut(writer, H264_CHROMA_TOKEN_CODE[tokenIndex], H264_CHROMA_TOKEN_LENGTH[tokenIndex]);
  } else {
    const table = h264ChooseTokenTable(context);
    bitWriterPut(writer, H264_COEFF_TOKEN_CODE[table][tokenIndex],
      H264_COEFF_TOKEN_LENGTH[table][tokenIndex]);
  }
  if (total === 0) {
    return 0;
  }

  // 2. 每個非零係數的值
  for (let i = 0; i < trailingOnes; i += 1) {
    if (h264NonZeroLevels[i] < 0) {
      bitWriterPut(writer, 1, 1);
    } else {
      bitWriterPut(writer, 0, 1);
    }
  }
  h264WriteLevels(writer, total, trailingOnes);

  // 3. 一共夾了幾個 0
  if (total < count) {
    if (context === -1) {
      bitWriterPut(writer, H264_CHROMA_ZEROS_CODE[total - 1][totalZeros],
        H264_CHROMA_ZEROS_LENGTH[total - 1][totalZeros]);
    } else {
      bitWriterPut(writer, H264_TOTAL_ZEROS_CODE[total - 1][totalZeros],
        H264_TOTAL_ZEROS_LENGTH[total - 1][totalZeros]);
    }
  }

  // 4. 每個係數前面各有幾個 0
  let zerosLeft = totalZeros;
  for (let i = 0; i < total - 1 && zerosLeft > 0; i += 1) {
    const table = Math.min(zerosLeft, 7) - 1;
    bitWriterPut(writer, H264_RUN_CODE[table][h264ZeroRuns[i]],
      H264_RUN_LENGTH[table][h264ZeroRuns[i]]);
    zerosLeft -= h264ZeroRuns[i];
  }
  return total;
}

/*
 * 係數的值。suffixLength 會隨著遇到的數值變大而增加，
 * 讓接下來的大數字也能用較短的代碼。
 */
function h264WriteLevels(writer, total, trailingOnes) {
  let suffixLength = 0;
  if (total > 10 && trailingOnes < 3) {
    suffixLength = 1;
  }
  for (let i = trailingOnes; i < total; i += 1) {
    const level = h264NonZeroLevels[i];
    let code;
    if (level > 0) {
      code = 2 * level - 2;
    } else {
      code = -2 * level - 1;
    }
    if (i === trailingOnes && trailingOnes < 3) {
      code -= 2; // 這個係數不可能是 ±1，代碼可以往前移
    }

    if (suffixLength === 0 && code < 14) {
      bitWriterPut(writer, 1, code + 1);
    } else if (suffixLength === 0 && code < 30) {
      bitWriterPut(writer, 1, 15);
      bitWriterPut(writer, code - 14, 4);
    } else if (suffixLength === 0) {
      bitWriterPut(writer, 1, 16);
      bitWriterPut(writer, code - 30, 12);
    } else if (code < (15 << suffixLength)) {
      bitWriterPut(writer, 1, (code >> suffixLength) + 1);
      bitWriterPut(writer, code & ((1 << suffixLength) - 1), suffixLength);
    } else {
      bitWriterPut(writer, 1, 16);
      bitWriterPut(writer, code - (15 << suffixLength), 12);
    }
    suffixLength = h264NextSuffixLength(suffixLength, level);
  }
}

/* ---------- 讀取 ---------- */

/* h264WriteCoefficients 的反向。levels 要先清成 0。回傳非零個數。 */
function h264ReadCoefficients(reader, levels, offset, count, context) {
  let tokenIndex;
  if (context === -1) {
    tokenIndex = h264ReadFromTable(reader, H264_CHROMA_TOKEN_CODE, H264_CHROMA_TOKEN_LENGTH);
  } else {
    const table = h264ChooseTokenTable(context);
    tokenIndex = h264ReadFromTable(reader, H264_COEFF_TOKEN_CODE[table],
      H264_COEFF_TOKEN_LENGTH[table]);
  }
  const total = tokenIndex >> 2;
  const trailingOnes = tokenIndex & 3;
  if (total === 0) {
    return 0;
  }
  if (total > count) {
    throw new Error("H.264 資料損壞：係數太多。");
  }

  for (let i = 0; i < trailingOnes; i += 1) {
    h264NonZeroLevels[i] = 1;
    if (bitReaderGet(reader, 1) === 1) {
      h264NonZeroLevels[i] = -1;
    }
  }
  h264ReadLevels(reader, total, trailingOnes);

  let zerosLeft = 0;
  if (total < count) {
    if (context === -1) {
      zerosLeft = h264ReadFromTable(reader, H264_CHROMA_ZEROS_CODE[total - 1],
        H264_CHROMA_ZEROS_LENGTH[total - 1]);
    } else {
      zerosLeft = h264ReadFromTable(reader, H264_TOTAL_ZEROS_CODE[total - 1],
        H264_TOTAL_ZEROS_LENGTH[total - 1]);
    }
  }

  // 從最後一個非零係數的位置往回放
  let position = total + zerosLeft - 1;
  for (let i = 0; i < total; i += 1) {
    if (position < 0 || position >= count) {
      throw new Error("H.264 資料損壞：係數位置超出範圍。");
    }
    levels[offset + position] = h264NonZeroLevels[i];
    let run = 0;
    if (zerosLeft > 0 && i < total - 1) {
      const table = Math.min(zerosLeft, 7) - 1;
      run = h264ReadFromTable(reader, H264_RUN_CODE[table], H264_RUN_LENGTH[table]);
      zerosLeft -= run;
    }
    position -= run + 1;
  }
  return total;
}

/* h264WriteLevels 的反向，結果放在 h264NonZeroLevels。 */
function h264ReadLevels(reader, total, trailingOnes) {
  let suffixLength = 0;
  if (total > 10 && trailingOnes < 3) {
    suffixLength = 1;
  }
  for (let i = trailingOnes; i < total; i += 1) {
    let prefix = 0;
    while (bitReaderGet(reader, 1) === 0) {
      prefix += 1;
      if (prefix > 15) {
        throw new Error("H.264 資料損壞：係數代碼太長。");
      }
    }
    let code = prefix << suffixLength;
    if (suffixLength === 0 && prefix === 14) {
      code += bitReaderGet(reader, 4);
    } else if (prefix === 15) {
      code += bitReaderGet(reader, 12);
      if (suffixLength === 0) {
        code += 15;
      }
    } else if (suffixLength > 0) {
      code += bitReaderGet(reader, suffixLength);
    }
    if (i === trailingOnes && trailingOnes < 3) {
      code += 2;
    }

    let level;
    if (code % 2 === 0) {
      level = (code + 2) / 2;
    } else {
      level = -(code + 1) / 2;
    }
    h264NonZeroLevels[i] = level;
    suffixLength = h264NextSuffixLength(suffixLength, level);
  }
}

/* 在表格中找出「開頭與接下來的位元相同」的那一項，回傳它的索引。 */
function h264ReadFromTable(reader, codes, lengths) {
  const peeked = bitReaderPeek16(reader);
  for (let i = 0; i < codes.length; i += 1) {
    const length = lengths[i];
    if (length > 0 && (peeked >> (16 - length)) === codes[i]) {
      bitReaderSkip(reader, length);
      return i;
    }
  }
  throw new Error("H.264 資料損壞：找不到對應的代碼。");
}
