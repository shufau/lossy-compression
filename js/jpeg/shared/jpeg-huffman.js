/*
 * jpeg-huffman.js：JPEG 第 4 步，熵編碼用的霍夫曼編碼
 *
 * 常出現的符號用短代碼，少出現的用長代碼，這一步完全不失真。
 *
 * 流程：
 *   1. jpegBuildCodeLengths   依出現次數建霍夫曼樹，得到每個符號的代碼長度
 *   2. jpegCreateEncodeTable  依長度分配代碼（壓縮時用）
 *   3. jpegCreateDecodeTable  建立快速查詢表（解壓縮時用）
 *
 * 存檔時只需要記「每種長度有幾個符號」和「符號清單」，
 * 解碼端就能用同樣的規則重建代碼，這叫 canonical Huffman。
 */

/* ---------- 1. 決定每個符號的代碼長度 ---------- */

/*
 * 依照每個符號（0 到 255）的出現次數，算出代碼長度。
 * 回傳 counts[長度] = 個數，以及由短到長排好的 symbols。
 */
function jpegBuildCodeLengths(frequencies) {
  // 多放一個只出現 1 次的假符號 256，讓它占用「全部都是 1」的代碼，
  // 因為 JPEG 規定不能使用全 1 的代碼。
  const weights = new Float64Array(257);
  for (let i = 0; i < 256; i += 1) {
    weights[i] = frequencies[i];
  }
  weights[256] = 1;

  const codeLength = new Int32Array(257);
  // nextInGroup 把同一棵子樹裡的符號串成一條鏈
  const nextInGroup = new Int32Array(257).fill(-1);

  // 建樹：每次挑兩個最少的合併，直到只剩一組
  while (true) {
    const smallest = jpegFindSmallest(weights, -1);
    const second = jpegFindSmallest(weights, smallest);
    if (second === -1) {
      break;
    }
    weights[smallest] += weights[second];
    weights[second] = 0;

    // 合併後，兩組裡每個符號的代碼都多一個位元
    let member = smallest;
    codeLength[member] += 1;
    while (nextInGroup[member] !== -1) {
      member = nextInGroup[member];
      codeLength[member] += 1;
    }
    nextInGroup[member] = second; // 把兩條鏈接在一起
    member = second;
    codeLength[member] += 1;
    while (nextInGroup[member] !== -1) {
      member = nextInGroup[member];
      codeLength[member] += 1;
    }
  }

  // 統計每種長度有幾個
  const counts = new Int32Array(258);
  for (let i = 0; i < 257; i += 1) {
    if (codeLength[i] > 0) {
      counts[codeLength[i]] += 1;
    }
  }
  jpegLimitCodeLengths(counts);

  // 移除假符號：它一定是最長的那一個
  let longest = 16;
  while (longest > 0 && counts[longest] === 0) {
    longest -= 1;
  }
  counts[longest] -= 1;

  // 依原本的長度由短到長列出符號
  const symbols = [];
  for (let length = 1; length < 258; length += 1) {
    for (let i = 0; i < 256; i += 1) {
      if (codeLength[i] === length) {
        symbols.push(i);
      }
    }
  }
  return { counts: counts.slice(0, 17), symbols: symbols };
}

/* 找出現次數最少（但大於 0）的符號；次數相同時選編號大的。 */
function jpegFindSmallest(weights, excluded) {
  let best = -1;
  for (let i = 0; i < weights.length; i += 1) {
    if (weights[i] > 0 && i !== excluded) {
      if (best === -1 || weights[i] <= weights[best]) {
        best = i;
      }
    }
  }
  return best;
}

/*
 * JPEG 規定代碼最長 16 bits。
 * 太長的一對代碼往上搬：其中一個接到較短代碼的位置，把那個代碼加長 1 bit。
 */
function jpegLimitCodeLengths(counts) {
  for (let length = counts.length - 1; length > 16; length -= 1) {
    while (counts[length] > 0) {
      let shorter = length - 2;
      while (counts[shorter] === 0) {
        shorter -= 1;
      }
      counts[length] -= 2;
      counts[length - 1] += 1;
      counts[shorter + 1] += 2;
      counts[shorter] -= 1;
    }
  }
}

/* ---------- 2. 壓縮用的代碼表 ---------- */

/* 壓縮用：codes[符號] 是代碼，lengths[符號] 是代碼有幾個位元。 */
function jpegCreateEncodeTable(huffman) {
  const codes = new Uint16Array(256);
  const lengths = new Uint8Array(256);
  let code = 0;
  let index = 0;
  for (let length = 1; length <= 16; length += 1) {
    for (let i = 0; i < huffman.counts[length]; i += 1) {
      const symbol = huffman.symbols[index];
      codes[symbol] = code;
      lengths[symbol] = length;
      code += 1;
      index += 1;
    }
    code = code << 1; // 長度加 1，代碼後面補一個 0
  }
  return { codes: codes, lengths: lengths };
}

/* ---------- 3. 解壓縮用的查詢表 ---------- */

/*
 * 解壓縮用：把「接下來的 16 個位元」直接當成索引去查表。
 * 每一格存 長度 * 256 + 符號；0 代表沒有這個代碼。
 */
function jpegCreateDecodeTable(huffman) {
  const lookup = new Uint16Array(65536);
  let code = 0;
  let index = 0;
  for (let length = 1; length <= 16; length += 1) {
    for (let i = 0; i < huffman.counts[length]; i += 1) {
      // 前 length 個位元固定是 code，後面隨便什麼都算同一個符號
      const first = code << (16 - length);
      const last = first + (1 << (16 - length));
      lookup.fill(length * 256 + huffman.symbols[index], first, last);
      code += 1;
      index += 1;
    }
    code = code << 1;
  }
  return lookup;
}

/* 從位元流讀出一個霍夫曼符號。 */
function jpegReadSymbol(reader, lookup) {
  const entry = lookup[bitReaderPeek16(reader)];
  if (entry === 0) {
    throw new Error("JPEG 資料損壞：找不到對應的霍夫曼代碼。");
  }
  bitReaderSkip(reader, entry >> 8);
  return entry & 255;
}
