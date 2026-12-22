/*
 * h264-picture.js：一張畫面（picture）與一個巨集區塊（macroblock）的資料結構
 *
 * 編碼器和解碼器共用同一種結構，除了像素以外，還要記住每個巨集區塊的
 * 預測方式、移動向量等，因為後面的區塊會參考左邊和上面的鄰居。
 */

/* ---------- 一張畫面 ---------- */

/* 建立一張空白畫面。mbColumns、mbRows 是巨集區塊（16x16）的行數與列數。 */
function h264CreatePicture(mbColumns, mbRows, qp) {
  const width = mbColumns * 16;
  const height = mbRows * 16;
  const mbCount = mbColumns * mbRows;
  return {
    mbColumns: mbColumns,
    mbRows: mbRows,
    width: width,
    height: height,
    qp: qp,

    // 像素：Y 是完整大小，U（Cb）、V（Cr）長寬各一半
    y: new Uint8Array(width * height),
    u: new Uint8Array((width * height) / 4),
    v: new Uint8Array((width * height) / 4),

    // 每個巨集區塊一格
    mbTypes: new Int8Array(mbCount),
    motionX: new Int16Array(mbCount), // 移動向量，單位是 1/4 像素
    motionY: new Int16Array(mbCount),

    // 每個 4x4 小塊一格：有幾個非零係數、用哪種幀內預測模式
    lumaTotals: new Uint8Array(mbCount * 16),
    uTotals: new Uint8Array(mbCount * 4),
    vTotals: new Uint8Array(mbCount * 4),
    intra4Modes: new Int8Array(mbCount * 16)
  };
}

/* 記下這個巨集區塊的預測方式，給後面的鄰居參考。 */
function h264StoreMacroblockInfo(picture, mb, mbX, mbY) {
  const mbIndex = mbY * picture.mbColumns + mbX;
  picture.mbTypes[mbIndex] = mb.type;
  picture.motionX[mbIndex] = mb.motionX;
  picture.motionY[mbIndex] = mb.motionY;

  const stride = picture.mbColumns * 4;
  for (let block = 0; block < 16; block += 1) {
    let mode = 2; // 不是 INTRA4 的區塊，一律當成 DC 模式（2）
    if (mb.type === H264_MB_INTRA4) {
      mode = mb.intra4Modes[block];
    }
    const at = (mbY * 4 + H264_BLOCK_Y[block]) * stride + mbX * 4 + H264_BLOCK_X[block];
    picture.intra4Modes[at] = mode;
  }
}

/* 把畫面裁成實際大小（去掉補滿 16 倍數的部分），回傳緊密排列的 y、u、v。 */
function h264CropPicture(picture, width, height) {
  return {
    y: h264CropPlane(picture.y, picture.width, width, height),
    u: h264CropPlane(picture.u, picture.width / 2, width / 2, height / 2),
    v: h264CropPlane(picture.v, picture.width / 2, width / 2, height / 2)
  };
}

/* 裁切一個平面。 */
function h264CropPlane(plane, stride, width, height) {
  const result = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    result.set(plane.subarray(y * stride, y * stride + width), y * width);
  }
  return result;
}

/* ---------- 一個巨集區塊 ---------- */

/*
 * 建立一個巨集區塊的暫存資料，裡面是「要寫進檔案的東西」。
 * 編碼器把它填好後寫出去，解碼器讀進來後照著還原。
 */
function h264CreateMacroblock() {
  return {
    type: H264_MB_SKIP,
    intra16Mode: 0,
    chromaMode: 0,
    intra4Modes: new Int8Array(16),
    motionX: 0,
    motionY: 0,
    codedBlockPattern: 0,                // 哪些區域有殘差
    lumaLevels: new Int32Array(16 * 16), // 16 個 4x4 小塊，每塊 16 個量化係數
    lumaDcLevels: new Int32Array(16),    // 只有 INTRA16 使用
    chromaDcLevels: new Int32Array(8),   // U 的 4 個，接著 V 的 4 個
    chromaAcLevels: new Int32Array(8 * 16)
  };
}

/* 清空上一個巨集區塊留下的係數。 */
function h264ClearLevels(mb) {
  mb.codedBlockPattern = 0;
  mb.lumaLevels.fill(0);
  mb.lumaDcLevels.fill(0);
  mb.chromaDcLevels.fill(0);
  mb.chromaAcLevels.fill(0);
}

/* 是不是幀內預測。 */
function h264IsIntra(type) {
  return type === H264_MB_INTRA4 || type === H264_MB_INTRA16;
}

/* ---------- 預測結果的暫存區 ---------- */

/* 編碼器與解碼器都會用到，重複使用同一塊記憶體，不必每個區塊都重新配置。 */
const h264LumaPrediction = new Int32Array(256);                         // 16x16 亮度
const h264ChromaPredictions = [new Int32Array(64), new Int32Array(64)]; // U、V 各 8x8
const h264Intra4Prediction = new Int32Array(16);                        // 一個 4x4 小塊

/* ---------- 像素值 ---------- */

/* 像素值限制在 0 到 255。 */
function h264Clamp(value) {
  if (value < 0) {
    return 0;
  }
  if (value > 255) {
    return 255;
  }
  return value;
}
