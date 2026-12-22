/*
 * photo-compress.js：執行照片壓縮
 *
 * 流程：依設定縮放 -> 呼叫 jpegEncode 壓縮
 *       -> 用自己的 jpegDecode 解開 -> 比較前後差異，得到真正的失真
 */

/* 按下「壓縮照片」後執行，並處理按鈕與訊息。 */
function startPhotoCompression() {
  byId("photo-start").disabled = true;
  showStatus("photo-status", "壓縮中，大照片需要幾秒鐘。", "info");
  // 先讓瀏覽器把「壓縮中」畫出來，再開始計算
  setTimeout(function () {
    try {
      compressPhoto();
      showStatus("photo-status", "", "info");
    } catch (error) {
      showStatus("photo-status", "壓縮失敗：" + error.message, "error");
    }
    byId("photo-start").disabled = false;
  }, 50);
}

/* 真正的壓縮流程。 */
function compressPhoto() {
  // 依照設定縮放，取得要壓縮的像素
  const picture = photoState.picture;
  const maxSide = Number(byId("photo-size").value); // 0 代表原尺寸
  let scale = 1;
  const longSide = Math.max(picture.naturalWidth, picture.naturalHeight);
  if (maxSide > 0 && longSide > maxSide) {
    scale = maxSide / longSide;
  }
  const canvas = byId("photo-original");
  canvas.width = Math.max(1, Math.round(picture.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(picture.naturalHeight * scale));
  drawPhotoOnWhite(canvas, picture);
  const original = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);

  // 壓縮
  const startTime = performance.now();
  const result = jpegEncode(original, {
    quality: Number(byId("photo-quality").value),
    halveChroma: byId("photo-chroma").value === "half"
  });
  const seconds = (performance.now() - startTime) / 1000;

  // 用自己的解碼器解開，才能知道真正的失真
  const restored = jpegDecode(result.bytes);
  const counter = createDistortionCounter();
  distortionAddRgba(counter, original.data, restored.data);

  photoState.original = original;
  photoState.compressed = result.bytes;
  drawRestoredPhoto(restored);
  drawPhotoError(original, restored);
  showPhotoNumbers(result, distortionSummary(counter), seconds);
  setVisible("photo-results", true);
  setPhotoView("restored");
}
