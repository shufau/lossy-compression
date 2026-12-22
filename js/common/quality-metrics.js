/*
 * quality-metrics.js：計算失真率、MSE、SNR、PSNR、壓縮比與壓縮率
 *
 * MSE 與 SNR 對照教材 zip-sq.pdf 第 2、3 頁（Distortion criteria）：
 *   MSE  = 每個樣本誤差平方的平均
 *   SNR  = 10 * log10( 原始訊號平方的平均 / MSE )
 * PSNR 不在教材裡，是影像與影片最常用的畫質指標，算法和 SNR 相同，
 * 只是把「原始訊號平方的平均」換成「最大值 255 的平方」：
 *   PSNR = 10 * log10( 255 的平方 / MSE )
 *
 * 失真率是指「壓縮再解壓縮後，與原始資料相比的差異程度」。
 * 要把差異程度變成一個數字，這裡用「誤差能量占原始訊號能量的百分比」：
 *   失真率 = MSE / 原始訊號平方的平均 * 100%
 * 它就是 SNR 還沒取對數之前的倒數，所以 0% 代表完全沒有失真。
 */

/* ---------- 失真 ---------- */

/* 建立累計用的計數器，影片可以一幀一幀加進來。 */
function createDistortionCounter() {
  return {
    squaredErrorSum: 0, // 誤差平方的總和
    signalSum: 0,       // 原始訊號平方的總和
    sampleCount: 0      // 一共比較了幾個樣本
  };
}

/*
 * 比較兩張 RGBA 影像，只看 R、G、B，不看透明度 A。
 */
function distortionAddRgba(counter, original, restored) {
  let errorSum = 0;
  let signalSum = 0;
  for (let i = 0; i < original.length; i += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      const before = original[i + channel];
      const error = before - restored[i + channel];
      errorSum += error * error;
      signalSum += before * before;
    }
  }
  counter.squaredErrorSum += errorSum;
  counter.signalSum += signalSum;
  counter.sampleCount += (original.length / 4) * 3;
}

/*
 * 比較兩個灰階平面（影片的亮度 Y）。
 * 兩個平面每一列的寬度 stride 可以不同，只比較左上角 width x height 的範圍。
 */
function distortionAddPlane(counter, original, originalStride, restored, restoredStride, width, height) {
  let errorSum = 0;
  let signalSum = 0;
  for (let y = 0; y < height; y += 1) {
    const originalRow = y * originalStride;
    const restoredRow = y * restoredStride;
    for (let x = 0; x < width; x += 1) {
      const before = original[originalRow + x];
      const error = before - restored[restoredRow + x];
      errorSum += error * error;
      signalSum += before * before;
    }
  }
  counter.squaredErrorSum += errorSum;
  counter.signalSum += signalSum;
  counter.sampleCount += width * height;
}

/* 把累計的總和換算成各種失真數值。 */
function distortionSummary(counter) {
  const mse = counter.squaredErrorSum / counter.sampleCount;
  const signalPower = counter.signalSum / counter.sampleCount;
  const summary = {
    mse: mse,
    psnr: Infinity,          // 完全相同時，PSNR 是無限大
    snr: Infinity,
    distortionPercent: 0
  };
  if (mse > 0) {
    summary.psnr = 10 * Math.log10((255 * 255) / mse);
    if (signalPower > 0) {
      summary.snr = 10 * Math.log10(signalPower / mse);
      summary.distortionPercent = (mse / signalPower) * 100;
    } else {
      // 原圖全黑時沒有訊號能量可以當分母
      summary.snr = NaN;
      summary.distortionPercent = NaN;
    }
  }
  return summary;
}

/* ---------- 檔案大小 ---------- */

/*
 * 計算壓縮比與壓縮率。
 *   壓縮比 ratio       = 原檔案大小 / 壓縮後檔案大小
 *                        例如 20 代表 20:1，越大代表壓得越小
 *   壓縮率 ratePercent = (1 - 壓縮後檔案大小 / 原檔案大小) * 100
 *                        例如 95 代表省下 95% 的空間；負數代表檔案反而變大
 */
function compressionSummary(originalBytes, compressedBytes) {
  return {
    ratio: originalBytes / compressedBytes,
    ratePercent: (1 - compressedBytes / originalBytes) * 100
  };
}
