/*
 * file-tools.js：使用者的檔案：選擇與拖曳上傳、判斷格式、下載
 */

/* ---------- 選擇與拖曳上傳 ---------- */

/*
 * areaId 是可以放開檔案的區域，inputId 是裡面的檔案選擇欄位。
 * 選到檔案後呼叫 onFile(file)。
 */
function setupFileDrop(areaId, inputId, onFile) {
  const area = byId(areaId);
  const input = byId(inputId);
  let dragDepth = 0; // 滑過子元素也會觸發進出事件，用計數判斷是否真的離開

  input.addEventListener("change", function () {
    if (input.files.length > 0) {
      onFile(input.files[0]);
    }
    input.value = ""; // 清空後，再選同一個檔案也會觸發
  });
  area.addEventListener("dragenter", function (event) {
    event.preventDefault();
    dragDepth += 1;
    area.classList.add("dragging");
  });
  area.addEventListener("dragover", function (event) {
    event.preventDefault(); // 必須阻止預設行為，瀏覽器才允許放開
  });
  area.addEventListener("dragleave", function () {
    dragDepth -= 1;
    if (dragDepth <= 0) {
      dragDepth = 0;
      area.classList.remove("dragging");
    }
  });
  area.addEventListener("drop", function (event) {
    event.preventDefault();
    dragDepth = 0;
    area.classList.remove("dragging");
    if (event.dataTransfer.files.length > 0) {
      onFile(event.dataTransfer.files[0]);
    }
  });
}

/* 檔案放在上傳區以外時，避免瀏覽器離開網頁直接打開它。 */
function preventStrayDrops() {
  window.addEventListener("dragover", function (event) {
    event.preventDefault();
  });
  window.addEventListener("drop", function (event) {
    event.preventDefault();
  });
}

/* ---------- 判斷格式 ---------- */

/* 瀏覽器回報的類型名稱中，和常見說法不同的幾種 */
const FILE_TYPE_NAMES = {
  "QUICKTIME": "MOV", "MATROSKA": "MKV", "X-MATROSKA": "MKV",
  "SVG+XML": "SVG", "X-ICON": "ICO", "VND.MICROSOFT.ICON": "ICO"
};

/*
 * 取出格式名稱，例如 image/png 變成 PNG。
 * 有些電腦不會回報類型，這時改用副檔名。
 */
function formatFileType(file) {
  const slash = file.type.indexOf("/");
  if (slash >= 0) {
    const name = file.type.slice(slash + 1).toUpperCase();
    if (FILE_TYPE_NAMES[name] !== undefined) {
      return FILE_TYPE_NAMES[name];
    }
    return name;
  }
  const dot = file.name.lastIndexOf(".");
  if (dot >= 0) {
    return file.name.slice(dot + 1).toUpperCase();
  }
  return "未知";
}

/* 看檔案開頭判斷種類，不只看副檔名。回傳 "jpeg"、"mp4" 或 "unknown"。 */
function detectCompressedKind(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    return "jpeg";
  }
  if (bytes.length > 8 && mp4ReadNumber(bytes, 4, 4) === 0x66747970) { // "ftyp"
    return "mp4";
  }
  return "unknown";
}

/* ---------- 下載 ---------- */

/* 去掉副檔名，用來組出下載的檔名。 */
function baseName(fileName) {
  const dot = fileName.lastIndexOf(".");
  if (dot > 0) {
    return fileName.slice(0, dot);
  }
  return fileName;
}

/*
 * 下載一個 Blob，訊息顯示在 statusId。
 * 一般情況用 <a download>。如果網頁放在 claude.ai 上，
 * 瀏覽器會擋住一般下載，改用該平台提供的下載功能。
 */
function saveFile(blob, fileName, statusId) {
  if (window.claude !== undefined && window.claude.use !== undefined) {
    saveFileOnClaude(blob, fileName, statusId);
    return;
  }
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(function () {
    URL.revokeObjectURL(url);
  }, 60000);
}

/* 使用 claude.ai 提供的下載功能。 */
function saveFileOnClaude(blob, fileName, statusId) {
  if (fileName.slice(-4) === ".avi") {
    showStatus(statusId, "線上預覽版不能下載 AVI。請在自己的電腦打開專案裡的 index.html，就能下載。", "error");
    return;
  }
  window.claude.use("downloads").then(function (downloads) {
    if (downloads === null) {
      showStatus(statusId, "這個檢視方式不能下載。請在自己的電腦打開專案裡的 index.html。", "error");
      return;
    }
    downloads.save({ filename: fileName, data: blob }).then(function () {
      showStatus(statusId, "已儲存 " + fileName, "info");
    }, function (error) {
      if (error.code !== "declined") {
        showStatus(statusId, "無法下載：" + error.message, "error");
      }
    });
  });
}
