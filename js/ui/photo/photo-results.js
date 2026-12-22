/*
 * photo-results.js：顯示照片的壓縮結果：數值方塊、對比區、四個步驟的統計
 */

/* 填入 8 個數值方塊與四個步驟的統計。 */
function showPhotoNumbers(result, distortion, seconds) {
  const original = photoState.original;
  const fileSize = result.bytes.length;

  showCompressionNumbers("photo", photoState.file.size, fileSize, "");
  setText("photo-distortion", formatPercent(distortion.distortionPercent));
  setText("photo-psnr", formatDecibel(distortion.psnr));
  setText("photo-mse", distortion.mse.toFixed(2));
  setText("photo-snr", formatDecibel(distortion.snr));
  setText("photo-zero", result.stats.zeroPercent.toFixed(1) + "%");
  setText("photo-time", seconds.toFixed(2) + " 秒");
  showPhotoComparison({
    size: fileSize,
    width: original.width,
    height: original.height,
    chroma: byId("photo-chroma").value,
    quality: byId("photo-quality").value
  });

  setText("photo-step-1", "保留 " + result.stats.sampleKeptPercent.toFixed(0) + "% 的顏色樣本");
  setText("photo-step-2", result.stats.blockCount.toLocaleString() + " 個方塊");
  setText("photo-step-3", result.stats.zeroPercent.toFixed(1) + "% 的係數變成 0");
  setText("photo-step-4", formatBytes(fileSize));
}

/* 對比區。output 是 null 代表還沒壓縮，先只顯示原始檔案的資訊。 */
function showPhotoComparison(output) {
  const file = photoState.file;
  const width = photoState.picture.naturalWidth;
  const height = photoState.picture.naturalHeight;
  const pixels = width * height;
  const before = {
    name: file.name,
    size: file.size,
    sizeLabel: "原始檔案",
    items: [
      ["檔案大小", formatBytes(file.size)],
      ["尺寸", width + " x " + height],
      ["格式", formatFileType(file)],
      ["每像素位元數", (file.size * 8 / pixels).toFixed(2)]
    ]
  };
  if (output === null) {
    showFileCompare("photo", before, null);
    return;
  }

  const outputPixels = output.width * output.height;
  let sampling = "4:4:4";
  if (output.chroma === "half") {
    sampling = "4:2:0";
  }
  let sizeChange = "尺寸不變";
  if (output.width !== width || output.height !== height) {
    sizeChange = "像素" + formatChange(pixels, outputPixels);
  }
  showFileCompare("photo", before, {
    name: baseName(file.name) + "_壓縮.jpg",
    size: output.size,
    items: [
      ["檔案大小", formatBytes(output.size), formatChange(file.size, output.size)],
      ["尺寸", output.width + " x " + output.height, sizeChange],
      ["格式", "JPEG", "品質 " + output.quality + "，" + sampling],
      ["每像素位元數", (output.size * 8 / outputPixels).toFixed(2),
        formatChange(file.size / pixels, output.size / outputPixels)]
    ]
  });
}

/* 清空四個步驟的統計。 */
function resetPhotoSteps() {
  for (let i = 1; i <= 4; i += 1) {
    setText("photo-step-" + i, "");
  }
}
