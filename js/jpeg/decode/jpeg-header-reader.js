/*
 * jpeg-header-reader.js：讀取 .jpg 檔頭裡的表格與影像大小
 *
 * 結果都存進 state（由 jpeg-decoder.js 的 jpegDecode 建立）。
 */

/* DQT：讀量化表。檔案裡是 Zigzag 順序，要放回原本位置。 */
function jpegReadQuantTables(bytes, start, end, state) {
  let position = start;
  while (position < end) {
    const precision = bytes[position] >> 4; // 0：每個值 1 byte，1：每個值 2 bytes
    const id = bytes[position] & 15;
    position += 1;
    const table = new Uint16Array(64);
    for (let k = 0; k < 64; k += 1) {
      if (precision === 0) {
        table[JPEG_ZIGZAG[k]] = bytes[position];
        position += 1;
      } else {
        table[JPEG_ZIGZAG[k]] = bytes[position] * 256 + bytes[position + 1];
        position += 2;
      }
    }
    state.quantTables[id] = table;
  }
}

/* DHT：讀霍夫曼表，轉成查詢表。 */
function jpegReadHuffmanTables(bytes, start, end, state) {
  let position = start;
  while (position < end) {
    const isAc = (bytes[position] >> 4) === 1;
    const id = bytes[position] & 15;
    position += 1;
    const counts = [0];
    let total = 0;
    for (let length = 1; length <= 16; length += 1) {
      counts.push(bytes[position]);
      total += bytes[position];
      position += 1;
    }
    const symbols = bytes.slice(position, position + total);
    position += total;
    const lookup = jpegCreateDecodeTable({ counts: counts, symbols: symbols });
    if (isAc) {
      state.acTables[id] = lookup;
    } else {
      state.dcTables[id] = lookup;
    }
  }
}

/* SOF0：讀影像大小，並準備好每個平面的記憶體。 */
function jpegReadFrameHeader(bytes, start) {
  const precision = bytes[start];
  const height = bytes[start + 1] * 256 + bytes[start + 2];
  const width = bytes[start + 3] * 256 + bytes[start + 4];
  const componentCount = bytes[start + 5];
  if (precision !== 8 || width === 0 || height === 0) {
    throw new Error("不支援這種 JPEG 的位元深度或大小。");
  }
  if (componentCount !== 1 && componentCount !== 3) {
    throw new Error("只支援灰階或彩色 JPEG，不支援 CMYK。");
  }

  const components = [];
  let maxHorizontal = 1;
  let maxVertical = 1;
  for (let c = 0; c < componentCount; c += 1) {
    const at = start + 6 + c * 3;
    const component = {
      id: bytes[at],
      horizontal: bytes[at + 1] >> 4,
      vertical: bytes[at + 1] & 15,
      quantId: bytes[at + 2],
      dcId: 0,
      acId: 0
    };
    if (componentCount === 1) {
      component.horizontal = 1; // 灰階只有一個平面，不需要取樣倍率
      component.vertical = 1;
    }
    maxHorizontal = Math.max(maxHorizontal, component.horizontal);
    maxVertical = Math.max(maxVertical, component.vertical);
    components.push(component);
  }

  const mcuColumns = Math.ceil(width / (8 * maxHorizontal));
  const mcuRows = Math.ceil(height / (8 * maxVertical));
  for (let c = 0; c < componentCount; c += 1) {
    const component = components[c];
    component.stride = mcuColumns * component.horizontal * 8;
    component.plane = new Uint8Array(component.stride * mcuRows * component.vertical * 8);
  }
  return {
    width: width,
    height: height,
    components: components,
    maxHorizontal: maxHorizontal,
    maxVertical: maxVertical,
    mcuColumns: mcuColumns,
    mcuRows: mcuRows
  };
}

/* SOS：每個平面要用哪一張霍夫曼表。 */
function jpegReadScanHeader(bytes, start, state) {
  if (state.frame === null) {
    throw new Error("JPEG 檔案缺少影像大小資訊。");
  }
  const count = bytes[start];
  if (count !== state.frame.components.length) {
    throw new Error("不支援把各顏色分開存放的 JPEG。");
  }
  for (let i = 0; i < count; i += 1) {
    const id = bytes[start + 1 + i * 2];
    const tables = bytes[start + 2 + i * 2];
    for (let c = 0; c < count; c += 1) {
      if (state.frame.components[c].id === id) {
        state.frame.components[c].dcId = tables >> 4;
        state.frame.components[c].acId = tables & 15;
      }
    }
  }
}
