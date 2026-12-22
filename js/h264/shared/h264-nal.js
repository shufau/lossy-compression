/*
 * h264-nal.js：把每一份資料包成 NAL，或把包裝拆開
 *
 * NAL 是 H.264 的小包裹，第一個 byte 寫著裡面是什麼（I 幀、P 幀或設定）。
 */

const H264_NAL_P_FRAME = 1;
const H264_NAL_I_FRAME = 5;
const H264_NAL_SPS = 7;
const H264_NAL_PPS = 8;

/*
 * 結束一份資料並包成 NAL。
 * 資料中連續兩個 0 後面若接 0 到 3，要插入一個 3，
 * 避免被誤認成 NAL 的開頭標記。
 */
function h264FinishNal(writer, nalType) {
  bitWriterPut(writer, 1, 1); // 結尾記號 1，後面補 0
  bitWriterAlign(writer, 0);
  const payload = bitWriterFinish(writer);

  const output = createBitWriter();
  bitWriterPushByte(output, (3 << 5) | nalType);
  let zeroCount = 0;
  for (let i = 0; i < payload.length; i += 1) {
    if (zeroCount === 2 && payload[i] <= 3) {
      bitWriterPushByte(output, 3);
      zeroCount = 0;
    }
    bitWriterPushByte(output, payload[i]);
    if (payload[i] === 0) {
      zeroCount += 1;
    } else {
      zeroCount = 0;
    }
  }
  return bitWriterFinish(output);
}

/* 拿掉插入的 3，並去掉第一個 byte（NAL 種類）。 */
function h264UnwrapNal(nal) {
  const result = new Uint8Array(nal.length);
  let length = 0;
  let zeroCount = 0;
  for (let i = 1; i < nal.length; i += 1) {
    if (zeroCount === 2 && nal[i] === 3) {
      zeroCount = 0;
    } else {
      result[length] = nal[i];
      length += 1;
      if (nal[i] === 0) {
        zeroCount += 1;
      } else {
        zeroCount = 0;
      }
    }
  }
  return result.slice(0, length);
}
