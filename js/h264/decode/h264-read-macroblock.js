/*
 * h264-read-macroblock.js：讀出一個巨集區塊（h264-write-macroblock.js 的反向）
 */

/* 讀出一個巨集區塊，填進 mb。順序和 h264WriteMacroblock 完全相同。 */
function h264ReadMacroblock(reader, picture, mb, mbX, mbY, isKeyFrame) {
  let code = h264ReadUnsigned(reader);
  if (!isKeyFrame) {
    if (code === 0) {
      mb.type = H264_MB_INTER;
      const guess = h264GuessMotion(picture, mbX, mbY);
      mb.motionX = guess.x + h264ReadSigned(reader);
      mb.motionY = guess.y + h264ReadSigned(reader);
      mb.codedBlockPattern = H264_CBP_INTER[h264ReadUnsigned(reader)];
      h264ReadResidual(reader, picture, mb, mbX, mbY);
      return;
    }
    if (code < 5) {
      throw new Error("這支影片使用較小的動態補償區塊，本網站只能解開由本網站壓縮的影片。");
    }
    code -= 5;
  }

  if (code === 0) {
    mb.type = H264_MB_INTRA4;
    h264ReadIntra4Modes(reader, picture, mb, mbX, mbY);
    mb.chromaMode = h264ReadUnsigned(reader);
    mb.codedBlockPattern = H264_CBP_INTRA[h264ReadUnsigned(reader)];
  } else if (code <= 24) {
    mb.type = H264_MB_INTRA16;
    const combined = code - 1;
    mb.intra16Mode = combined % 4;
    mb.codedBlockPattern = (Math.floor(combined / 4) % 3) * 16;
    if (combined >= 12) {
      mb.codedBlockPattern += 15;
    }
    mb.chromaMode = h264ReadUnsigned(reader);
  } else {
    throw new Error("H.264 資料損壞或使用未支援的區塊類型。");
  }
  h264ReadResidual(reader, picture, mb, mbX, mbY);
}

/* 讀出 16 個小塊的預測模式：1 代表猜中了，否則接著讀 3 個位元。 */
function h264ReadIntra4Modes(reader, picture, mb, mbX, mbY) {
  const stride = picture.mbColumns * 4;
  for (let block = 0; block < 16; block += 1) {
    const guess = h264GuessIntra4Mode(picture, mbX, mbY, block);
    let mode = guess;
    if (bitReaderGet(reader, 1) === 0) {
      mode = bitReaderGet(reader, 3);
      if (mode >= guess) {
        mode += 1;
      }
    }
    mb.intra4Modes[block] = mode;
    const x = mbX * 4 + H264_BLOCK_X[block];
    const y = mbY * 4 + H264_BLOCK_Y[block];
    picture.intra4Modes[y * stride + x] = mode;
  }
}

/* 讀出量化後的係數，存進 mb。 */
function h264ReadResidual(reader, picture, mb, mbX, mbY) {
  if (mb.codedBlockPattern === undefined) {
    throw new Error("H.264 資料損壞：殘差區域代碼不正確。");
  }
  if (mb.codedBlockPattern !== 0 || mb.type === H264_MB_INTRA16) {
    if (h264ReadSigned(reader) !== 0) {
      throw new Error("這支影片會中途改變 QP，本網站只能解開由本網站壓縮的影片。");
    }
    h264CodeResidual(picture, mb, mbX, mbY, function (levels, offset, count, context) {
      return h264ReadCoefficients(reader, levels, offset, count, context);
    });
  }
}
