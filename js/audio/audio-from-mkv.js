/*
 * audio-from-mkv.js：從 WebM、MKV 找出聲音的格式，以及每一包在檔案的哪裡
 *
 * 這兩種檔案的結構相同，都是一個接一個的「元素」：
 *   代號 + 長度 + 內容
 * 影片與聲音交錯放在 SimpleBlock 或 Block 裡，每個都寫著屬於哪一條軌道。
 */

/* ---------- 走過整個檔案 ---------- */

/* 用到的元素代號 */
const MKV_SEGMENT = 0x18538067;
const MKV_INFO = 0x1549a966;
const MKV_TIME_SCALE = 0x2ad7b1;
const MKV_TRACKS = 0x1654ae6b;
const MKV_TRACK = 0xae;
const MKV_TRACK_NUMBER = 0xd7;
const MKV_TRACK_TYPE = 0x83;
const MKV_CODEC = 0x86;
const MKV_CODEC_SETTINGS = 0x63a2;
const MKV_CODEC_DELAY = 0x56aa;
const MKV_PACKING = 0x6d80;
const MKV_AUDIO = 0xe1;
const MKV_SAMPLE_RATE = 0xb5;
const MKV_CHANNELS = 0x9f;
const MKV_CLUSTER = 0x1f43b675;
const MKV_CLUSTER_TIME = 0xe7;
const MKV_SIMPLE_BLOCK = 0xa3;
const MKV_BLOCK_GROUP = 0xa0;
const MKV_BLOCK = 0xa1;

/* 這些元素裡面還有元素，要走進去看；其他的看完就跳過。 */
const MKV_FOLDERS = [
  MKV_SEGMENT, MKV_INFO, MKV_TRACKS, MKV_TRACK, MKV_AUDIO, MKV_CLUSTER, MKV_BLOCK_GROUP
];

/*
 * 讀取不固定長度的數字。第一個 byte 前面有幾個 0，就代表後面還有幾個 byte。
 * 回傳 { value, size, isUnknown }；isUnknown 代表長度不明（直播錄影常見）。
 */
function mkvReadLength(bytes, at) {
  let size = 1;
  let marker = 0x80;
  while (size <= 8 && (bytes[at] & marker) === 0) {
    marker = marker >> 1;
    size += 1;
  }
  if (size > 8) {
    throw new Error("WebM 或 MKV 檔案損壞。");
  }
  let value = bytes[at] & (marker - 1);
  let isUnknown = value === marker - 1;
  for (let i = 1; i < size; i += 1) {
    value = value * 256 + bytes[at + i];
    if (bytes[at + i] !== 255) {
      isUnknown = false;
    }
  }
  return { value: value, size: size, isUnknown: isUnknown };
}

/* 讀取整個檔案。回傳 result，格式見 audio-copy.js。 */
function mkvReadAudio(bytes) {
  const tracks = [];
  const blocks = [];        // 聲音與影片的所有資料塊
  let current = null;       // 正在讀的軌道
  let nanoseconds = 1000000; // 1 個時間單位是多少奈秒
  let clusterTime = 0;

  let at = 0;
  while (at + 2 <= bytes.length) {
    const idSize = mkvReadLength(bytes, at).size;
    const id = mp4ReadNumber(bytes, at, idSize);
    const length = mkvReadLength(bytes, at + idSize);
    const start = at + idSize + length.size;
    const end = start + length.value;

    if (id === MKV_TRACK) {
      current = { number: 0, type: 0, codec: "", settings: null, delay: 0, rate: 8000, channels: 1, isPacked: false };
      tracks.push(current);
    } else if (id === MKV_TIME_SCALE) {
      nanoseconds = mp4ReadNumber(bytes, start, length.value);
    } else if (id === MKV_CLUSTER_TIME) {
      clusterTime = mp4ReadNumber(bytes, start, length.value);
    } else if (id === MKV_SIMPLE_BLOCK || id === MKV_BLOCK) {
      blocks.push({ start: start, end: Math.min(end, bytes.length), clusterTime: clusterTime });
    } else if (current !== null) {
      mkvReadTrackField(bytes, id, start, length.value, current);
    }

    if (MKV_FOLDERS.indexOf(id) >= 0) {
      at = start; // 走進去
    } else {
      if (length.isUnknown) {
        throw new Error("WebM 或 MKV 檔案損壞。");
      }
      at = end; // 跳過
    }
  }

  let result = { state: "none", codec: "", track: null };
  for (let i = 0; i < tracks.length && result.track === null; i += 1) {
    if (tracks[i].type === 2) { // 2 是聲音
      result = mkvBuildTrack(bytes, tracks[i], blocks, nanoseconds);
    }
  }
  return result;
}

/* 把一個元素的內容存進軌道資料。size 是內容有幾個 byte。 */
function mkvReadTrackField(bytes, id, start, size, track) {
  if (id === MKV_TRACK_NUMBER) {
    track.number = mp4ReadNumber(bytes, start, size);
  } else if (id === MKV_TRACK_TYPE) {
    track.type = mp4ReadNumber(bytes, start, size);
  } else if (id === MKV_CODEC) {
    for (let i = 0; i < size && bytes[start + i] !== 0; i += 1) {
      track.codec += String.fromCharCode(bytes[start + i]);
    }
  } else if (id === MKV_CODEC_SETTINGS) {
    track.settings = bytes.slice(start, start + size);
  } else if (id === MKV_CODEC_DELAY) {
    track.delay = mp4ReadNumber(bytes, start, size);
  } else if (id === MKV_CHANNELS) {
    track.channels = mp4ReadNumber(bytes, start, size);
  } else if (id === MKV_PACKING) {
    track.isPacked = true; // 資料另外壓縮或加密過
  } else if (id === MKV_SAMPLE_RATE) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + start, size);
    if (size === 8) {
      track.rate = view.getFloat64(0);
    } else {
      track.rate = view.getFloat32(0);
    }
    track.rate = Math.round(track.rate);
  }
}

/* 從所有資料塊中挑出屬於這條聲音軌道的，算出每一包的位置與時間。 */
function mkvBuildTrack(bytes, track, blocks, nanoseconds) {
  const format = mkvBuildFormat(track);
  if (format.entry === null || track.isPacked) {
    return { state: "unsupported", codec: format.codec, track: null };
  }

  const scale = format.timeScale;
  const packets = [];
  let nextTime = 0;
  for (let i = 0; i < blocks.length; i += 1) {
    const number = mkvReadLength(bytes, blocks[i].start);
    if (number.value === track.number) {
      const at = blocks[i].start + number.size;
      let offset = mp4ReadNumber(bytes, at, 2); // 和這一群開頭的時間差，可以是負數
      if (offset >= 32768) {
        offset -= 65536;
      }
      const seconds = ((blocks[i].clusterTime + offset) * nanoseconds - track.delay) / 1e9;
      const time = Math.round(seconds * scale);
      // 檔案裡的時間只精確到千分之一秒。差距很小時直接接在前一包後面，才不會有微小的空隙
      if (packets.length === 0 || time - nextTime > scale * 0.05) {
        nextTime = time;
      }
      const pieces = mkvSplitBlock(bytes, at + 2, blocks[i].end);
      for (let j = 0; j < pieces.length; j += 1) {
        const duration = mkvPacketDuration(bytes, format, pieces[j]);
        packets.push({ at: pieces[j].at, size: pieces[j].size, time: nextTime, duration: duration });
        nextTime += duration;
      }
    }
  }
  return {
    state: "copy",
    codec: format.codec,
    track: { codec: format.codec, entry: format.entry, timeScale: scale, packets: packets }
  };
}

/* ---------- 判斷聲音格式 ---------- */

/* 把 WebM、MKV 的格式說明改寫成 MP4 的寫法。不能放進 MP4 時 entry 是 null。 */
function mkvBuildFormat(track) {
  if (track.codec === "A_OPUS" && track.settings !== null) {
    return {
      codec: "Opus", timeScale: 48000,
      entry: audioBuildEntry("Opus", track.channels, 48000, audioBuildOpusConfig(track.settings))
    };
  }
  if (track.codec === "A_AAC" && track.settings !== null) {
    return {
      codec: "AAC", timeScale: track.rate,
      entry: audioBuildEntry("mp4a", track.channels, track.rate, audioBuildEsds(0x40, track.settings))
    };
  }
  if (track.codec === "A_MPEG/L3") {
    return {
      codec: "MP3", timeScale: track.rate,
      entry: audioBuildEntry("mp4a", track.channels, track.rate, audioBuildEsds(0x6b, null))
    };
  }
  let name = track.codec.replace("A_", "");
  if (name === "VORBIS") {
    name = "Vorbis";
  }
  return { codec: name, timeScale: 0, entry: null };
}

/* ---------- 拆開資料塊，得到每一包聲音 ---------- */

/* 一個資料塊可能裝了好幾包，用三種方式記錄每包的大小。at 指向旗標。 */
function mkvSplitBlock(bytes, at, end) {
  const packing = (bytes[at] >> 1) & 3;
  if (packing === 0) {
    return [{ at: at + 1, size: end - at - 1 }];
  }
  const count = bytes[at + 1] + 1;
  const sizes = [];
  let position = at + 2;
  let total = 0;
  if (packing === 1) {
    // 方式一：把連續的 byte 加起來，遇到小於 255 的就結束
    for (let i = 0; i < count - 1; i += 1) {
      let size = 0;
      while (bytes[position] === 255) {
        size += 255;
        position += 1;
      }
      size += bytes[position];
      position += 1;
      sizes.push(size);
      total += size;
    }
  } else if (packing === 3) {
    // 方式三：第一包寫大小，之後只寫和前一包的差
    let size = 0;
    for (let i = 0; i < count - 1; i += 1) {
      const number = mkvReadLength(bytes, position);
      position += number.size;
      if (i === 0) {
        size = number.value;
      } else {
        size += number.value - (Math.pow(2, 7 * number.size - 1) - 1);
      }
      sizes.push(size);
      total += size;
    }
  } else {
    // 方式二：每包一樣大
    for (let i = 0; i < count - 1; i += 1) {
      sizes.push((end - position) / count);
      total += (end - position) / count;
    }
  }
  sizes.push(end - position - total); // 最後一包就是剩下的

  const pieces = [];
  for (let i = 0; i < sizes.length; i += 1) {
    pieces.push({ at: position, size: sizes[i] });
    position += sizes[i];
  }
  return pieces;
}

/* 一包聲音有多長，以 timeScale 為單位。 */
function mkvPacketDuration(bytes, format, piece) {
  if (format.codec === "AAC") {
    return 1024;
  }
  if (format.codec === "MP3") {
    if (format.timeScale < 32000) {
      return 576;
    }
    return 1152;
  }
  // Opus 把長度寫在第一個 byte
  const kind = bytes[piece.at] >> 3;
  let frame = 0;
  if (kind < 12) {
    frame = [480, 960, 1920, 2880][kind & 3];
  } else if (kind < 16) {
    frame = [480, 960][kind & 1];
  } else {
    frame = [120, 240, 480, 960][kind & 3];
  }
  const packing = bytes[piece.at] & 3;
  if (packing === 0) {
    return frame;
  }
  if (packing === 3) {
    return frame * (bytes[piece.at + 1] & 63);
  }
  return frame * 2;
}
