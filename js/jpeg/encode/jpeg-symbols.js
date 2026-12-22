/*
 * jpeg-symbols.js：把量化後的方塊變成一串符號，準備做霍夫曼編碼
 *
 *   DC（平均亮度）  只存和前一塊的差
 *   AC（紋理）      存「前面有幾個 0」和「這個值」，後面全是 0 時用一個記號帶過
 */

/*
 * 依照檔案規定的順序走過所有方塊，把每個方塊變成一串符號。
 * emit(tableIndex, symbol, extraValue, extraBits) 會在每個符號出現時被呼叫，
 * 第一趟拿來計數，第二趟拿來寫檔，兩趟共用同一份走訪邏輯。
 */
function jpegScanComponents(components, layout, emit) {
  const previousDc = [0, 0, 0];
  for (let mcuY = 0; mcuY < layout.mcuRows; mcuY += 1) {
    for (let mcuX = 0; mcuX < layout.mcuColumns; mcuX += 1) {
      for (let c = 0; c < components.length; c += 1) {
        const component = components[c];
        const sampling = component.sampling;
        for (let v = 0; v < sampling; v += 1) {
          for (let h = 0; h < sampling; h += 1) {
            const blockIndex = (mcuY * sampling + v) * component.blocksWide +
                               (mcuX * sampling + h);
            previousDc[c] = jpegEmitBlock(component.levels, blockIndex * 64,
              previousDc[c], component.tableId * 2, emit);
          }
        }
      }
    }
  }
}

/* 把一個量化後的方塊轉成符號。回傳這一塊的 DC，給下一塊預測用。 */
function jpegEmitBlock(levels, offset, previousDc, dcTableIndex, emit) {
  const acTableIndex = dcTableIndex + 1;

  // DC（平均亮度）用預測：只存和前一塊的差，這就是教材的 DPCM
  const difference = levels[offset] - previousDc;
  const dcBits = jpegCountBits(difference);
  emit(dcTableIndex, dcBits, jpegToExtraBits(difference, dcBits), dcBits);

  // AC（紋理）：記「前面有幾個 0」加上「這個值要幾個位元」
  let zeroRun = 0;
  for (let k = 1; k < 64; k += 1) {
    const level = levels[offset + k];
    if (level === 0) {
      zeroRun += 1;
    } else {
      while (zeroRun >= 16) {
        emit(acTableIndex, 0xf0, 0, 0); // ZRL：連續 16 個 0
        zeroRun -= 16;
      }
      const bits = jpegCountBits(level);
      emit(acTableIndex, zeroRun * 16 + bits, jpegToExtraBits(level, bits), bits);
      zeroRun = 0;
    }
  }
  if (zeroRun > 0) {
    emit(acTableIndex, 0x00, 0, 0); // EOB：後面全部都是 0
  }
  return levels[offset];
}

/* 表示 value 的絕對值需要幾個位元，例如 5 需要 3 個。 */
function jpegCountBits(value) {
  let magnitude = Math.abs(value);
  let bits = 0;
  while (magnitude > 0) {
    bits += 1;
    magnitude = magnitude >> 1;
  }
  return bits;
}

/* JPEG 的負數寫法：-5 用 3 個位元存成 5 的反相，也就是 010。 */
function jpegToExtraBits(value, bits) {
  if (value < 0) {
    return value + (1 << bits) - 1;
  }
  return value;
}
