/*
 * page-tools.js：操作網頁元素，並把數字變成好讀的文字
 */

/* ---------- 網頁元素 ---------- */

/* 用 id 找到網頁元素。 */
function byId(id) {
  return document.getElementById(id);
}

/* 改變元素的文字。 */
function setText(id, text) {
  byId(id).textContent = text;
}

/* 顯示或隱藏元素。 */
function setVisible(id, isVisible) {
  byId(id).hidden = !isVisible;
}

/* status 區塊顯示訊息。kind 是 "info" 或 "error"。 */
function showStatus(id, text, kind) {
  const element = byId(id);
  element.textContent = text;
  element.className = "status " + kind;
  element.hidden = text === "";
}

/* ---------- 數字變成文字，例如 1536 變成 1.5 KB ---------- */

/* 檔案大小。 */
function formatBytes(bytes) {
  if (bytes < 1024) {
    return bytes + " B";
  }
  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(1) + " KB";
  }
  return (bytes / 1024 / 1024).toFixed(2) + " MB";
}

/* 分貝，PSNR 與 SNR 使用。 */
function formatDecibel(value) {
  if (value === Infinity) {
    return "無限大（完全相同）";
  }
  if (Number.isNaN(value)) {
    return "無法計算";
  }
  return value.toFixed(2) + " dB";
}

/* 百分比。 */
function formatPercent(value) {
  if (Number.isNaN(value)) {
    return "無法計算";
  }
  if (value > 0 && value < 0.01) {
    return "小於 0.01%";
  }
  return value.toFixed(2) + "%";
}

/* 壓縮比，例如 9.67 : 1。 */
function formatRatio(value) {
  if (value >= 100) {
    return value.toFixed(0) + " : 1";
  }
  return value.toFixed(2) + " : 1";
}

/* 兩個數字的變化，例如「縮小 89.7%」。 */
function formatChange(before, after) {
  const percent = (after / before - 1) * 100;
  if (Math.abs(percent) < 0.05) {
    return "不變";
  }
  if (percent < 0) {
    return "減少 " + (-percent).toFixed(1) + "%";
  }
  return "增加 " + percent.toFixed(1) + "%";
}

/* 每秒幀數，最多兩位小數。 */
function formatFps(fps) {
  return String(Math.round(fps * 100) / 100);
}

/* part 占 total 的百分比。 */
function percentOf(part, total) {
  return ((part / total) * 100).toFixed(1) + "%";
}
