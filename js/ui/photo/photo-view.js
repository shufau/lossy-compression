/*
 * photo-view.js：照片的檢視方式：原圖、壓縮後、左右對照、誤差圖
 */

/* ---------- 切換 ---------- */

/* view：original 原圖、restored 壓縮後、compare 左右對照、error 誤差圖 */
function setPhotoView(view) {
  photoState.view = view;
  const hasResult = photoState.compressed !== null;
  const buttons = document.querySelectorAll("#photo-views button");
  for (let i = 0; i < buttons.length; i += 1) {
    buttons[i].setAttribute("aria-pressed", String(buttons[i].value === view));
    buttons[i].disabled = !hasResult && buttons[i].value !== "original";
  }
  byId("photo-original").hidden = view === "restored" || view === "error";
  byId("photo-restored").hidden = view !== "restored" && view !== "compare";
  byId("photo-error").hidden = view !== "error";
  byId("photo-divider-row").hidden = view !== "compare";
  byId("photo-frame").classList.toggle("comparing", view === "compare");
  updatePhotoDivider();
}

/* 對照模式：壓縮後的圖疊在原圖上，只露出分隔線右邊的部分。 */
function updatePhotoDivider() {
  const percent = byId("photo-divider").value;
  let clip = "none";
  if (photoState.view === "compare") {
    clip = "inset(0 0 0 " + percent + "%)";
  }
  byId("photo-restored").style.clipPath = clip;
  byId("photo-line").style.left = percent + "%";
}

/* ---------- 畫出壓縮後與誤差圖 ---------- */

/* 畫出壓縮後的樣子。 */
function drawRestoredPhoto(restored) {
  const canvas = byId("photo-restored");
  canvas.width = restored.width;
  canvas.height = restored.height;
  const image = new ImageData(restored.data, restored.width, restored.height);
  canvas.getContext("2d").putImageData(image, 0, 0);
}

/*
 * 誤差圖：每個像素前後相差多少，畫成灰階。越亮代表失真越大。
 * 取 R、G、B 三個誤差中最大的一個，並放大 8 倍才看得清楚。
 */
function drawPhotoError(original, restored) {
  const canvas = byId("photo-error");
  canvas.width = original.width;
  canvas.height = original.height;
  const image = new ImageData(original.width, original.height);
  for (let i = 0; i < image.data.length; i += 4) {
    let largest = 0;
    for (let channel = 0; channel < 3; channel += 1) {
      const error = Math.abs(original.data[i + channel] - restored.data[i + channel]);
      largest = Math.max(largest, error);
    }
    image.data[i] = largest * 8;
    image.data[i + 1] = largest * 8;
    image.data[i + 2] = largest * 8;
    image.data[i + 3] = 255;
  }
  canvas.getContext("2d").putImageData(image, 0, 0);
}
