/*
 * jpeg-file-header.js：組出 .jpg 的檔頭，並處理壓縮資料裡的特殊值
 *
 * JPEG 檔案由很多「標記」組成，每個標記都是 0xFF 加一個代號。
 */

/* 組出檔頭：記錄大小、量化表、霍夫曼表，解碼端才知道怎麼還原。 */
function jpegBuildHeader(image, components, lumaTable, chromaTable, huffmans) {
  const out = [];

  jpegPush(out, [0xff, 0xd8]); // SOI：檔案開始
  // APP0：說明這是 JFIF 格式的 JPEG
  jpegPush(out, [0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);

  // DQT：兩張量化表，用 Zigzag 順序存
  const quantTables = [lumaTable, chromaTable];
  for (let id = 0; id < 2; id += 1) {
    jpegPush(out, [0xff, 0xdb, 0, 67, id]);
    for (let k = 0; k < 64; k += 1) {
      out.push(quantTables[id][JPEG_ZIGZAG[k]]);
    }
  }

  // SOF0：影像大小與每個平面的取樣倍率
  jpegPush(out, [0xff, 0xc0, 0, 17, 8]);
  jpegPush(out, [image.height >> 8, image.height & 255, image.width >> 8, image.width & 255, 3]);
  for (let c = 0; c < 3; c += 1) {
    const sampling = components[c].sampling;
    jpegPush(out, [c + 1, sampling * 16 + sampling, components[c].tableId]);
  }

  // DHT：四張霍夫曼表。classAndId 的高 4 位是 DC(0) 或 AC(1)，低 4 位是編號
  const classAndIds = [0x00, 0x10, 0x01, 0x11];
  for (let i = 0; i < 4; i += 1) {
    const symbols = huffmans[i].symbols;
    const size = 19 + symbols.length;
    jpegPush(out, [0xff, 0xc4, size >> 8, size & 255, classAndIds[i]]);
    for (let length = 1; length <= 16; length += 1) {
      out.push(huffmans[i].counts[length]);
    }
    jpegPush(out, symbols);
  }

  // SOS：接下來就是壓縮資料
  jpegPush(out, [0xff, 0xda, 0, 12, 3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  return new Uint8Array(out);
}

/* 把一串數字加到 target 的最後面。 */
function jpegPush(target, values) {
  for (let i = 0; i < values.length; i += 1) {
    target.push(values[i]);
  }
}

/* 資料裡的 0xFF 後面要補 0x00，才不會被誤認成檔案標記。 */
function jpegStuffBytes(bytes) {
  let extra = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0xff) {
      extra += 1;
    }
  }
  const result = new Uint8Array(bytes.length + extra);
  let to = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    result[to] = bytes[i];
    to += 1;
    if (bytes[i] === 0xff) {
      to += 1; // 新陣列預設就是 0，所以跳過即可
    }
  }
  return result;
}
