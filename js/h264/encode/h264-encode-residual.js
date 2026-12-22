/*
 * h264-encode-residual.js：把殘差（原始 - 預測）做轉換與量化
 *
 * 一個巨集區塊有 16 個 4x4 亮度小塊，以及 U、V 各 4 個色度小塊。
 */

/* 重複使用的暫存區：正在處理的 4x4 小塊，以及各小塊的 DC。 */
const h264EncodeBlock = new Int32Array(16);
const h264EncodeDc = new Int32Array(16);

/* 殘差 = 原始 - 預測，取 4x4 放進 h264EncodeBlock。 */
function h264LoadResidual(plane, stride, left, top, prediction, predictionAt, predictionStride) {
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      h264EncodeBlock[y * 4 + x] = plane[(top + y) * stride + left + x] -
                                   prediction[predictionAt + y * predictionStride + x];
    }
  }
}

/* 整塊 16x16 亮度的殘差（INTRA16 與 INTER）。 */
function h264QuantizeLuma(source, mb, mbX, mbY, qp) {
  const isIntra16 = mb.type === H264_MB_INTRA16;
  let firstIndex = 0;
  if (isIntra16) {
    firstIndex = 1;
  }
  let pattern = 0;
  for (let block = 0; block < 16; block += 1) {
    const blockX = H264_BLOCK_X[block];
    const blockY = H264_BLOCK_Y[block];
    h264LoadResidual(source.y, source.width, mbX * 16 + blockX * 4, mbY * 16 + blockY * 4,
      h264LumaPrediction, blockY * 64 + blockX * 4, 16);
    h264ForwardTransform(h264EncodeBlock);
    if (isIntra16) {
      h264EncodeDc[blockY * 4 + blockX] = h264EncodeBlock[0];
    }
    const count = h264QuantizeBlock(h264EncodeBlock, qp, isIntra16, firstIndex,
      mb.lumaLevels, block * 16);
    if (count > 0) {
      pattern = pattern | (1 << (block >> 2));
    }
  }
  if (isIntra16) {
    h264QuantizeLumaDc(h264EncodeDc, qp, mb.lumaDcLevels);
    if (pattern !== 0) {
      pattern = 15; // INTRA16 只能全部存或全部不存
    }
  }
  mb.codedBlockPattern = pattern;
}

/* 兩個 8x8 色度的殘差，並把結果記進 codedBlockPattern。 */
function h264QuantizeChroma(source, mb, mbX, mbY, lumaQp) {
  const qp = H264_CHROMA_QP[lumaQp];
  const stride = source.width / 2;
  const isIntra = h264IsIntra(mb.type);
  const planes = [source.u, source.v];
  const shift = 16 + Math.floor(qp / 6);
  let dcRounding = Math.floor((1 << shift) / 6);
  if (isIntra) {
    dcRounding = Math.floor((1 << shift) / 3);
  }

  let dcCount = 0;
  let acCount = 0;
  for (let part = 0; part < 2; part += 1) {
    for (let block = 0; block < 4; block += 1) {
      const blockX = block % 2;
      const blockY = Math.floor(block / 2);
      h264LoadResidual(planes[part], stride, mbX * 8 + blockX * 4, mbY * 8 + blockY * 4,
        h264ChromaPredictions[part], blockY * 32 + blockX * 4, 8);
      h264ForwardTransform(h264EncodeBlock);
      h264EncodeDc[block] = h264EncodeBlock[0];
      acCount += h264QuantizeBlock(h264EncodeBlock, qp, isIntra, 1,
        mb.chromaAcLevels, (part * 4 + block) * 16);
    }
    h264Hadamard2x2(h264EncodeDc, 0);
    for (let block = 0; block < 4; block += 1) {
      const level = h264QuantizeValue(h264EncodeDc[block], H264_QUANT_SCALE[qp % 6][0],
        dcRounding, shift);
      mb.chromaDcLevels[part * 4 + block] = level;
      if (level !== 0) {
        dcCount += 1;
      }
    }
  }
  if (acCount > 0) {
    mb.codedBlockPattern = mb.codedBlockPattern | 32;
  } else if (dcCount > 0) {
    mb.codedBlockPattern = mb.codedBlockPattern | 16;
  }
}
