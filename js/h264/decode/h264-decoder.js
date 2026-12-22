/*
 * h264-decoder.js：H.264 解壓縮的主流程，把壓縮流程反過來走一遍
 *
 *   一幀的壓縮資料
 *     -> 讀出預測方式、移動向量、量化係數    h264-read-macroblock.js
 *     -> 用同樣的方法做出預測                h264-intra16.js、h264-intra4.js、h264-motion-compensate.js
 *     -> 反量化、反 DCT 得到殘差，加上預測    h264-reconstruct.js
 *     -> 去方塊                              h264-deblock.js
 *
 * 使用方式：
 *   const decoder = h264CreateDecoder(sps, pps);
 *   const picture = h264DecodeFrame(decoder, nal);   每一幀呼叫一次
 *
 * 只支援本網站編碼器會用到的功能，其他 H.264 影片會顯示原因。
 */

/* 建立解碼器。spsNal、ppsNal 是影片開頭的設定資料。 */
function h264CreateDecoder(spsNal, ppsNal) {
  return {
    sps: h264ReadSps(spsNal),
    pps: h264ReadPps(ppsNal),
    reference: null,
    macroblock: h264CreateMacroblock()
  };
}

/* 解開一幀，回傳還原後的畫面。 */
function h264DecodeFrame(decoder, nal) {
  const sps = decoder.sps;
  const reader = createBitReader(h264UnwrapNal(nal));
  const header = h264ReadSliceHeader(reader, nal[0] & 31, sps, decoder.pps);
  if (!header.isKeyFrame && decoder.reference === null) {
    throw new Error("影片缺少開頭的 I 幀，無法解碼。");
  }

  const picture = h264CreatePicture(sps.mbColumns, sps.mbRows, header.qp);
  const mb = decoder.macroblock;
  const mbCount = sps.mbColumns * sps.mbRows;
  let skipRun = 0;
  let hasReadRun = false;

  for (let index = 0; index < mbCount; index += 1) {
    const mbX = index % sps.mbColumns;
    const mbY = Math.floor(index / sps.mbColumns);
    h264ClearLevels(mb);
    mb.motionX = 0;
    mb.motionY = 0;

    if (!header.isKeyFrame && !hasReadRun) {
      skipRun = h264ReadUnsigned(reader); // 接下來連續幾個 SKIP
      hasReadRun = true;
    }
    if (!header.isKeyFrame && skipRun > 0) {
      skipRun -= 1;
      mb.type = H264_MB_SKIP;
      const motion = h264SkipMotion(picture, mbX, mbY);
      mb.motionX = motion.x;
      mb.motionY = motion.y;
    } else {
      hasReadRun = false;
      h264ReadMacroblock(reader, picture, mb, mbX, mbY, header.isKeyFrame);
    }

    if (h264IsIntra(mb.type)) {
      h264DecodeIntra(picture, mb, mbX, mbY);
    } else {
      h264DecodeInter(picture, decoder.reference, mb, mbX, mbY);
    }
    h264StoreMacroblockInfo(picture, mb, mbX, mbY);
  }
  if (bitReaderIsPastEnd(reader)) {
    throw new Error("影片資料不完整。");
  }

  h264DeblockPicture(picture);
  decoder.reference = picture;
  return picture;
}

/* 做出幀內預測，再加上殘差。 */
function h264DecodeIntra(picture, mb, mbX, mbY) {
  if (mb.type === H264_MB_INTRA4) {
    for (let block = 0; block < 16; block += 1) {
      const neighbors = h264LoadNeighbors(picture, mbX, mbY, block);
      h264PredictIntra4(neighbors, mb.intra4Modes[block], h264Intra4Prediction);
      h264ReconstructIntra4Block(picture, mb, mbX, mbY, block, h264Intra4Prediction);
    }
  } else {
    h264PredictIntra16(picture.y, picture.width, mbX, mbY, mb.intra16Mode, h264LumaPrediction);
    h264ReconstructLuma(picture, mb, mbX, mbY, h264LumaPrediction);
  }
  const stride = picture.width / 2;
  h264PredictIntraChroma(picture.u, stride, mbX, mbY, mb.chromaMode, h264ChromaPredictions[0]);
  h264PredictIntraChroma(picture.v, stride, mbX, mbY, mb.chromaMode, h264ChromaPredictions[1]);
  h264ReconstructChroma(picture, mb, mbX, mbY, 0, h264ChromaPredictions[0]);
  h264ReconstructChroma(picture, mb, mbX, mbY, 1, h264ChromaPredictions[1]);
}

/* 用移動向量從前一幀取出預測，再加上殘差。 */
function h264DecodeInter(picture, reference, mb, mbX, mbY) {
  const x = mbX * 64 + mb.motionX;
  const y = mbY * 64 + mb.motionY;
  const chromaWidth = reference.width / 2;
  const chromaHeight = reference.height / 2;
  h264PredictLuma(reference, x, y, h264LumaPrediction);
  h264PredictChroma(reference.u, chromaWidth, chromaHeight, x, y, h264ChromaPredictions[0]);
  h264PredictChroma(reference.v, chromaWidth, chromaHeight, x, y, h264ChromaPredictions[1]);
  h264FinishInter(picture, mb, mbX, mbY);
}
