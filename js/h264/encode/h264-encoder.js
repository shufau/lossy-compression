/*
 * h264-encoder.js：H.264 壓縮的主流程
 *
 *   一幀畫面
 *     -> 轉成 Y、U、V                          h264-color.js
 *     -> 切成 16x16 巨集區塊，每塊依序：
 *          1. 預測：幀內或動態補償，挑比較像的   h264-encode-intra.js、h264-encode-inter.js
 *          2. 轉換：殘差做 4x4 整數 DCT         h264-transform.js
 *          3. 量化：依 QP 捨去細節              h264-quantize.js
 *          4. 熵編碼：寫成位元                  h264-write-macroblock.js、h264-cavlc.js
 *          還原這一塊，給後面的區塊參考          h264-reconstruct.js
 *     -> 整張畫面去方塊                         h264-deblock.js
 *     -> 留下來當下一幀的參考畫面
 *
 * 使用方式：
 *   const encoder = h264CreateEncoder({ width, height, fps, qp });
 *   const frame = h264EncodeFrame(encoder, rgba);   每一幀呼叫一次
 *
 * 只使用 I 幀與 P 幀。B 幀需要先存下未來的畫面再回頭編碼，這裡沒有實作。
 */

/* 建立編碼器。options 是 { width, height, fps, qp }。 */
function h264CreateEncoder(options) {
  const settings = {
    width: options.width,
    height: options.height,
    fps: options.fps,
    mbColumns: Math.ceil(options.width / 16),
    mbRows: Math.ceil(options.height / 16)
  };
  return {
    settings: settings,
    qp: options.qp,
    // 一個位元「值多少失真」。QP 越大越想省位元
    lambda: Math.max(1, Math.round(Math.pow(2, (options.qp - 12) / 6))),
    keyFrameInterval: options.fps * 2, // 每 2 秒一個 I 幀，方便跳轉
    frameIndex: 0,
    frameNumber: 0,
    keyFrameId: 0,
    reference: null,                   // 前一幀還原後的畫面
    source: h264CreatePicture(settings.mbColumns, settings.mbRows, options.qp),
    macroblock: h264CreateMacroblock(),
    sps: h264WriteSps(settings),
    pps: h264WritePps(),
    stats: {
      frameCount: 0, keyFrameCount: 0,
      intraCount: 0, interCount: 0, skipCount: 0,
      coefficientCount: 0, nonZeroCount: 0
    }
  };
}

/* 壓縮一幀。回傳 { nal, isKeyFrame, picture }，picture 是還原後的畫面。 */
function h264EncodeFrame(encoder, rgba) {
  const settings = encoder.settings;
  h264RgbaToPicture(rgba, settings.width, settings.height, encoder.source);

  const isKeyFrame = encoder.frameIndex % encoder.keyFrameInterval === 0;
  if (isKeyFrame) {
    encoder.frameNumber = 0;
    encoder.keyFrameId += 1;
  }
  const picture = h264CreatePicture(settings.mbColumns, settings.mbRows, encoder.qp);
  const writer = createBitWriter();
  h264WriteSliceHeader(writer, {
    isKeyFrame: isKeyFrame,
    frameNumber: encoder.frameNumber,
    keyFrameId: encoder.keyFrameId,
    qp: encoder.qp
  });

  let skipRun = 0; // 目前連續幾個 SKIP
  for (let mbY = 0; mbY < settings.mbRows; mbY += 1) {
    for (let mbX = 0; mbX < settings.mbColumns; mbX += 1) {
      const mb = encoder.macroblock;
      h264ClearLevels(mb);
      if (isKeyFrame) {
        h264EncodeIntra(encoder, picture, mb, mbX, mbY, Infinity);
      } else {
        h264EncodeInterFrameMacroblock(encoder, picture, mb, mbX, mbY);
      }

      if (mb.type === H264_MB_SKIP) {
        skipRun += 1;
        encoder.stats.skipCount += 1;
      } else {
        if (!isKeyFrame) {
          h264WriteUnsigned(writer, skipRun);
          skipRun = 0;
        }
        h264WriteMacroblock(writer, picture, mb, mbX, mbY, isKeyFrame);
      }
      h264CountLevels(encoder.stats, mb);
      h264StoreMacroblockInfo(picture, mb, mbX, mbY);
    }
  }
  if (skipRun > 0) {
    h264WriteUnsigned(writer, skipRun);
  }

  h264DeblockPicture(picture);

  let nalType = H264_NAL_P_FRAME;
  if (isKeyFrame) {
    nalType = H264_NAL_I_FRAME;
    encoder.stats.keyFrameCount += 1;
  }
  encoder.reference = picture;
  encoder.frameIndex += 1;
  encoder.frameNumber += 1;
  encoder.stats.frameCount += 1;
  return {
    nal: h264FinishNal(writer, nalType),
    isKeyFrame: isKeyFrame,
    picture: picture
  };
}

/* 統計量化後有多少係數變成 0，給畫面顯示。 */
function h264CountLevels(stats, mb) {
  stats.coefficientCount += 384; // 256 個亮度 + 128 個色度
  if (mb.type === H264_MB_INTER) {
    stats.interCount += 1;
  }
  if (mb.type === H264_MB_SKIP) {
    return;
  }
  const groups = [mb.lumaLevels, mb.lumaDcLevels, mb.chromaDcLevels, mb.chromaAcLevels];
  for (let g = 0; g < groups.length; g += 1) {
    const levels = groups[g];
    for (let i = 0; i < levels.length; i += 1) {
      if (levels[i] !== 0) {
        stats.nonZeroCount += 1;
      }
    }
  }
}
