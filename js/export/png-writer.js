/*
 * png-writer.js：把還原後的像素存成 .png，讓使用者下載
 *
 * 這裡只借用 PNG 的檔案格式，內容「原封不動」存放，沒有再壓縮，
 * 所以不會有任何新的失真，檔案大小也等於還原後的真實大小。
 */

/* image：{ width, height, data }，data 是 RGBA。回傳 .png 檔案內容。 */
function pngWrite(image) {
  const rowSize = 1 + image.width * 3;
  const raw = new Uint8Array(rowSize * image.height);
  for (let y = 0; y < image.height; y += 1) {
    let to = y * rowSize + 1; // 每列第一個 byte 是 0，代表不使用濾波
    for (let x = 0; x < image.width; x += 1) {
      const from = (y * image.width + x) * 4;
      raw[to] = image.data[from];
      raw[to + 1] = image.data[from + 1];
      raw[to + 2] = image.data[from + 2];
      to += 3;
    }
  }

  // 每段最多 65535 bytes，依序存放
  const parts = [new Uint8Array([0x78, 0x01])];
  for (let start = 0; start < raw.length; start += 65535) {
    const end = Math.min(start + 65535, raw.length);
    const size = end - start;
    let isLast = 0;
    if (end === raw.length) {
      isLast = 1;
    }
    parts.push(new Uint8Array([isLast, size & 255, size >> 8, ~size & 255, (~size >> 8) & 255]));
    parts.push(raw.subarray(start, end));
  }
  parts.push(mp4Number(pngAdler(raw), 4));

  const header = mp4Join([
    mp4Number(image.width, 4), mp4Number(image.height, 4), new Uint8Array([8, 2, 0, 0, 0])
  ]);
  return mp4Join([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", mp4Join(parts)),
    pngChunk("IEND", new Uint8Array(0))
  ]);
}

/* PNG 的一個區段：長度 + 名稱 + 內容 + 驗證碼。 */
function pngChunk(name, content) {
  const body = mp4Join([mp4Text(name), content]);
  return mp4Join([mp4Number(content.length, 4), body, mp4Number(pngCrc(body), 4)]);
}

/* ---------- 檢查資料有沒有損壞的驗證碼 ---------- */

/* CRC32：PNG 用來檢查資料有沒有損壞的驗證碼。先建立查詢表。 */
function createCrcTable() {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let value = i;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((value & 1) === 1) {
        value = 0xedb88320 ^ (value >>> 1);
      } else {
        value = value >>> 1;
      }
    }
    table[i] = value;
  }
  return table;
}

const PNG_CRC_TABLE = createCrcTable();

/* 算出一段資料的 CRC32。 */
function pngCrc(bytes) {
  let value = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    value = PNG_CRC_TABLE[(value ^ bytes[i]) & 255] ^ (value >>> 8);
  }
  return (value ^ 0xffffffff) >>> 0;
}

/* Adler32：另一種驗證碼，用在 PNG 的影像資料結尾。 */
function pngAdler(bytes) {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return b * 65536 + a;
}
