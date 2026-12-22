/*
 * mp4-reader.js：讀取 MP4 裡的影片
 *
 *   mp4Read      取出 H.264 的每一幀，解壓縮時使用（mp4-writer.js 的反向）
 *   mp4ReadInfo  讀取使用者上傳影片的編碼與幀率，顯示在對比區。
 *                瀏覽器不會告訴我們這些資訊，但 MP4 和 MOV 都寫在 moov（目錄）裡，
 *                所以只要讀那一小段，不必載入整個檔案
 */

/* ---------- 取出每一幀 ---------- */

/* 讀取 MP4。回傳 { fps, sps, pps, nals }，nals 是每一幀的壓縮資料。 */
function mp4Read(bytes) {
  const file = { start: 0, end: bytes.length };
  const movie = mp4FindBox(bytes, file, ["moov"]);
  if (movie === null) {
    throw new Error("這不是完整的 MP4 檔案。");
  }

  const boxes = mp4ListBoxes(bytes, movie.start, movie.end);
  for (let i = 0; i < boxes.length; i += 1) {
    if (boxes[i].name === "trak") {
      const handler = mp4FindBox(bytes, boxes[i], ["mdia", "hdlr"]);
      if (handler !== null && mp4ReadNumber(bytes, handler.start + 8, 4) === 0x76696465) { // "vide"
        return mp4ReadVideoTrack(bytes, boxes[i]);
      }
    }
  }
  throw new Error("這個 MP4 裡沒有影片。");
}

/* 讀出畫面軌道的設定與每一幀的資料。 */
function mp4ReadVideoTrack(bytes, track) {
  const table = mp4FindBox(bytes, track, ["mdia", "minf", "stbl"]);
  const description = mp4FindBox(bytes, table, ["stsd"]);
  const entries = mp4ListBoxes(bytes, description.start + 8, description.end);
  if (entries.length === 0 || entries[0].name !== "avc1") {
    throw new Error("這支影片不是用 H.264 壓縮的。");
  }
  // avc1 前 78 bytes 是固定欄位，後面才是 avcC
  const config = mp4FindBox(bytes, { start: entries[0].start + 78, end: entries[0].end }, ["avcC"]);
  const lengthSize = (bytes[config.start + 4] & 3) + 1;
  const spsLength = mp4ReadNumber(bytes, config.start + 6, 2);
  const spsStart = config.start + 8;
  const ppsLength = mp4ReadNumber(bytes, spsStart + spsLength + 1, 2);
  const ppsStart = spsStart + spsLength + 3;

  const mediaHeader = mp4FindBox(bytes, track, ["mdia", "mdhd"]);
  const timing = mp4FindBox(bytes, table, ["stts"]);
  const frameDuration = mp4ReadNumber(bytes, timing.start + 12, 4);

  return {
    fps: mp4ReadTimeScale(bytes, mediaHeader) / frameDuration,
    sps: bytes.slice(spsStart, spsStart + spsLength),
    pps: bytes.slice(ppsStart, ppsStart + ppsLength),
    nals: mp4ReadSamples(bytes, table, lengthSize)
  };
}

/* 取出每一幀裡面的 I 幀或 P 幀資料。 */
function mp4ReadSamples(bytes, table, lengthSize) {
  const samples = mp4ListSamples(bytes, table);
  const nals = [];
  for (let i = 0; i < samples.length; i += 1) {
    mp4CollectFrameNal(bytes, samples[i].at, samples[i].at + samples[i].size, lengthSize, nals);
  }
  return nals;
}

/* 一幀可能由好幾個 NAL 組成，只留下 I 幀與 P 幀的內容。 */
function mp4CollectFrameNal(bytes, start, end, lengthSize, nals) {
  let at = start;
  while (at + lengthSize < end) {
    const length = mp4ReadNumber(bytes, at, lengthSize);
    const type = bytes[at + lengthSize] & 31;
    if (type === 1 || type === 5) {
      nals.push(bytes.slice(at + lengthSize, at + lengthSize + length));
    }
    at += lengthSize + length;
  }
}

/* ---------- 讀取編碼與幀率 ---------- */

/* 常見的影片編碼代號 */
const MP4_CODEC_NAMES = {
  avc1: "H.264", avc3: "H.264", hvc1: "H.265（HEVC）", hev1: "H.265（HEVC）",
  av01: "AV1", vp09: "VP9", mp4v: "MPEG-4"
};

/*
 * 讀取資訊，完成後呼叫 onDone(info)。
 * info 是 { codec, fps, frameCount }；不是 MP4 或讀不到時是 null。
 */
function mp4ReadInfo(file, onDone) {
  mp4WalkFile(file, function (boxes) {
    for (let i = 0; i < boxes.length; i += 1) {
      if (boxes[i].name === "moov") {
        file.slice(boxes[i].start, boxes[i].end).arrayBuffer().then(function (content) {
          onDone(mp4SafeSummary(new Uint8Array(content)));
        });
        return;
      }
    }
    onDone(null); // 找到結尾都沒有 moov
  });
}

/* 目錄損壞時不影響壓縮，只是沒有資訊可以顯示。 */
function mp4SafeSummary(bytes) {
  try {
    return mp4SummarizeMovie(bytes);
  } catch (error) {
    return null;
  }
}

/* 在目錄裡找到畫面的軌道並整理資訊。 */
function mp4SummarizeMovie(bytes) {
  const movie = mp4FindBox(bytes, { start: 0, end: bytes.length }, ["moov"]);
  const info = { codec: "", fps: 0, frameCount: 0 };
  const boxes = mp4ListBoxes(bytes, movie.start, movie.end);
  for (let i = 0; i < boxes.length; i += 1) {
    if (boxes[i].name === "trak") {
      const handler = mp4FindBox(bytes, boxes[i], ["mdia", "hdlr"]);
      const kind = mp4ReadNumber(bytes, handler.start + 8, 4);
      if (kind === 0x76696465 && info.codec === "") { // "vide"
        mp4SummarizeVideo(bytes, boxes[i], info);
      }
    }
  }
  return info;
}

/* 讀出畫面的編碼、總幀數與平均幀率，填進 info。 */
function mp4SummarizeVideo(bytes, track, info) {
  const table = mp4FindBox(bytes, track, ["mdia", "minf", "stbl"]);
  const description = mp4FindBox(bytes, table, ["stsd"]);
  const entry = mp4ListBoxes(bytes, description.start + 8, description.end)[0];
  info.codec = entry.name;
  if (MP4_CODEC_NAMES[entry.name] !== undefined) {
    info.codec = MP4_CODEC_NAMES[entry.name];
  }

  const mediaHeader = mp4FindBox(bytes, track, ["mdia", "mdhd"]);
  const timeScale = mp4ReadTimeScale(bytes, mediaHeader);

  // stts 記錄「連續幾幀、每幀多長」，全部加起來就能算出平均幀率
  const timing = mp4FindBox(bytes, table, ["stts"]);
  const entryCount = mp4ReadNumber(bytes, timing.start + 4, 4);
  let duration = 0;
  for (let i = 0; i < entryCount; i += 1) {
    const count = mp4ReadNumber(bytes, timing.start + 8 + i * 8, 4);
    info.frameCount += count;
    duration += count * mp4ReadNumber(bytes, timing.start + 12 + i * 8, 4);
  }
  if (duration > 0) {
    info.fps = info.frameCount * timeScale / duration;
  }
}
