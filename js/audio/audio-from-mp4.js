/*
 * audio-from-mp4.js：從 MP4、MOV 找出聲音的格式，以及每一包在檔案的哪裡
 *
 * 一般的 MP4 把所有位置寫在 moov（目錄）裡。
 * 有些錄影程式是邊錄邊存，會把目錄拆成很多份，叫做 moof，兩種都要處理。
 */

/* ---------- 讀取目錄（moov） ---------- */

/* 完成後呼叫 onDone(result)，格式見 audio-copy.js。 */
function mp4ReadAudio(file, onDone, onError) {
  mp4WalkFile(file, function (boxes) {
    const directories = []; // moov 與所有的 moof
    for (let i = 0; i < boxes.length; i += 1) {
      if (boxes[i].name === "moov" || boxes[i].name === "moof") {
        directories.push(boxes[i]);
      }
    }
    const found = { result: null, trackId: 0, defaults: null, shift: 0, nextTime: 0 };

    function readNext(index) {
      if (index === directories.length) {
        if (found.result === null) {
          onError();
          return;
        }
        onDone(found.result);
        return;
      }
      const box = directories[index];
      file.slice(box.start, box.end).arrayBuffer().then(function (buffer) {
        const bytes = new Uint8Array(buffer);
        try {
          if (box.name === "moov") {
            mp4ReadAudioDirectory(bytes, found);
          } else if (found.result !== null && found.result.track !== null) {
            mp4ReadAudioFragment(bytes, box.start, found);
          }
        } catch (error) {
          onError();
          return;
        }
        readNext(index + 1);
      }, onError);
    }
    readNext(0);
  });
}

/* 在 moov 裡找第一條能複製的聲音。 */
function mp4ReadAudioDirectory(bytes, found) {
  const movie = mp4FindBox(bytes, { start: 0, end: bytes.length }, ["moov"]);
  const boxes = mp4ListBoxes(bytes, movie.start, movie.end);
  found.result = { state: "none", codec: "", track: null };
  for (let i = 0; i < boxes.length && found.result.track === null; i += 1) {
    if (boxes[i].name === "trak") {
      const handler = mp4FindBox(bytes, boxes[i], ["mdia", "hdlr"]);
      if (handler !== null && mp4ReadNumber(bytes, handler.start + 8, 4) === 0x736f756e) { // "soun"
        found.result = mp4ReadAudioTrack(bytes, movie, boxes[i], found);
      }
    }
  }
}

/* 讀出一條聲音軌道的格式，以及每一包的位置與時間。 */
function mp4ReadAudioTrack(bytes, movie, track, found) {
  const table = mp4FindBox(bytes, track, ["mdia", "minf", "stbl"]);
  const mediaHeader = mp4FindBox(bytes, track, ["mdia", "mdhd"]);
  const timeScale = mp4ReadTimeScale(bytes, mediaHeader);
  const format = mp4ReadAudioFormat(bytes, table, timeScale);
  if (format.entry === null) {
    return { state: "unsupported", codec: format.codec, track: null };
  }

  // stts 記錄「連續幾包、每包多長」
  const shift = mp4ReadEditShift(bytes, movie, track, timeScale);
  const packets = mp4ListSamples(bytes, table);
  const timing = mp4FindBox(bytes, table, ["stts"]);
  const ruleCount = mp4ReadNumber(bytes, timing.start + 4, 4);
  let index = 0;
  let time = shift;
  for (let i = 0; i < ruleCount; i += 1) {
    const count = mp4ReadNumber(bytes, timing.start + 8 + i * 8, 4);
    const duration = mp4ReadNumber(bytes, timing.start + 12 + i * 8, 4);
    for (let j = 0; j < count && index < packets.length; j += 1) {
      packets[index].time = time;
      packets[index].duration = duration;
      time += duration;
      index += 1;
    }
  }

  const trackHeader = mp4FindBox(bytes, track, ["tkhd"]);
  let idAt = trackHeader.start + 12;
  if (bytes[trackHeader.start] === 1) {
    idAt = trackHeader.start + 20; // 第 1 版的時間欄位比較長
  }
  found.trackId = mp4ReadNumber(bytes, idAt, 4);
  found.defaults = mp4ReadFragmentDefaults(bytes, movie, found.trackId);
  found.shift = shift;
  found.nextTime = time;
  return {
    state: "copy",
    codec: format.codec,
    track: { codec: format.codec, entry: format.entry, timeScale: timeScale, packets: packets }
  };
}

/*
 * elst（剪輯表）記錄聲音要延後多久、開頭要跳過多少。
 * 回傳第一包的開始時間；負數代表那一部分不會播出來。
 */
function mp4ReadEditShift(bytes, movie, track, timeScale) {
  const list = mp4FindBox(bytes, track, ["edts", "elst"]);
  if (list === null) {
    return 0;
  }
  const movieScale = mp4ReadTimeScale(bytes, mp4FindBox(bytes, movie, ["mvhd"]));
  let fieldSize = 4;
  let noMedia = 0xffffffff; // 全部是 1 代表「這段沒有聲音」
  if (bytes[list.start] === 1) {
    fieldSize = 8;
    noMedia = mp4ReadNumber(new Uint8Array([255, 255, 255, 255, 255, 255, 255, 255]), 0, 8);
  }
  const count = mp4ReadNumber(bytes, list.start + 4, 4);
  let delay = 0;
  for (let i = 0; i < count; i += 1) {
    const at = list.start + 8 + i * (fieldSize * 2 + 4);
    const mediaTime = mp4ReadNumber(bytes, at + fieldSize, fieldSize);
    if (mediaTime !== noMedia) {
      return Math.round(delay * timeScale / movieScale) - mediaTime;
    }
    delay += mp4ReadNumber(bytes, at, fieldSize);
  }
  return 0;
}

/* ---------- 判斷聲音格式 ---------- */

/* 不能直接複製的聲音格式，只用來顯示名稱 */
const MP4_AUDIO_NAMES = {
  "alac": "ALAC", "ac-3": "AC-3", "ec-3": "E-AC-3", "samr": "AMR", ".mp3": "MP3", "apac": "APAC",
  "sowt": "PCM", "twos": "PCM", "lpcm": "PCM", "ipcm": "PCM", "in24": "PCM", "fl32": "PCM", "raw ": "PCM"
};

/* 讀出聲音格式。不能放進 MP4 播放的格式，entry 是 null。 */
function mp4ReadAudioFormat(bytes, table, timeScale) {
  const description = mp4FindBox(bytes, table, ["stsd"]);
  const entry = mp4ListBoxes(bytes, description.start + 8, description.end)[0];
  const version = mp4ReadNumber(bytes, entry.start + 8, 2);
  let channels = mp4ReadNumber(bytes, entry.start + 16, 2);
  let sampleRate = mp4ReadNumber(bytes, entry.start + 24, 2);
  let childStart = entry.start + 28;
  if (version === 1) {
    childStart += 16; // MOV 的格式說明比 MP4 多幾個欄位
  } else if (version === 2) {
    channels = mp4ReadNumber(bytes, entry.start + 40, 4);
    sampleRate = timeScale;
    childStart += 36;
  }
  if (sampleRate === 0) {
    sampleRate = timeScale; // 超過 65535 時欄位放不下，會寫 0
  }
  const inside = { start: childStart, end: entry.end };

  let configName = "";
  let codec = entry.name;
  if (MP4_AUDIO_NAMES[entry.name] !== undefined) {
    codec = MP4_AUDIO_NAMES[entry.name];
  }
  if (entry.name === "mp4a") {
    configName = "esds";
    codec = "AAC";
  } else if (entry.name === "Opus") {
    configName = "dOps";
  } else if (entry.name === "fLaC") {
    configName = "dfLa";
    codec = "FLAC";
  }
  if (configName === "") {
    return { codec: codec, entry: null };
  }

  let config = mp4FindBox(bytes, inside, [configName]);
  if (config === null) {
    config = mp4FindBox(bytes, inside, ["wave", configName]); // MOV 會多包一層
  }
  if (config === null) {
    return { codec: codec, entry: null };
  }
  if (configName === "esds") {
    codec = mp4ReadEsdsCodec(bytes, config);
    if (codec === "") {
      return { codec: "未知", entry: null };
    }
  }
  const configBox = bytes.slice(config.start - 8, config.end);
  return { codec: codec, entry: audioBuildEntry(entry.name, channels, sampleRate, configBox) };
}

/* mp4a 底下可能是 AAC 也可能是 MP3，要看 esds 裡的代號。 */
function mp4ReadEsdsCodec(bytes, config) {
  let at = mp4SkipEsdsLength(bytes, config.start + 5);
  const flags = bytes[at + 2];
  at += 3;
  if ((flags & 0x80) !== 0) {
    at += 2;
  }
  if ((flags & 0x40) !== 0) {
    at += 1 + bytes[at];
  }
  if ((flags & 0x20) !== 0) {
    at += 2;
  }
  const type = bytes[mp4SkipEsdsLength(bytes, at + 1)];
  if (type === 0x40 || type === 0x66 || type === 0x67 || type === 0x68) {
    return "AAC";
  }
  if (type === 0x69 || type === 0x6b) {
    return "MP3";
  }
  return "";
}

/* esds 的長度欄位不固定幾個 byte，最高位是 1 代表後面還有。 */
function mp4SkipEsdsLength(bytes, start) {
  let at = start;
  while ((bytes[at] & 0x80) !== 0) {
    at += 1;
  }
  return at + 1;
}

/* ---------- 邊錄邊存的 MP4（moof） ---------- */

/* 每一份 moof 省略不寫時要用的預設值。 */
function mp4ReadFragmentDefaults(bytes, movie, trackId) {
  const extend = mp4FindBox(bytes, movie, ["mvex"]);
  if (extend !== null) {
    const boxes = mp4ListBoxes(bytes, extend.start, extend.end);
    for (let i = 0; i < boxes.length; i += 1) {
      if (boxes[i].name === "trex" && mp4ReadNumber(bytes, boxes[i].start + 4, 4) === trackId) {
        return {
          duration: mp4ReadNumber(bytes, boxes[i].start + 12, 4),
          size: mp4ReadNumber(bytes, boxes[i].start + 16, 4)
        };
      }
    }
  }
  return { duration: 0, size: 0 };
}

/* 從一份 moof 找出屬於這條聲音軌道的部分。 */
function mp4ReadAudioFragment(bytes, filePosition, found) {
  const fragment = mp4FindBox(bytes, { start: 0, end: bytes.length }, ["moof"]);
  const boxes = mp4ListBoxes(bytes, fragment.start, fragment.end);
  for (let i = 0; i < boxes.length; i += 1) {
    if (boxes[i].name === "traf") {
      const header = mp4FindBox(bytes, boxes[i], ["tfhd"]);
      if (mp4ReadNumber(bytes, header.start + 4, 4) === found.trackId) {
        mp4ReadFragmentPackets(bytes, boxes[i], header, filePosition, found);
      }
    }
  }
}

/* 讀出這一段共用的設定（起點、預設長度與大小），再逐一讀出每一包。 */
function mp4ReadFragmentPackets(bytes, part, header, filePosition, found) {
  // 旗標的每個位元代表某個欄位有沒有寫
  const flags = mp4ReadNumber(bytes, header.start + 1, 3);
  let at = header.start + 8;
  let base = filePosition;
  let duration = found.defaults.duration;
  let size = found.defaults.size;
  if ((flags & 0x1) !== 0) {
    base = mp4ReadNumber(bytes, at, 8);
    at += 8;
  }
  if ((flags & 0x2) !== 0) {
    at += 4;
  }
  if ((flags & 0x8) !== 0) {
    duration = mp4ReadNumber(bytes, at, 4);
    at += 4;
  }
  if ((flags & 0x10) !== 0) {
    size = mp4ReadNumber(bytes, at, 4);
  }

  const timeBox = mp4FindBox(bytes, part, ["tfdt"]);
  if (timeBox !== null) {
    let timeSize = 4;
    if (bytes[timeBox.start] === 1) {
      timeSize = 8;
    }
    found.nextTime = mp4ReadNumber(bytes, timeBox.start + 4, timeSize) + found.shift;
  }

  const boxes = mp4ListBoxes(bytes, part.start, part.end);
  let position = base;
  for (let i = 0; i < boxes.length; i += 1) {
    if (boxes[i].name === "trun") {
      position = mp4ReadFragmentRun(bytes, boxes[i], base, position, duration, size, found);
    }
  }
}

/* 讀出連續的一串聲音包，加進 found。回傳下一串在檔案的哪裡。 */
function mp4ReadFragmentRun(bytes, run, base, position, defaultDuration, defaultSize, found) {
  const flags = mp4ReadNumber(bytes, run.start + 1, 3);
  const count = mp4ReadNumber(bytes, run.start + 4, 4);
  let at = run.start + 8;
  let filePosition = position;
  if ((flags & 0x1) !== 0) {
    filePosition = base + mp4ReadNumber(bytes, at, 4);
    at += 4;
  }
  if ((flags & 0x4) !== 0) {
    at += 4;
  }
  for (let i = 0; i < count; i += 1) {
    let duration = defaultDuration;
    let size = defaultSize;
    if ((flags & 0x100) !== 0) {
      duration = mp4ReadNumber(bytes, at, 4);
      at += 4;
    }
    if ((flags & 0x200) !== 0) {
      size = mp4ReadNumber(bytes, at, 4);
      at += 4;
    }
    if ((flags & 0x400) !== 0) {
      at += 4;
    }
    if ((flags & 0x800) !== 0) {
      at += 4;
    }
    found.result.track.packets.push({ at: filePosition, size: size, time: found.nextTime, duration: duration });
    filePosition += size;
    found.nextTime += duration;
  }
  return filePosition;
}
