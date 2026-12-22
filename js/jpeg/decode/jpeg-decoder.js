/*
 * jpeg-decoder.js：JPEG 解壓縮，把壓縮流程反過來走一遍
 *
 *   .jpg 檔案
 *     -> 讀檔頭（大小、量化表、霍夫曼表）   jpeg-header-reader.js
 *     -> 反熵編碼、反量化、反 DCT           jpeg-scan-reader.js
 *     -> 轉回 RGB                          jpeg-color.js
 *
 * 支援最常見的 Baseline JPEG。Progressive（漸進式）JPEG 會顯示錯誤訊息。
 * 從 jpegDecode 開始讀即可。
 */

/* 解開一個 .jpg 檔。回傳 { width, height, data }，data 是 RGBA 像素。 */
function jpegDecode(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new Error("這不是 JPEG 檔案。");
  }
  const state = {
    quantTables: [],     // 編號 -> 量化表
    dcTables: [],        // 編號 -> DC 霍夫曼查詢表
    acTables: [],        // 編號 -> AC 霍夫曼查詢表
    frame: null,         // 影像大小與各平面資訊
    restartInterval: 0   // 每隔幾個 MCU 重新開始一次，0 代表沒有
  };

  let position = 2;
  while (position < bytes.length) {
    // 找下一個標記：0xFF 後面接一個不是 0xFF 的值
    if (bytes[position] !== 0xff) {
      throw new Error("JPEG 檔頭格式不正確。");
    }
    while (bytes[position] === 0xff) {
      position += 1;
    }
    const marker = bytes[position];
    position += 1;
    if (marker === 0xd9) {
      break; // EOI：檔案結束
    }

    const segmentLength = bytes[position] * 256 + bytes[position + 1];
    const segmentStart = position + 2;
    const segmentEnd = position + segmentLength;

    if (marker === 0xdb) {
      jpegReadQuantTables(bytes, segmentStart, segmentEnd, state);
    } else if (marker === 0xc4) {
      jpegReadHuffmanTables(bytes, segmentStart, segmentEnd, state);
    } else if (marker === 0xc0 || marker === 0xc1) {
      state.frame = jpegReadFrameHeader(bytes, segmentStart);
    } else if (marker === 0xdd) {
      state.restartInterval = bytes[segmentStart] * 256 + bytes[segmentStart + 1];
    } else if (marker === 0xc2) {
      throw new Error("這是 Progressive（漸進式）JPEG，本網站只能解開 Baseline JPEG。");
    } else if (marker === 0xda) {
      jpegReadScanHeader(bytes, segmentStart, state);
      jpegDecodeScan(bytes, segmentEnd, state);
      return jpegBuildImage(state);
    }
    // 其他標記（例如拍攝資訊）用不到，直接跳過
    position = segmentEnd;
  }
  throw new Error("JPEG 檔案不完整，找不到影像資料。");
}

/* 把三個平面合成 RGBA 影像。 */
function jpegBuildImage(state) {
  const frame = state.frame;
  return {
    width: frame.width,
    height: frame.height,
    data: jpegPlanesToRgba(frame.components, frame.width, frame.height,
      frame.maxHorizontal, frame.maxVertical)
  };
}
