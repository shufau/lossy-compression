/*
 * h264-encode-intra.js：用幀內預測壓縮一個巨集區塊
 *
 * 每種模式都試一次，用 SAD（逐點相減再加總）挑最像的。
 * 預測的算法在 h264-intra16.js 與 h264-intra4.js。
 */

/* 重複使用的暫存區：正在嘗試的預測，以及 4x4 小塊目前最好的預測。 */
const h264IntraCandidate = new Int32Array(256);
const h264Intra4Best = new Int32Array(16);

/*
 * 用幀內預測編碼。如果代價不比 costLimit 低，就放棄並回傳 false。
 */
function h264EncodeIntra(encoder, picture, mb, mbX, mbY, costLimit) {
  const source = encoder.source;
  mb.motionX = 0;
  mb.motionY = 0;

  // 先試 16x16 的 4 種模式
  let bestMode = 2;
  let bestCost = Infinity;
  for (let mode = 0; mode < 4; mode += 1) {
    if (h264CanUseIntra16Mode(mode, mbX, mbY)) {
      h264PredictIntra16(picture.y, picture.width, mbX, mbY, mode, h264IntraCandidate);
      const cost = h264SadBlock(source.y, source.width, mbX * 16, mbY * 16, 16, h264IntraCandidate);
      if (cost < bestCost) {
        bestCost = cost;
        bestMode = mode;
      }
    }
  }

  if (costLimit !== Infinity) {
    bestCost += encoder.lambda * 12; // P 幀裡改用幀內預測，通常要多花位元存殘差
  }

  // 平坦的區域 16x16 就夠了；細節多的地方再試 4x4
  const intra4Overhead = encoder.lambda * 24; // 4x4 要多存 16 個模式
  let intra4Cost = Infinity;
  if (bestCost > 256 + intra4Overhead) {
    intra4Cost = h264EncodeIntra4(encoder, picture, mb, mbX, mbY) + intra4Overhead;
    if (costLimit !== Infinity) {
      intra4Cost += encoder.lambda * 12;
    }
  }
  if (Math.min(bestCost, intra4Cost) >= costLimit) {
    return false;
  }

  if (intra4Cost < bestCost) {
    mb.type = H264_MB_INTRA4;
  } else {
    h264ClearLevels(mb);
    mb.type = H264_MB_INTRA16;
    mb.intra16Mode = bestMode;
    h264PredictIntra16(picture.y, picture.width, mbX, mbY, bestMode, h264LumaPrediction);
    h264QuantizeLuma(source, mb, mbX, mbY, picture.qp);
    h264ReconstructLuma(picture, mb, mbX, mbY, h264LumaPrediction);
  }
  h264EncodeIntraChroma(encoder, picture, mb, mbX, mbY);
  encoder.stats.intraCount += 1;
  return true;
}

/* 4x4 模式：每個小塊從 9 種方向中挑最像的，還原後才輪到下一塊。回傳總代價。 */
function h264EncodeIntra4(encoder, picture, mb, mbX, mbY) {
  const source = encoder.source;
  let totalCost = 0;
  mb.type = H264_MB_INTRA4;
  mb.codedBlockPattern = 0;
  for (let block = 0; block < 16; block += 1) {
    const left = mbX * 16 + H264_BLOCK_X[block] * 4;
    const top = mbY * 16 + H264_BLOCK_Y[block] * 4;
    const neighbors = h264LoadNeighbors(picture, mbX, mbY, block);
    const guess = h264GuessIntra4Mode(picture, mbX, mbY, block);

    let bestMode = 2;
    let bestCost = Infinity;
    for (let mode = 0; mode < 9; mode += 1) {
      if (h264CanUseIntra4Mode(mode, neighbors)) {
        h264PredictIntra4(neighbors, mode, h264Intra4Prediction);
        let cost = h264SadBlock(source.y, source.width, left, top, 4, h264Intra4Prediction);
        if (mode !== guess) {
          cost += encoder.lambda * 3; // 沒猜中模式要多花 3 個位元
        }
        if (cost < bestCost) {
          bestCost = cost;
          bestMode = mode;
          h264Intra4Best.set(h264Intra4Prediction);
        }
      }
    }
    totalCost += bestCost;
    mb.intra4Modes[block] = bestMode;

    // 立刻記下模式，下一個小塊要用來猜
    const stride = picture.mbColumns * 4;
    picture.intra4Modes[(top / 4) * stride + left / 4] = bestMode;

    h264LoadResidual(source.y, source.width, left, top, h264Intra4Best, 0, 4);
    h264ForwardTransform(h264EncodeBlock);
    const count = h264QuantizeBlock(h264EncodeBlock, picture.qp, true, 0, mb.lumaLevels, block * 16);
    if (count > 0) {
      mb.codedBlockPattern = mb.codedBlockPattern | (1 << (block >> 2));
    }
    h264ReconstructIntra4Block(picture, mb, mbX, mbY, block, h264Intra4Best);
  }
  return totalCost;
}

/* 從 4 種模式中挑出色度最像的，U 與 V 必須使用同一種。 */
function h264EncodeIntraChroma(encoder, picture, mb, mbX, mbY) {
  const source = encoder.source;
  const stride = picture.width / 2;
  let bestMode = 0;
  let bestCost = Infinity;
  for (let mode = 0; mode < 4; mode += 1) {
    if (h264CanUseChromaMode(mode, mbX, mbY)) {
      h264PredictIntraChroma(picture.u, stride, mbX, mbY, mode, h264IntraCandidate);
      let cost = h264SadBlock(source.u, stride, mbX * 8, mbY * 8, 8, h264IntraCandidate);
      h264PredictIntraChroma(picture.v, stride, mbX, mbY, mode, h264IntraCandidate);
      cost += h264SadBlock(source.v, stride, mbX * 8, mbY * 8, 8, h264IntraCandidate);
      if (cost < bestCost) {
        bestCost = cost;
        bestMode = mode;
      }
    }
  }
  mb.chromaMode = bestMode;
  h264PredictIntraChroma(picture.u, stride, mbX, mbY, bestMode, h264ChromaPredictions[0]);
  h264PredictIntraChroma(picture.v, stride, mbX, mbY, bestMode, h264ChromaPredictions[1]);
  h264QuantizeChroma(source, mb, mbX, mbY, picture.qp);
  h264ReconstructChroma(picture, mb, mbX, mbY, 0, h264ChromaPredictions[0]);
  h264ReconstructChroma(picture, mb, mbX, mbY, 1, h264ChromaPredictions[1]);
}
