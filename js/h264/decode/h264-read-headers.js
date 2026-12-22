/*
 * h264-read-headers.js：讀取 H.264 的設定資料（h264-write-headers.js 的反向）
 *
 * 遇到本網站沒有實作的功能時，會說明原因。
 */

/* 讀 SPS，取得影片大小。遇到本網站沒有實作的功能就說明原因。 */
function h264ReadSps(nal) {
  const reader = createBitReader(h264UnwrapNal(nal));
  const profile = bitReaderGet(reader, 8);
  bitReaderSkip(reader, 16);
  if (profile !== 66) {
    throw new Error("這支影片使用 H.264 的進階功能（例如 B 幀或 CABAC），" +
      "本網站只能解開由本網站壓縮的 Baseline 影片。");
  }
  h264ReadUnsigned(reader);
  const frameNumberBits = h264ReadUnsigned(reader) + 4;
  const orderType = h264ReadUnsigned(reader);
  if (orderType !== 2) {
    throw new Error("這支影片的幀順序設定不同，本網站只能解開由本網站壓縮的影片。");
  }
  h264ReadUnsigned(reader);
  bitReaderSkip(reader, 1);
  const mbColumns = h264ReadUnsigned(reader) + 1;
  const mbRows = h264ReadUnsigned(reader) + 1;
  bitReaderSkip(reader, 2);
  let cropRight = 0;
  let cropBottom = 0;
  if (bitReaderGet(reader, 1) === 1) {
    h264ReadUnsigned(reader);
    cropRight = h264ReadUnsigned(reader) * 2;
    h264ReadUnsigned(reader);
    cropBottom = h264ReadUnsigned(reader) * 2;
  }
  return {
    frameNumberBits: frameNumberBits,
    mbColumns: mbColumns,
    mbRows: mbRows,
    width: mbColumns * 16 - cropRight,
    height: mbRows * 16 - cropBottom
  };
}

/* 讀 PPS，回傳起始 QP。 */
function h264ReadPps(nal) {
  const reader = createBitReader(h264UnwrapNal(nal));
  h264ReadUnsigned(reader);
  h264ReadUnsigned(reader);
  const usesCabac = bitReaderGet(reader, 1) === 1;
  bitReaderSkip(reader, 1);
  const sliceGroups = h264ReadUnsigned(reader);
  const referenceCount = h264ReadUnsigned(reader);
  h264ReadUnsigned(reader);
  bitReaderSkip(reader, 3);
  const baseQp = 26 + h264ReadSigned(reader);
  h264ReadSigned(reader);
  const chromaOffset = h264ReadSigned(reader);
  const otherFlags = bitReaderGet(reader, 3);
  if (usesCabac || sliceGroups !== 0 || referenceCount !== 0 ||
      chromaOffset !== 0 || otherFlags !== 0) {
    throw new Error("這支影片的編碼設定不同，本網站只能解開由本網站壓縮的影片。");
  }
  return { baseQp: baseQp };
}

/* 讀 Slice header，回傳 { isKeyFrame, qp }。 */
function h264ReadSliceHeader(reader, nalType, sps, pps) {
  const firstMacroblock = h264ReadUnsigned(reader);
  const sliceType = h264ReadUnsigned(reader) % 5; // 0 是 P，2 是 I
  h264ReadUnsigned(reader);
  bitReaderSkip(reader, sps.frameNumberBits);
  const isKeyFrame = nalType === H264_NAL_I_FRAME;
  if (firstMacroblock !== 0 || (isKeyFrame && sliceType !== 2) || (!isKeyFrame && sliceType !== 0)) {
    throw new Error("這支影片的幀結構不同，本網站只能解開由本網站壓縮的影片。");
  }
  let flags;
  if (isKeyFrame) {
    h264ReadUnsigned(reader);
    flags = bitReaderGet(reader, 2);
  } else {
    flags = bitReaderGet(reader, 3);
  }
  if (flags !== 0) {
    throw new Error("這支影片的參考幀設定不同，本網站只能解開由本網站壓縮的影片。");
  }
  return { isKeyFrame: isKeyFrame, qp: pps.baseQp + h264ReadSigned(reader) };
}
