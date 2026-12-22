/*
 * result-boxes.js：顯示結果：數值方塊與「原始檔案與壓縮後的對比」，照片與影片共用
 */

/* ---------- 數值方塊 ---------- */

/*
 * 壓縮比與壓縮率的方塊。prefix 是 "photo" 或 "video"，
 * sizeNote 是接在算式後面的提示，例如「，含聲音」；沒有時傳空字串。
 */
function showCompressionNumbers(prefix, originalBytes, compressedBytes, sizeNote) {
  const compression = compressionSummary(originalBytes, compressedBytes);
  const before = formatBytes(originalBytes);
  const after = formatBytes(compressedBytes);
  setText(prefix + "-ratio", formatRatio(compression.ratio));
  setText(prefix + "-ratio-note", before + " ÷ " + after + sizeNote);
  setText(prefix + "-rate", formatPercent(compression.ratePercent));
  if (compression.ratePercent >= 0) {
    setText(prefix + "-rate-note", "(1 − " + after + " ÷ " + before + ") × 100" + sizeNote);
  } else {
    setText(prefix + "-rate-note", "負數代表檔案變大，通常是原檔已經壓縮過" + sizeNote);
  }
}

/*
 * 顯示解壓縮的數值。prefix 是 "photo-unpack" 或 "video-unpack"。
 * result { fileName, detail, compressedSize, restoredSize, seconds }
 */
function showUnpackNumbers(prefix, result) {
  setVisible(prefix + "-drop", false);
  setVisible(prefix + "-viewer", true);
  setVisible(prefix + "-results", true);
  setText(prefix + "-caption", result.fileName + "，" + result.detail + "，" + formatBytes(result.compressedSize));
  setText(prefix + "-before", formatBytes(result.compressedSize));
  setText(prefix + "-after", formatBytes(result.restoredSize));
  setText(prefix + "-grow", (result.restoredSize / result.compressedSize).toFixed(1) + " 倍");
  setText(prefix + "-time", result.seconds.toFixed(2) + " 秒");
  showStatus(prefix + "-status", "", "info");
}

/* ---------- 原始檔案與壓縮後的對比 ---------- */

/*
 * 顯示對比區。
 *   before { name, size, sizeLabel, items }
 *   after  同樣的格式；null 代表還沒壓縮
 * items 的每一項是 [項目, 內容] 或 [項目, 內容, 變化說明]。
 */
function showFileCompare(prefix, before, after) {
  setText(prefix + "-before-name", before.name);
  fillFileItems(prefix + "-before-items", before.items);
  setVisible(prefix + "-bars", after !== null);
  setVisible(prefix + "-waiting", after === null);
  setVisible(prefix + "-after-items", after !== null);
  setText(prefix + "-after-name", "");
  if (after === null) {
    return;
  }

  setText(prefix + "-after-name", after.name);
  fillFileItems(prefix + "-after-items", after.items);

  // 兩條長條依照檔案大小的比例顯示，較大的那一條最長。
  // 這裡只提供 0 到 1 的比例，實際寬度由 results.css 計算，好在後方留位置放數值
  const largest = Math.max(before.size, after.size);
  byId(prefix + "-before-bar").style.setProperty("--share", before.size / largest);
  byId(prefix + "-after-bar").style.setProperty("--share", after.size / largest);
  setText(prefix + "-before-label", before.sizeLabel);
  setText(prefix + "-before-size", formatBytes(before.size));
  setText(prefix + "-after-size", formatBytes(after.size));
}

/* 檔名等文字來自使用者，所以一律用 textContent，不當成 HTML。 */
function fillFileItems(listId, items) {
  const list = byId(listId);
  list.textContent = "";
  for (let i = 0; i < items.length; i += 1) {
    const row = document.createElement("div");
    const label = document.createElement("dt");
    const value = document.createElement("dd");
    label.textContent = items[i][0];
    value.textContent = items[i][1];
    if (items[i].length > 2 && items[i][2] !== "") {
      const change = document.createElement("small");
      change.textContent = items[i][2];
      value.appendChild(change);
    }
    row.appendChild(label);
    row.appendChild(value);
    list.appendChild(row);
  }
}
