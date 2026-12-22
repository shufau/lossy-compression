/*
 * jpeg-dct.js：JPEG 第 2 步，離散餘弦轉換（DCT）
 *
 * 對照教材 zip-transform.pdf 第 15、26 頁：
 *   正向：Θ = A X A 的轉置
 *   反向：X = A 的轉置 Θ A
 * X 是 8x8 像素，Θ 是 8x8 係數，A 是由餘弦波組成的 8x8 矩陣。
 *
 * 白話：把一塊 8x8 像素改寫成「64 種紋理各要多少」。
 * 左上角是整塊的平均亮度（DC），越往右下紋理越細（AC）。
 * 這一步只是換一種說法，幾乎不丟資料。
 */

/* 建立矩陣 A。第 0 列是平的，第 7 列變化最快。 */
function createDctMatrix() {
  const matrix = new Float64Array(64);
  for (let row = 0; row < 8; row += 1) {
    let scale = Math.sqrt(2 / 8);
    if (row === 0) {
      scale = Math.sqrt(1 / 8);
    }
    for (let column = 0; column < 8; column += 1) {
      matrix[row * 8 + column] =
        scale * Math.cos(((2 * column + 1) * row * Math.PI) / 16);
    }
  }
  return matrix;
}

const JPEG_DCT_MATRIX = createDctMatrix();
const jpegDctTemporary = new Float64Array(64); // 重複使用，避免每塊都配置記憶體

/* 正向 DCT。input、output 都是長度 64 的陣列（一列接一列）。 */
function jpegForwardDct(input, output) {
  const a = JPEG_DCT_MATRIX;
  const temporary = jpegDctTemporary;

  // 先算 temporary = A * X（直的方向）
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      let sum = 0;
      for (let k = 0; k < 8; k += 1) {
        sum += a[row * 8 + k] * input[k * 8 + column];
      }
      temporary[row * 8 + column] = sum;
    }
  }
  // 再算 output = temporary * A 的轉置（橫的方向）
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      let sum = 0;
      for (let k = 0; k < 8; k += 1) {
        sum += temporary[row * 8 + k] * a[column * 8 + k];
      }
      output[row * 8 + column] = sum;
    }
  }
}

/* 反向 DCT，把 64 個紋理份量加總回像素。 */
function jpegInverseDct(input, output) {
  const a = JPEG_DCT_MATRIX;
  const temporary = jpegDctTemporary;

  // temporary = A 的轉置 * Θ
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      let sum = 0;
      for (let k = 0; k < 8; k += 1) {
        sum += a[k * 8 + row] * input[k * 8 + column];
      }
      temporary[row * 8 + column] = sum;
    }
  }
  // output = temporary * A
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      let sum = 0;
      for (let k = 0; k < 8; k += 1) {
        sum += temporary[row * 8 + k] * a[k * 8 + column];
      }
      output[row * 8 + column] = sum;
    }
  }
}
