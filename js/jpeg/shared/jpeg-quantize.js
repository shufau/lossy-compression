/*
 * jpeg-quantize.js：JPEG 第 3 步，量化（失真主要發生在這裡）
 *
 * 量化就是「除以一個數再四捨五入」：
 *   係數 37，量化值 10  ->  存 4  ->  還原成 40，誤差 3
 *   係數  3，量化值 10  ->  存 0  ->  還原成  0，這個紋理就不見了
 * 除數越大，檔案越小、失真越大。
 */

/*
 * 依照品質 1 到 100 調整基準量化表。
 * 品質 50 用原表；越低就把除數放大，越高就把除數縮小。
 */
function jpegCreateQuantTable(baseTable, quality) {
  let scale;
  if (quality < 50) {
    scale = 5000 / quality;
  } else {
    scale = 200 - quality * 2;
  }

  const table = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    let value = Math.floor((baseTable[i] * scale + 50) / 100);
    if (value < 1) {
      value = 1; // 除數不能是 0
    }
    if (value > 255) {
      value = 255; // JPEG 基本格式每個值只用 1 byte 存
    }
    table[i] = value;
  }
  return table;
}

/*
 * 量化一個方塊，並依 Zigzag 順序存進 output（從 offset 開始放 64 個）。
 * 回傳變成 0 的係數個數，供畫面顯示統計。
 */
function jpegQuantizeBlock(coefficients, table, output, offset) {
  let zeroCount = 0;
  for (let k = 0; k < 64; k += 1) {
    const position = JPEG_ZIGZAG[k];
    const level = Math.round(coefficients[position] / table[position]);
    output[offset + k] = level;
    if (level === 0) {
      zeroCount += 1;
    }
  }
  return zeroCount;
}

/* 反量化：乘回量化值。四捨五入時丟掉的部分救不回來。 */
function jpegDequantizeBlock(levels, offset, table, coefficients) {
  for (let k = 0; k < 64; k += 1) {
    const position = JPEG_ZIGZAG[k];
    coefficients[position] = levels[offset + k] * table[position];
  }
}
