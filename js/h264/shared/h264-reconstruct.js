/*
 * h264-reconstruct.js：由「預測 + 殘差」還原像素
 *
 * 對照教材 zip-video.pdf 第 6 頁：Original = Prediction + Residual
 *
 * 編碼器也必須做這件事：下一幀要參考的是「解碼端會看到的畫面」，
 * 而不是原始畫面，否則兩邊的參考不同，誤差會一直累積
 * （和教材 zip-diff.pdf 第 5、6 頁 DPCM 的道理一樣）。
 */

/* 重複使用的暫存區：一個 4x4 小塊的殘差，以及各小塊的 DC。 */
const h264Residual = new Int32Array(16);
const h264DcValues = new Int32Array(16);

/* 把殘差加到預測上，寫進畫面的 4x4 區域。 */
function h264AddResidual(plane, stride, left, top, prediction, predictionAt, predictionStride, residual) {
  for (let y = 0; y < 4; y += 1) {
    const row = (top + y) * stride + left;
    const from = predictionAt + y * predictionStride;
    for (let x = 0; x < 4; x += 1) {
      plane[row + x] = h264Clamp(prediction[from + x] + residual[y * 4 + x]);
    }
  }
}

/* INTRA4 的一個小塊：每塊還原後，下一塊才能拿它來預測。 */
function h264ReconstructIntra4Block(picture, mb, mbX, mbY, block, prediction) {
  h264DequantizeBlock(mb.lumaLevels, block * 16, picture.qp, 0, h264Residual);
  h264InverseTransform(h264Residual);
  h264AddResidual(picture.y, picture.width,
    mbX * 16 + H264_BLOCK_X[block] * 4, mbY * 16 + H264_BLOCK_Y[block] * 4,
    prediction, 0, 4, h264Residual);
}

/* INTRA16、INTER、SKIP 的整塊亮度。prediction 是 16x16。 */
function h264ReconstructLuma(picture, mb, mbX, mbY, prediction) {
  const hasSeparateDc = mb.type === H264_MB_INTRA16;
  if (hasSeparateDc) {
    h264DequantizeLumaDc(mb.lumaDcLevels, picture.qp, h264DcValues);
  }
  for (let block = 0; block < 16; block += 1) {
    const blockX = H264_BLOCK_X[block];
    const blockY = H264_BLOCK_Y[block];
    if (hasSeparateDc) {
      h264DequantizeBlock(mb.lumaLevels, block * 16, picture.qp, 1, h264Residual);
      h264Residual[0] = h264DcValues[blockY * 4 + blockX];
      h264InverseTransform(h264Residual);
    } else if ((mb.codedBlockPattern & (1 << (block >> 2))) !== 0) {
      h264DequantizeBlock(mb.lumaLevels, block * 16, picture.qp, 0, h264Residual);
      h264InverseTransform(h264Residual);
    } else {
      h264Residual.fill(0); // 沒有殘差，直接用預測
    }
    h264AddResidual(picture.y, picture.width, mbX * 16 + blockX * 4, mbY * 16 + blockY * 4,
      prediction, blockY * 64 + blockX * 4, 16, h264Residual);
  }
}

/* 色度。part 是 0（U）或 1（V），prediction 是 8x8。 */
function h264ReconstructChroma(picture, mb, mbX, mbY, part, prediction) {
  const qp = H264_CHROMA_QP[picture.qp];
  let plane = picture.u;
  if (part === 1) {
    plane = picture.v;
  }
  for (let i = 0; i < 4; i += 1) {
    h264DcValues[i] = mb.chromaDcLevels[part * 4 + i];
  }
  h264Hadamard2x2(h264DcValues, 0);
  const dcScale = H264_DEQUANT_SCALE[qp % 6][0];
  const shift = Math.floor(qp / 6);

  for (let block = 0; block < 4; block += 1) {
    const blockX = block % 2;
    const blockY = Math.floor(block / 2);
    h264DequantizeBlock(mb.chromaAcLevels, (part * 4 + block) * 16, qp, 1, h264Residual);
    h264Residual[0] = ((h264DcValues[block] * dcScale) << shift) >> 1;
    h264InverseTransform(h264Residual);
    h264AddResidual(plane, picture.width / 2, mbX * 8 + blockX * 4, mbY * 8 + blockY * 4,
      prediction, blockY * 32 + blockX * 4, 8, h264Residual);
  }
}

/* 動態補償與 SKIP：三個平面的預測都已經在暫存區，加上殘差完成還原。 */
function h264FinishInter(picture, mb, mbX, mbY) {
  h264ReconstructLuma(picture, mb, mbX, mbY, h264LumaPrediction);
  h264ReconstructChroma(picture, mb, mbX, mbY, 0, h264ChromaPredictions[0]);
  h264ReconstructChroma(picture, mb, mbX, mbY, 1, h264ChromaPredictions[1]);
}
