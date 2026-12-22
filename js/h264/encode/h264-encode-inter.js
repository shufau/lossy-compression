/*
 * h264-encode-inter.js：P 幀的巨集區塊：從 SKIP、動態補償、幀內預測中挑一種
 */

/* 依序嘗試 SKIP、動態補償、幀內預測，決定後把結果填進 mb。 */
function h264EncodeInterFrameMacroblock(encoder, picture, mb, mbX, mbY) {
  const source = encoder.source;
  const reference = encoder.reference;

  // 先試最省的 SKIP：照抄後如果殘差量化完全是 0，就不用再找了
  const skipMotion = h264SkipMotion(picture, mbX, mbY);
  h264PredictLuma(reference, mbX * 64 + skipMotion.x, mbY * 64 + skipMotion.y, h264LumaPrediction);
  const skipSad = h264SadBlock(source.y, source.width, mbX * 16, mbY * 16, 16, h264LumaPrediction);
  if (skipSad < 256 * 2 + encoder.lambda * 64) {
    h264QuantizeInter(encoder, picture, mb, mbX, mbY, skipMotion);
    if (mb.codedBlockPattern === 0) {
      mb.type = H264_MB_SKIP;
      h264FinishInter(picture, mb, mbX, mbY);
      return;
    }
    h264ClearLevels(mb);
  }

  // 尋找最好的移動向量
  const guess = h264GuessMotion(picture, mbX, mbY);
  const motion = h264SearchMotion(source, reference, mbX, mbY, guess, encoder.lambda);

  // 如果幀內預測猜得更準（例如新出現的物體），就改用幀內預測
  if (motion.cost > 256 * 3) {
    if (h264EncodeIntra(encoder, picture, mb, mbX, mbY, motion.cost)) {
      return;
    }
    h264ClearLevels(mb);
  }

  h264PredictLuma(reference, mbX * 64 + motion.x, mbY * 64 + motion.y, h264LumaPrediction);
  h264QuantizeInter(encoder, picture, mb, mbX, mbY, motion);
  if (mb.codedBlockPattern === 0 && motion.x === skipMotion.x && motion.y === skipMotion.y) {
    mb.type = H264_MB_SKIP;
  }
  h264FinishInter(picture, mb, mbX, mbY);
}

/* 亮度預測已經放在 h264LumaPrediction，這裡補上色度預測並量化殘差。 */
function h264QuantizeInter(encoder, picture, mb, mbX, mbY, motion) {
  const source = encoder.source;
  const reference = encoder.reference;
  const chromaWidth = reference.width / 2;
  const chromaHeight = reference.height / 2;
  mb.type = H264_MB_INTER;
  mb.motionX = motion.x;
  mb.motionY = motion.y;
  h264PredictChroma(reference.u, chromaWidth, chromaHeight,
    mbX * 64 + motion.x, mbY * 64 + motion.y, h264ChromaPredictions[0]);
  h264PredictChroma(reference.v, chromaWidth, chromaHeight,
    mbX * 64 + motion.x, mbY * 64 + motion.y, h264ChromaPredictions[1]);
  h264QuantizeLuma(source, mb, mbX, mbY, picture.qp);
  h264QuantizeChroma(source, mb, mbX, mbY, picture.qp);
}
