/*
 * h264-write-macroblock.js：把一個巨集區塊寫成位元
 *
 * 順序是：預測方式 -> 移動向量或幀內模式 -> 哪些區域有殘差 -> 量化後的係數
 * 解碼端 h264-read-macroblock.js 用完全相同的順序讀回來。
 */

/* 把 mb 裡的內容依標準的順序寫出去。 */
function h264WriteMacroblock(writer, picture, mb, mbX, mbY, isKeyFrame) {
  // P 幀裡，0 到 4 留給動態補償，幀內預測的編號要往後移 5
  let intraOffset = 5;
  if (isKeyFrame) {
    intraOffset = 0;
  }
  const lumaPattern = mb.codedBlockPattern & 15;
  const chromaPattern = mb.codedBlockPattern >> 4;

  if (mb.type === H264_MB_INTER) {
    h264WriteUnsigned(writer, 0);
    const guess = h264GuessMotion(picture, mbX, mbY);
    h264WriteSigned(writer, mb.motionX - guess.x); // 只存和猜測的差
    h264WriteSigned(writer, mb.motionY - guess.y);
    h264WriteUnsigned(writer, H264_CBP_INTER.indexOf(mb.codedBlockPattern));
  } else if (mb.type === H264_MB_INTRA4) {
    h264WriteUnsigned(writer, intraOffset);
    h264WriteIntra4Modes(writer, picture, mb, mbX, mbY);
    h264WriteUnsigned(writer, mb.chromaMode);
    h264WriteUnsigned(writer, H264_CBP_INTRA.indexOf(mb.codedBlockPattern));
  } else {
    // INTRA16 把模式與 codedBlockPattern 合併成一個編號
    let code = 1 + mb.intra16Mode + chromaPattern * 4;
    if (lumaPattern !== 0) {
      code += 12;
    }
    h264WriteUnsigned(writer, intraOffset + code);
    h264WriteUnsigned(writer, mb.chromaMode);
  }

  if (mb.codedBlockPattern !== 0 || mb.type === H264_MB_INTRA16) {
    h264WriteSigned(writer, 0); // QP 和前一塊相同
    h264CodeResidual(picture, mb, mbX, mbY, function (levels, offset, count, context) {
      return h264WriteCoefficients(writer, levels, offset, count, context);
    });
  }
}

/* 寫出 16 個小塊的預測模式。先猜一個，猜中只要 1 個位元。 */
function h264WriteIntra4Modes(writer, picture, mb, mbX, mbY) {
  for (let block = 0; block < 16; block += 1) {
    const guess = h264GuessIntra4Mode(picture, mbX, mbY, block);
    const mode = mb.intra4Modes[block];
    if (mode === guess) {
      bitWriterPut(writer, 1, 1); // 猜中了
    } else {
      bitWriterPut(writer, 0, 1);
      if (mode < guess) {
        bitWriterPut(writer, mode, 3);
      } else {
        bitWriterPut(writer, mode - 1, 3); // 跳過已知不是答案的 guess
      }
    }
  }
}
