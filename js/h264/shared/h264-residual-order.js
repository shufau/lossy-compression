/*
 * h264-residual-order.js：依標準規定的順序，走過一個巨集區塊的所有係數
 */

/*
 * 依標準規定的順序走過所有係數區塊。
 * coder 是寫入或讀取的函式，格式是 coder(levels, offset, count, context)，
 * 並回傳非零個數。這樣順序只寫一次，編碼端與解碼端不會不一致。
 */
function h264CodeResidual(picture, mb, mbX, mbY, coder) {
  const lumaPattern = mb.codedBlockPattern & 15;  // 4 個 8x8 亮度區域
  const chromaPattern = mb.codedBlockPattern >> 4; // 0 沒有，1 只有 DC，2 DC 與 AC
  const lumaStride = picture.mbColumns * 4;
  const chromaStride = picture.mbColumns * 2;

  if (mb.type === H264_MB_INTRA16) {
    const context = h264NeighborContext(picture.lumaTotals, lumaStride, mbX * 4, mbY * 4);
    coder(mb.lumaDcLevels, 0, 16, context);
  }

  for (let block = 0; block < 16; block += 1) {
    const x = mbX * 4 + H264_BLOCK_X[block];
    const y = mbY * 4 + H264_BLOCK_Y[block];
    let total = 0;
    if ((lumaPattern & (1 << (block >> 2))) !== 0) {
      const context = h264NeighborContext(picture.lumaTotals, lumaStride, x, y);
      if (mb.type === H264_MB_INTRA16) {
        total = coder(mb.lumaLevels, block * 16 + 1, 15, context); // DC 已另外處理
      } else {
        total = coder(mb.lumaLevels, block * 16, 16, context);
      }
    }
    picture.lumaTotals[y * lumaStride + x] = total;
  }

  if (chromaPattern > 0) {
    coder(mb.chromaDcLevels, 0, 4, -1);
    coder(mb.chromaDcLevels, 4, 4, -1);
  }
  for (let block = 0; block < 8; block += 1) {
    let totals = picture.uTotals;
    if (block >= 4) {
      totals = picture.vTotals;
    }
    const x = mbX * 2 + (block % 2);
    const y = mbY * 2 + (Math.floor(block / 2) % 2);
    let total = 0;
    if (chromaPattern === 2) {
      const context = h264NeighborContext(totals, chromaStride, x, y);
      total = coder(mb.chromaAcLevels, block * 16 + 1, 15, context);
    }
    totals[y * chromaStride + x] = total;
  }
}

/* 左邊與上面小塊的非零個數平均，用來挑代碼表。 */
function h264NeighborContext(totals, stride, x, y) {
  const hasLeft = x > 0;
  const hasTop = y > 0;
  if (hasLeft && hasTop) {
    return (totals[y * stride + x - 1] + totals[(y - 1) * stride + x] + 1) >> 1;
  }
  if (hasLeft) {
    return totals[y * stride + x - 1];
  }
  if (hasTop) {
    return totals[(y - 1) * stride + x];
  }
  return 0;
}
