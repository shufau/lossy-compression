/*
 * photo-page.js：「照片」裡「壓縮」的起點：按鈕、上傳與預覽原圖
 *
 * 接下來的工作分在同一個資料夾的其他檔案：
 *   photo-compress.js  執行壓縮
 *   photo-view.js      原圖、壓縮後、左右對照、誤差圖
 *   photo-results.js   結果數值與對比區
 */

const photoState = {
  file: null,        // 使用者上傳的檔案
  picture: null,     // 瀏覽器載入後的 <img>
  original: null,    // 送進編碼器的像素 { width, height, data }
  compressed: null,  // 壓縮後的 .jpg 內容（Uint8Array）
  view: "original"
};

/* 網站啟動時執行一次，設定每個按鈕要做的事。 */
function setupPhotoPage() {
  setupFileDrop("photo-stage", "photo-input", loadPhoto);
  byId("photo-sample").addEventListener("click", function () {
    createSamplePhoto(loadPhoto);
  });
  byId("photo-replace").addEventListener("click", function () {
    byId("photo-input").click();
  });
  byId("photo-quality").addEventListener("input", function () {
    setText("photo-quality-value", byId("photo-quality").value);
  });
  byId("photo-form").addEventListener("submit", function (event) {
    event.preventDefault();
    startPhotoCompression();
  });
  byId("photo-download").addEventListener("click", function () {
    saveFile(new Blob([photoState.compressed], { type: "image/jpeg" }),
      baseName(photoState.file.name) + "_壓縮.jpg", "photo-status");
  });
  byId("photo-to-unpack").addEventListener("click", function () {
    const name = baseName(photoState.file.name) + "_壓縮.jpg";
    showView("photo-unpack");
    unpackPhotoFile(new File([photoState.compressed], name, { type: "image/jpeg" }));
  });

  const viewButtons = document.querySelectorAll("#photo-views button");
  for (let i = 0; i < viewButtons.length; i += 1) {
    viewButtons[i].addEventListener("click", function () {
      setPhotoView(viewButtons[i].value);
    });
  }
  byId("photo-divider").addEventListener("input", updatePhotoDivider);
}

/* 載入使用者選的照片。 */
function loadPhoto(file) {
  if (file.type.indexOf("video/") === 0) {
    showStatus("photo-status", "這是影片，請改到「影片」頁。", "error");
    return;
  }
  const url = URL.createObjectURL(file);
  const picture = new Image();
  picture.addEventListener("load", function () {
    URL.revokeObjectURL(url);
    photoState.file = file;
    photoState.picture = picture;
    photoState.compressed = null;
    showOriginalPhoto();
  });
  picture.addEventListener("error", function () {
    URL.revokeObjectURL(url);
    showStatus("photo-status", "無法讀取「" + file.name + "」。請使用 JPG、PNG、WebP、AVIF、GIF 或 BMP。iPhone 的 HEIC 請先轉成 JPG。", "error");
  });
  picture.src = url;
}

/* 顯示原圖預覽，並清掉上一次的結果。 */
function showOriginalPhoto() {
  const picture = photoState.picture;
  const canvas = byId("photo-original");
  canvas.width = picture.naturalWidth;
  canvas.height = picture.naturalHeight;
  drawPhotoOnWhite(canvas, picture);

  setText("photo-caption", photoState.file.name + "，" + picture.naturalWidth + " x " +
    picture.naturalHeight + "，" + formatBytes(photoState.file.size));
  setVisible("photo-drop", false);
  setVisible("photo-viewer", true);
  setVisible("photo-results", false);
  setVisible("photo-info", true);
  showPhotoComparison(null);
  byId("photo-start").disabled = false;
  resetPhotoSteps();
  showStatus("photo-status", "", "info");
  setPhotoView("original");
}

/* JPEG 沒有透明度，透明的地方先鋪白色。 */
function drawPhotoOnWhite(canvas, picture) {
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
}
