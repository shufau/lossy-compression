/*
 * mp4-boxes.js：讀寫 MP4 的「盒子」
 *
 * MP4 只是「盒子裡裝盒子」，本身不做壓縮。每個盒子的格式是：
 *   4 bytes 總長度 + 4 個字母的名稱 + 內容
 * PNG 與 AVI 的寫入程式也借用這裡的小工具。
 */

/* ---------- 寫出盒子 ---------- */

/* 把一個數字寫成 count 個 byte，高位在前。 */
function mp4Number(value, count) {
  const bytes = new Uint8Array(count);
  let rest = value;
  for (let i = count - 1; i >= 0; i -= 1) {
    bytes[i] = rest % 256;
    rest = Math.floor(rest / 256);
  }
  return bytes;
}

/* 把英文字變成 byte。 */
function mp4Text(text) {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i);
  }
  return bytes;
}

/* count 個 0，用來填滿沒有使用的欄位。 */
function mp4Zeros(count) {
  return new Uint8Array(count);
}

/* 把好幾段資料接成一段。 */
function mp4Join(parts) {
  let size = 0;
  for (let i = 0; i < parts.length; i += 1) {
    size += parts[i].length;
  }
  const result = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i < parts.length; i += 1) {
    result.set(parts[i], at);
    at += parts[i].length;
  }
  return result;
}

/* 一個完整的盒子：長度 + 名稱 + 內容。 */
function mp4Box(name, parts) {
  const content = mp4Join(parts);
  return mp4Join([mp4Number(content.length + 8, 4), mp4Text(name), content]);
}

/* 帶版本與旗標的盒子。 */
function mp4FullBox(name, flags, parts) {
  const version = mp4Number(flags, 4);
  return mp4Box(name, [version].concat(parts));
}

/* ---------- 讀取盒子：已經載入記憶體的資料 ---------- */

/* 從 at 開始讀 count 個 byte，組成一個數字，高位在前。 */
function mp4ReadNumber(bytes, at, count) {
  let value = 0;
  for (let i = 0; i < count; i += 1) {
    value = value * 256 + bytes[at + i];
  }
  return value;
}

/* 列出 start 到 end 之間的所有盒子：{ name, start, end }（內容的範圍）。 */
function mp4ListBoxes(bytes, start, end) {
  const boxes = [];
  let at = start;
  while (at + 8 <= end) {
    let size = mp4ReadNumber(bytes, at, 4);
    let headerSize = 8;
    const name = String.fromCharCode(bytes[at + 4], bytes[at + 5], bytes[at + 6], bytes[at + 7]);
    if (size === 1) {
      size = mp4ReadNumber(bytes, at + 8, 8); // 超大盒子用 8 bytes 記長度
      headerSize = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < headerSize || at + size > end) {
      break; // 檔案不完整
    }
    boxes.push({ name: name, start: at + headerSize, end: at + size });
    at += size;
  }
  return boxes;
}

/* 沿著路徑一層層找盒子，例如 ["mdia", "minf", "stbl"]。找不到回傳 null。 */
function mp4FindBox(bytes, parent, path) {
  let current = parent;
  for (let i = 0; i < path.length; i += 1) {
    const boxes = mp4ListBoxes(bytes, current.start, current.end);
    let found = null;
    for (let j = 0; j < boxes.length && found === null; j += 1) {
      if (boxes[j].name === path[i]) {
        found = boxes[j];
      }
    }
    if (found === null) {
      return null;
    }
    current = found;
  }
  return current;
}

/* mvhd 與 mdhd 都用這個格式記錄「1 秒有幾個時間單位」。第 1 版的時間欄位比較長。 */
function mp4ReadTimeScale(bytes, header) {
  if (bytes[header.start] === 1) {
    return mp4ReadNumber(bytes, header.start + 20, 4);
  }
  return mp4ReadNumber(bytes, header.start + 12, 4);
}

/* 依照目錄列出每一幀（或每一包聲音）的位置與大小：{ at, size }。 */
function mp4ListSamples(bytes, table) {
  const sizeBox = mp4FindBox(bytes, table, ["stsz"]);
  const chunkBox = mp4FindBox(bytes, table, ["stsc"]);
  let offsetBox = mp4FindBox(bytes, table, ["stco"]);
  let offsetSize = 4;
  if (offsetBox === null) {
    offsetBox = mp4FindBox(bytes, table, ["co64"]);
    offsetSize = 8;
  }
  const fixedSize = mp4ReadNumber(bytes, sizeBox.start + 4, 4);
  const sampleCount = mp4ReadNumber(bytes, sizeBox.start + 8, 4);
  const chunkCount = mp4ReadNumber(bytes, offsetBox.start + 4, 4);
  const ruleCount = mp4ReadNumber(bytes, chunkBox.start + 4, 4);

  const samples = [];
  let rule = 0;
  for (let chunk = 1; chunk <= chunkCount; chunk += 1) {
    // stsc 記錄「從第幾個區段開始，每段有幾幀」
    if (rule + 1 < ruleCount &&
        mp4ReadNumber(bytes, chunkBox.start + 8 + (rule + 1) * 12, 4) === chunk) {
      rule += 1;
    }
    const samplesInChunk = mp4ReadNumber(bytes, chunkBox.start + 8 + rule * 12 + 4, 4);
    let at = mp4ReadNumber(bytes, offsetBox.start + 8 + (chunk - 1) * offsetSize, offsetSize);
    for (let i = 0; i < samplesInChunk && samples.length < sampleCount; i += 1) {
      let size = fixedSize;
      if (fixedSize === 0) {
        size = mp4ReadNumber(bytes, sizeBox.start + 12 + samples.length * 4, 4);
      }
      samples.push({ at: at, size: size });
      at += size;
    }
  }
  return samples;
}

/* ---------- 讀取盒子：還沒載入的檔案 ---------- */

/*
 * 列出檔案最外層的盒子，完成後呼叫 onDone(boxes)。
 * 每一項是 { name, start, end }，範圍包含盒子的名稱與長度。
 * 只讀每個盒子開頭的 16 bytes，再大的檔案也很快。
 */
function mp4WalkFile(file, onDone) {
  const boxes = [];
  function finish() {
    onDone(boxes);
  }
  function readBoxAt(position) {
    if (position + 8 > file.size) {
      finish();
      return;
    }
    file.slice(position, position + 16).arrayBuffer().then(function (buffer) {
      const header = new Uint8Array(buffer);
      let size = mp4ReadNumber(header, 0, 4);
      const name = String.fromCharCode(header[4], header[5], header[6], header[7]);
      if (size === 1 && header.length === 16) {
        size = mp4ReadNumber(header, 8, 8);
      }
      if (size === 0) {
        size = file.size - position;
      }
      if (size < 8) {
        finish(); // 不是 MP4，或檔案損壞
        return;
      }
      boxes.push({ name: name, start: position, end: position + size });
      readBoxAt(position + size);
    }, finish);
  }
  readBoxAt(0);
}
