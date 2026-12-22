/*
 * h264-write-headers.js：寫出 H.264 的設定資料
 *
 *   SPS           整部影片的設定：大小、幀率、顏色格式
 *   PPS           編碼方式的設定：使用 CAVLC、起始 QP
 *   Slice header  每一幀開頭：這是 I 幀還是 P 幀、QP 多少
 */

const H264_BASE_QP = 26; // PPS 裡記錄的起始 QP，每幀再存差值

/* 依畫面大小與每秒幀數，選出標準規定的等級（Level）。 */
function h264ChooseLevel(mbCount, fps) {
  // 每一列：等級代碼、每秒最多幾個巨集區塊、每幀最多幾個
  const levels = [
    [30, 40500, 1620], [31, 108000, 3600], [32, 216000, 5120],
    [40, 245760, 8192], [42, 522240, 8704], [51, 983040, 36864]
  ];
  for (let i = 0; i < levels.length; i += 1) {
    if (mbCount * fps <= levels[i][1] && mbCount <= levels[i][2]) {
      return levels[i][0];
    }
  }
  return 52;
}

/* SPS：整部影片的設定。解碼端會依照同樣的順序讀回來。 */
function h264WriteSps(settings) {
  const writer = createBitWriter();
  const mbCount = settings.mbColumns * settings.mbRows;
  bitWriterPut(writer, 66, 8);   // Baseline profile
  bitWriterPut(writer, 0xc0, 8); // 同時符合 Constrained Baseline
  bitWriterPut(writer, h264ChooseLevel(mbCount, settings.fps), 8);
  h264WriteUnsigned(writer, 0);  // SPS 編號
  h264WriteUnsigned(writer, 4);  // 幀編號用 8 個位元存
  h264WriteUnsigned(writer, 2);  // 顯示順序等於解碼順序（沒有 B 幀）
  h264WriteUnsigned(writer, 1);  // 只參考 1 張畫面
  bitWriterPut(writer, 0, 1);
  h264WriteUnsigned(writer, settings.mbColumns - 1);
  h264WriteUnsigned(writer, settings.mbRows - 1);
  bitWriterPut(writer, 1, 1);    // 逐行掃描，不是交錯
  bitWriterPut(writer, 1, 1);

  // 實際大小不是 16 的倍數時，記錄右邊和下面要裁掉多少（單位 2 像素）
  const cropRight = (settings.mbColumns * 16 - settings.width) / 2;
  const cropBottom = (settings.mbRows * 16 - settings.height) / 2;
  if (cropRight > 0 || cropBottom > 0) {
    bitWriterPut(writer, 1, 1);
    h264WriteUnsigned(writer, 0);
    h264WriteUnsigned(writer, cropRight);
    h264WriteUnsigned(writer, 0);
    h264WriteUnsigned(writer, cropBottom);
  } else {
    bitWriterPut(writer, 0, 1);
  }

  // VUI：播放器需要的額外資訊
  bitWriterPut(writer, 1, 1);
  bitWriterPut(writer, 0, 1);    // 不寫像素長寬比
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 1, 1);    // 有顏色資訊
  bitWriterPut(writer, 5, 3);
  bitWriterPut(writer, 0, 1);    // limited range
  bitWriterPut(writer, 1, 1);
  bitWriterPut(writer, 1, 8);    // 色域 BT.709
  bitWriterPut(writer, 1, 8);    // 轉換曲線 BT.709
  bitWriterPut(writer, 6, 8);    // RGB 與 YUV 的換算使用 BT.601
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 1, 1);    // 有時間資訊
  bitWriterPut(writer, 1, 32);
  bitWriterPut(writer, settings.fps * 2, 32);
  bitWriterPut(writer, 1, 1);
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 1, 1);    // 告訴播放器不需要重新排序
  bitWriterPut(writer, 1, 1);
  h264WriteUnsigned(writer, 0);
  h264WriteUnsigned(writer, 0);
  h264WriteUnsigned(writer, 10);
  h264WriteUnsigned(writer, 10);
  h264WriteUnsigned(writer, 0);
  h264WriteUnsigned(writer, 1);
  return h264FinishNal(writer, H264_NAL_SPS);
}

/* PPS：編碼方式的設定。沒有註解的欄位都是「不使用這個功能」。 */
function h264WritePps() {
  const writer = createBitWriter();
  h264WriteUnsigned(writer, 0); // PPS 編號
  h264WriteUnsigned(writer, 0); // 使用的 SPS 編號
  bitWriterPut(writer, 0, 1);   // 0 代表 CAVLC，1 代表 CABAC
  bitWriterPut(writer, 0, 1);
  h264WriteUnsigned(writer, 0);
  h264WriteUnsigned(writer, 0);
  h264WriteUnsigned(writer, 0);
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 0, 2);
  h264WriteSigned(writer, H264_BASE_QP - 26);
  h264WriteSigned(writer, 0);
  h264WriteSigned(writer, 0);
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 0, 1);
  bitWriterPut(writer, 0, 1);
  return h264FinishNal(writer, H264_NAL_PPS);
}

/* frame：{ isKeyFrame, frameNumber, keyFrameId, qp } */
function h264WriteSliceHeader(writer, frame) {
  h264WriteUnsigned(writer, 0); // 從第 0 個巨集區塊開始
  if (frame.isKeyFrame) {
    h264WriteUnsigned(writer, 7); // I 幀
  } else {
    h264WriteUnsigned(writer, 5); // P 幀
  }
  h264WriteUnsigned(writer, 0);
  bitWriterPut(writer, frame.frameNumber & 255, 8);
  if (frame.isKeyFrame) {
    h264WriteUnsigned(writer, frame.keyFrameId & 1);
    bitWriterPut(writer, 0, 1);
    bitWriterPut(writer, 0, 1);
  } else {
    bitWriterPut(writer, 0, 1);
    bitWriterPut(writer, 0, 1);
    bitWriterPut(writer, 0, 1);
  }
  h264WriteSigned(writer, frame.qp - H264_BASE_QP);
}
