/*
 * photo-unpack.js：「照片」裡「解壓縮」的互動
 *
 * 使用自己寫的 jpegDecode 還原照片，不使用瀏覽器內建的圖片解碼。
 */

const photoUnpackState = {
  file: null,
  image: null // 解開的照片 { width, height, data }
};

/* 網站啟動時執行一次，設定每個按鈕要做的事。 */
function setupPhotoUnpack() {
  setupFileDrop("photo-unpack-stage", "photo-unpack-input", unpackPhotoFile);
  byId("photo-unpack-replace").addEventListener("click", function () {
    byId("photo-unpack-input").click();
  });
  byId("photo-unpack-download").addEventListener("click", function () {
    saveFile(new Blob([pngWrite(photoUnpackState.image)], { type: "image/png" }),
      baseName(photoUnpackState.file.name) + "_還原.png", "photo-unpack-status");
  });
}

/* 檢查檔案種類，正確才解壓縮。 */
function unpackPhotoFile(file) {
  showStatus("photo-unpack-status", "解壓縮中。", "info");
  file.arrayBuffer().then(function (buffer) {
    const bytes = new Uint8Array(buffer);
    const kind = detectCompressedKind(bytes);
    if (kind === "mp4") {
      showStatus("photo-unpack-status", "這是影片，請到「影片」的「解壓縮」打開。", "error");
      return;
    }
    if (kind !== "jpeg") {
      showStatus("photo-unpack-status", "這裡只能解開 JPEG（.jpg）檔案。", "error");
      return;
    }
    try {
      showUnpackedPhoto(file, bytes);
    } catch (error) {
      showStatus("photo-unpack-status", "無法解壓縮：" + error.message, "error");
    }
  });
}

/* 解開照片，畫到 canvas 並顯示數值。 */
function showUnpackedPhoto(file, bytes) {
  const startTime = performance.now();
  const image = jpegDecode(bytes);
  const seconds = (performance.now() - startTime) / 1000;
  photoUnpackState.file = file;
  photoUnpackState.image = image;

  const canvas = byId("photo-unpack-canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext("2d").putImageData(new ImageData(image.data, image.width, image.height), 0, 0);

  showUnpackNumbers("photo-unpack", {
    fileName: file.name,
    detail: image.width + " x " + image.height,
    compressedSize: bytes.length,
    restoredSize: image.width * image.height * 3, // RGB 各 1 byte
    seconds: seconds
  });
}
