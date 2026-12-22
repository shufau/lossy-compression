/*
 * bit-stream.js：一個位元一個位元寫入與讀取資料
 *
 * 電腦存檔的最小單位是 1 byte（8 bits），但熵編碼產生的代碼長度不固定，
 * 可能是 3 bits、也可能是 11 bits，所以需要能處理單一位元的工具。
 * JPEG 與 H.264 都使用它：壓縮時寫入，解壓縮時讀取。
 *
 *   寫入  先把位元湊在 current 裡，湊滿 8 個再放進 bytes 陣列
 *   讀取  position 記錄「目前讀到第幾個位元」。讀超過結尾時會得到 0，
 *         由呼叫的人用 bitReaderIsPastEnd 檢查資料是否不完整
 */

/* ---------- 寫入 ---------- */

/* 建立空的寫入器。 */
function createBitWriter() {
  return {
    bytes: new Uint8Array(4096), // 已經湊滿的 byte
    length: 0,                   // bytes 裡實際用了幾個
    current: 0,                  // 還沒湊滿的位元
    bitCount: 0                  // current 裡目前有幾個位元（0 到 7）
  };
}

/* 把一個完整的 byte 放進陣列，空間不夠時把陣列加倍。 */
function bitWriterPushByte(writer, value) {
  if (writer.length === writer.bytes.length) {
    const bigger = new Uint8Array(writer.bytes.length * 2);
    bigger.set(writer.bytes);
    writer.bytes = bigger;
  }
  writer.bytes[writer.length] = value;
  writer.length += 1;
}

/* 寫入 value 的最低 count 個位元，從高位開始寫（count 最多 32）。 */
function bitWriterPut(writer, value, count) {
  let remaining = count;
  while (remaining > 0) {
    // 這一輪能塞進目前這個 byte 的位元數
    let take = 8 - writer.bitCount;
    if (take > remaining) {
      take = remaining;
    }
    // 取出 value 中「接下來要寫」的 take 個位元
    const piece = (value >>> (remaining - take)) & ((1 << take) - 1);
    writer.current = (writer.current << take) | piece;
    writer.bitCount += take;
    remaining -= take;

    if (writer.bitCount === 8) {
      bitWriterPushByte(writer, writer.current);
      writer.current = 0;
      writer.bitCount = 0;
    }
  }
}

/* 用 fillBit（0 或 1）把最後一個 byte 補滿。 */
function bitWriterAlign(writer, fillBit) {
  while (writer.bitCount !== 0) {
    bitWriterPut(writer, fillBit, 1);
  }
}

/* 取出寫好的資料。呼叫前要先用 bitWriterAlign 補滿。 */
function bitWriterFinish(writer) {
  return writer.bytes.slice(0, writer.length);
}

/* ---------- 讀取 ---------- */

/* 從 bytes 的第一個位元開始讀。 */
function createBitReader(bytes) {
  return {
    bytes: bytes,
    position: 0,
    bitLength: bytes.length * 8
  };
}

/* 偷看接下來的 16 個位元，但不往前移動。 */
function bitReaderPeek16(reader) {
  const byteIndex = reader.position >> 3;
  const bitOffset = reader.position & 7;
  // 超出範圍時 bytes[i] 是 undefined，經過 | 0 會變成 0
  const first = reader.bytes[byteIndex] | 0;
  const second = reader.bytes[byteIndex + 1] | 0;
  const third = reader.bytes[byteIndex + 2] | 0;
  const joined = (first << 16) | (second << 8) | third;
  return (joined >> (8 - bitOffset)) & 0xffff;
}

/* 讀出 count 個位元，組成一個不帶負號的整數（count 最多 32）。 */
function bitReaderGet(reader, count) {
  let value = 0;
  let remaining = count;
  while (remaining > 0) {
    let take = 16;
    if (take > remaining) {
      take = remaining;
    }
    const piece = bitReaderPeek16(reader) >> (16 - take);
    // 用乘法而不用 <<，避免 32 位元時變成負數
    value = value * Math.pow(2, take) + piece;
    reader.position += take;
    remaining -= take;
  }
  return value;
}

/* 跳過 count 個位元。 */
function bitReaderSkip(reader, count) {
  reader.position += count;
}

/* 是不是已經讀超過資料的結尾。 */
function bitReaderIsPastEnd(reader) {
  return reader.position > reader.bitLength;
}
