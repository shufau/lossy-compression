/*
 * jpeg-encoder.js：JPEG 壓縮的主流程，把前面四步串起來
 *
 *   RGB 像素
 *     -> 1. 色彩轉換、色度縮減      jpeg-color.js
 *     -> 2. 切成 8x8 方塊做 DCT     jpeg-dct.js
 *     -> 3. 量化                    jpeg-quantize.js
 *     -> 4. 熵編碼                  jpeg-symbols.js、jpeg-huffman.js
 *     -> 加上檔頭，成為標準的 .jpg   jpeg-file-header.js
 *
 * 從 jpegEncode 開始讀即可。
 */

/*
 * 壓縮一張影像。
 *   image   { width, height, data }，data 是 RGBA 像素
 *   options { quality: 1 到 100, halveChroma: true 代表顏色縮小一半（4:2:0） }
 * 回傳 { bytes: 檔案內容, stats: 各步驟的統計數字 }
 */
function jpegEncode(image, options) {
  const lumaTable = jpegCreateQuantTable(JPEG_BASE_LUMA_TABLE, options.quality);
  const chromaTable = jpegCreateQuantTable(JPEG_BASE_CHROMA_TABLE, options.quality);

  // 步驟 1 到 3
  const layout = jpegCreateLayout(image, options.halveChroma);
  const components = jpegCreateComponents(image, layout, lumaTable, chromaTable);

  // 步驟 4，第一趟：只數每個符號出現幾次，用來建霍夫曼表
  // tables[0]、[1] 是亮度的 DC、AC，tables[2]、[3] 是色度的 DC、AC
  const frequencies = [];
  for (let i = 0; i < 4; i += 1) {
    frequencies.push(new Float64Array(256));
  }
  jpegScanComponents(components, layout, function (tableIndex, symbol) {
    frequencies[tableIndex][symbol] += 1;
  });

  const huffmans = [];
  const encodeTables = [];
  for (let i = 0; i < 4; i += 1) {
    huffmans.push(jpegBuildCodeLengths(frequencies[i]));
    encodeTables.push(jpegCreateEncodeTable(huffmans[i]));
  }

  // 步驟 4，第二趟：真正寫出位元
  const writer = createBitWriter();
  jpegScanComponents(components, layout, function (tableIndex, symbol, extraValue, extraBits) {
    const table = encodeTables[tableIndex];
    bitWriterPut(writer, table.codes[symbol], table.lengths[symbol]);
    if (extraBits > 0) {
      bitWriterPut(writer, extraValue, extraBits);
    }
  });
  bitWriterAlign(writer, 1); // JPEG 規定結尾用 1 補滿
  const scanBytes = jpegStuffBytes(bitWriterFinish(writer));

  const headerBytes = jpegBuildHeader(image, components, lumaTable, chromaTable, huffmans);
  const fileBytes = new Uint8Array(headerBytes.length + scanBytes.length + 2);
  fileBytes.set(headerBytes, 0);
  fileBytes.set(scanBytes, headerBytes.length);
  fileBytes[fileBytes.length - 2] = 0xff; // EOI：檔案結束標記
  fileBytes[fileBytes.length - 1] = 0xd9;

  return {
    bytes: fileBytes,
    stats: jpegCollectStats(components)
  };
}

/*
 * 決定方塊怎麼排。
 * MCU 是 JPEG 的最小編碼單位：
 *   4:2:0 時一個 MCU 是 16x16 像素（4 塊 Y、1 塊 Cb、1 塊 Cr）
 *   4:4:4 時一個 MCU 是 8x8 像素（Y、Cb、Cr 各 1 塊）
 */
function jpegCreateLayout(image, halveChroma) {
  let lumaSampling = 1;
  if (halveChroma) {
    lumaSampling = 2;
  }
  const mcuSize = 8 * lumaSampling;
  const mcuColumns = Math.ceil(image.width / mcuSize);
  const mcuRows = Math.ceil(image.height / mcuSize);
  return {
    lumaSampling: lumaSampling,
    mcuColumns: mcuColumns,
    mcuRows: mcuRows,
    paddedWidth: mcuColumns * mcuSize,
    paddedHeight: mcuRows * mcuSize
  };
}

/* 把影像拆成 Y、Cb、Cr，各自完成 DCT 與量化。 */
function jpegCreateComponents(image, layout, lumaTable, chromaTable) {
  const width = layout.paddedWidth;
  const height = layout.paddedHeight;
  const planes = jpegRgbaToPlanes(image.data, image.width, image.height, width, height);

  let chromaWidth = width;
  let chromaHeight = height;
  let blue = planes.blue;
  let red = planes.red;
  if (layout.lumaSampling === 2) {
    blue = jpegHalvePlane(planes.blue, width, height);
    red = jpegHalvePlane(planes.red, width, height);
    chromaWidth = width / 2;
    chromaHeight = height / 2;
  }

  return [
    jpegTransformPlane(planes.luma, width, height, lumaTable, layout.lumaSampling, 0),
    jpegTransformPlane(blue, chromaWidth, chromaHeight, chromaTable, 1, 1),
    jpegTransformPlane(red, chromaWidth, chromaHeight, chromaTable, 1, 1)
  ];
}

/* 對一整個平面的每個 8x8 方塊做 DCT 與量化。 */
function jpegTransformPlane(plane, width, height, table, sampling, tableId) {
  const blocksWide = width / 8;
  const blocksHigh = height / 8;
  const levels = new Int16Array(blocksWide * blocksHigh * 64);
  const pixels = new Float64Array(64);
  const coefficients = new Float64Array(64);
  let zeroCount = 0;

  for (let blockY = 0; blockY < blocksHigh; blockY += 1) {
    for (let blockX = 0; blockX < blocksWide; blockX += 1) {
      // 取出 8x8 像素，減 128 讓數值以 0 為中心
      for (let y = 0; y < 8; y += 1) {
        const row = (blockY * 8 + y) * width + blockX * 8;
        for (let x = 0; x < 8; x += 1) {
          pixels[y * 8 + x] = plane[row + x] - 128;
        }
      }
      jpegForwardDct(pixels, coefficients);
      const offset = (blockY * blocksWide + blockX) * 64;
      zeroCount += jpegQuantizeBlock(coefficients, table, levels, offset);
    }
  }
  return {
    levels: levels,
    blocksWide: blocksWide,
    blocksHigh: blocksHigh,
    sampling: sampling,
    tableId: tableId, // 0 用亮度的表，1 用色度的表
    zeroCount: zeroCount
  };
}

/* 收集各步驟的統計數字，給畫面顯示。 */
function jpegCollectStats(components) {
  let sampleCount = 0;
  let zeroCount = 0;
  for (let c = 0; c < components.length; c += 1) {
    sampleCount += components[c].levels.length;
    zeroCount += components[c].zeroCount;
  }
  return {
    blockCount: sampleCount / 64,
    // 色度縮減後，剩下的數值占原本 RGB 的百分比
    sampleKeptPercent: (components[0].levels.length + components[1].levels.length * 2) /
                       (components[0].levels.length * 3) * 100,
    zeroPercent: (zeroCount / sampleCount) * 100
  };
}
