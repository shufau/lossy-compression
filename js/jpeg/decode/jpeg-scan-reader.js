/*
 * jpeg-scan-reader.js：解開 .jpg 的壓縮資料，還原成每個平面的像素
 *
 * 每個 8x8 方塊依序：讀出係數 -> 反量化 -> 反 DCT -> 放回平面
 */

/* 解開所有 MCU，結果直接寫進每個平面。 */
function jpegDecodeScan(bytes, start, state) {
  const frame = state.frame;
  const segments = jpegSplitScan(bytes, start);
  const levels = new Int32Array(64);
  const coefficients = new Float64Array(64);
  const pixels = new Float64Array(64);
  const previousDc = [0, 0, 0];

  let segmentIndex = 0;
  let reader = createBitReader(segments[0]);
  const mcuCount = frame.mcuColumns * frame.mcuRows;

  for (let mcu = 0; mcu < mcuCount; mcu += 1) {
    if (state.restartInterval > 0 && mcu > 0 && mcu % state.restartInterval === 0) {
      segmentIndex += 1;
      if (segmentIndex >= segments.length) {
        throw new Error("JPEG 資料不完整。");
      }
      reader = createBitReader(segments[segmentIndex]);
      previousDc.fill(0);
    }
    const mcuX = mcu % frame.mcuColumns;
    const mcuY = Math.floor(mcu / frame.mcuColumns);

    for (let c = 0; c < frame.components.length; c += 1) {
      const component = frame.components[c];
      for (let v = 0; v < component.vertical; v += 1) {
        for (let h = 0; h < component.horizontal; h += 1) {
          jpegReadBlock(reader, state, component, levels, previousDc[c]);
          previousDc[c] = levels[0];
          jpegDequantizeBlock(levels, 0, state.quantTables[component.quantId], coefficients);
          jpegInverseDct(coefficients, pixels);

          const left = (mcuX * component.horizontal + h) * 8;
          const top = (mcuY * component.vertical + v) * 8;
          jpegStoreBlock(pixels, component, left, top);
        }
      }
    }
  }
  if (bitReaderIsPastEnd(reader)) {
    throw new Error("JPEG 資料不完整。");
  }
}

/* 讀出一個方塊的 64 個量化後係數（Zigzag 順序）。 */
function jpegReadBlock(reader, state, component, levels, previousDc) {
  levels.fill(0);
  const dcBits = jpegReadSymbol(reader, state.dcTables[component.dcId]);
  // 解碼端也知道前一塊的 DC，加上差值就能還原
  levels[0] = previousDc + jpegReadExtraBits(reader, dcBits);

  let k = 1;
  while (k < 64) {
    const symbol = jpegReadSymbol(reader, state.acTables[component.acId]);
    const zeroRun = symbol >> 4;
    const bits = symbol & 15;
    if (bits === 0) {
      if (zeroRun !== 15) {
        break; // EOB：剩下的都是 0
      }
      k += 16; // ZRL：跳過 16 個 0
    } else {
      k += zeroRun;
      if (k > 63) {
        throw new Error("JPEG 資料損壞：係數位置超出範圍。");
      }
      levels[k] = jpegReadExtraBits(reader, bits);
      k += 1;
    }
  }
}

/* jpegToExtraBits 的反向：第一個位元是 0 代表負數。 */
function jpegReadExtraBits(reader, bits) {
  if (bits === 0) {
    return 0;
  }
  const value = bitReaderGet(reader, bits);
  if (value < (1 << (bits - 1))) {
    return value - (1 << bits) + 1;
  }
  return value;
}

/* 把還原的 8x8 像素（加回 128）放進平面。 */
function jpegStoreBlock(pixels, component, left, top) {
  for (let y = 0; y < 8; y += 1) {
    const row = (top + y) * component.stride + left;
    for (let x = 0; x < 8; x += 1) {
      component.plane[row + x] = clampToByte(pixels[y * 8 + x] + 128);
    }
  }
}

/*
 * 取出壓縮資料：移除 0xFF 後面補的 0x00，
 * 並在重新開始標記（RST，0xD0 到 0xD7）的地方切開。
 */
function jpegSplitScan(bytes, start) {
  const segments = [];
  let buffer = new Uint8Array(bytes.length - start);
  let length = 0;
  let position = start;
  while (position < bytes.length) {
    const value = bytes[position];
    if (value !== 0xff) {
      buffer[length] = value;
      length += 1;
      position += 1;
    } else {
      const next = bytes[position + 1];
      if (next === 0x00) {
        buffer[length] = 0xff;
        length += 1;
        position += 2;
      } else if (next >= 0xd0 && next <= 0xd7) {
        segments.push(buffer.slice(0, length));
        length = 0;
        position += 2;
      } else if (next === 0xff) {
        position += 1; // 多餘的填充
      } else {
        break; // 遇到其他標記，壓縮資料到此為止
      }
    }
  }
  segments.push(buffer.slice(0, length));
  return segments;
}
