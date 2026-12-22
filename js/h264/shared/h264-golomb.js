/*
 * h264-golomb.js：Exp-Golomb 代碼：存一般的數字，例如移動向量、預測模式
 *
 * 小數字用短代碼，大數字用長代碼。
 * 每個寫入函式後面都有對應的讀取函式，方便對照。
 */

/* ---------- 不帶正負號 ---------- */

/* 不帶負號：0 -> 1，1 -> 010，2 -> 011，3 -> 00100 ... */
function h264WriteUnsigned(writer, value) {
  const number = value + 1;
  const bits = 32 - Math.clz32(number);
  bitWriterPut(writer, 0, bits - 1);  // 前面補 0，告訴解碼端有多長
  bitWriterPut(writer, number, bits);
}

/* 先數前面有幾個 0，就知道後面還有幾個位元。 */
function h264ReadUnsigned(reader) {
  let zeros = 0;
  while (bitReaderGet(reader, 1) === 0) {
    zeros += 1;
    if (zeros > 31) {
      throw new Error("H.264 資料損壞：數字代碼太長。");
    }
  }
  return Math.pow(2, zeros) - 1 + bitReaderGet(reader, zeros);
}

/* ---------- 帶正負號 ---------- */

/* 帶正負號：0、1、-1、2、-2 ... 依序對應到 0、1、2、3、4 ... */
function h264SignedToUnsigned(value) {
  if (value > 0) {
    return value * 2 - 1;
  }
  return -value * 2;
}

/* 寫入帶正負號的數字。 */
function h264WriteSigned(writer, value) {
  h264WriteUnsigned(writer, h264SignedToUnsigned(value));
}

/* 讀出帶正負號的數字。 */
function h264ReadSigned(reader) {
  const code = h264ReadUnsigned(reader);
  if (code % 2 === 1) {
    return (code + 1) / 2;
  }
  if (code === 0) {
    return 0;
  }
  return -code / 2;
}

/* 存一個帶正負號的數字需要幾個位元，移動搜尋用來估計代價。 */
function h264SignedBits(value) {
  const number = h264SignedToUnsigned(value) + 1;
  return 2 * (32 - Math.clz32(number)) - 1;
}
