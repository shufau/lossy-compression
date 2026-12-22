/*
 * audio-copy.js：把原影片的聲音「直接複製」到壓縮後的影片
 *
 * 聲音在原檔裡本來就已經壓縮過（例如 AAC），切成一小包一小包，每包約 0.02 秒。
 * 這裡不解開也不重新壓縮，只挑出需要的那幾包，原封不動放進新的 MP4，
 * 所以音質和原檔完全相同。
 *
 * 讀取工作分成兩個檔案，讀完都會得到同樣格式的 track：
 *   audio-from-mp4.js   MP4、MOV
 *   audio-from-mkv.js   WebM、MKV
 * track {
 *   codec      格式名稱，例如 AAC
 *   entry      放進 MP4 目錄的聲音格式說明
 *   timeScale  1 秒分成幾個時間單位
 *   packets    每一包的 { at 在檔案的位置, size 大小, time 開始時間, duration 長度 }
 * }
 */

/* ---------- 複製 ---------- */

/* 從切點往前多帶 0.1 秒。聲音的每一包會用到前一包的內容，少了它開頭會有雜音。 */
const AUDIO_LEAD_SECONDS = 0.1;

/*
 * 讀取聲音的索引，完成後呼叫 onDone(result)。
 * result { state, codec, track }，state 有四種：
 *   "copy"         可以複製
 *   "none"         影片沒有聲音
 *   "unsupported"  有聲音，但這種格式不能放進 MP4
 *   "unknown"      讀不出來
 */
function audioOpenTrack(file, onDone) {
  function fail() {
    onDone({ state: "unknown", codec: "無法得知", track: null });
  }
  file.slice(0, 4).arrayBuffer().then(function (buffer) {
    const start = new Uint8Array(buffer);
    if (start.length === 4 && mp4ReadNumber(start, 0, 4) === 0x1a45dfa3) { // WebM 與 MKV 的開頭
      file.arrayBuffer().then(function (content) {
        let result = null;
        try {
          result = mkvReadAudio(new Uint8Array(content));
        } catch (error) {
          fail();
          return;
        }
        onDone(result);
      }, fail);
      return;
    }
    mp4ReadAudio(file, onDone, fail);
  }, fail);
}

/*
 * 取出 startTime 開始、長 seconds 秒的聲音，完成後呼叫 onDone(audio)。
 * 這段時間沒有聲音時 audio 是 null。
 * audio { entry, timeScale, packets, durations, skip, delay, byteCount }
 *   skip   播放時要跳過的開頭（前面多帶的部分）
 *   delay  聲音比畫面晚開始多久
 */
function audioCutSegment(file, track, startTime, seconds, onDone, onError) {
  const scale = track.timeScale;
  const start = Math.round(startTime * scale);
  const end = Math.round((startTime + seconds) * scale);
  const lead = Math.round(AUDIO_LEAD_SECONDS * scale);
  const chosen = [];
  let firstByte = Infinity;
  let lastByte = 0;
  for (let i = 0; i < track.packets.length; i += 1) {
    const packet = track.packets[i];
    if (packet.time + packet.duration > start - lead && packet.time < end) {
      chosen.push(packet);
      firstByte = Math.min(firstByte, packet.at);
      lastByte = Math.max(lastByte, packet.at + packet.size);
    }
  }
  if (chosen.length === 0 || chosen[chosen.length - 1].time + chosen[chosen.length - 1].duration <= start) {
    onDone(null);
    return;
  }

  file.slice(firstByte, lastByte).arrayBuffer().then(function (buffer) {
    const bytes = new Uint8Array(buffer);
    const audio = {
      entry: track.entry,
      timeScale: scale,
      packets: [],
      durations: [],
      skip: Math.max(0, start - chosen[0].time),
      delay: Math.max(0, chosen[0].time - start),
      byteCount: 0
    };
    for (let i = 0; i < chosen.length; i += 1) {
      const from = chosen[i].at - firstByte;
      audio.packets.push(bytes.subarray(from, from + chosen[i].size));
      audio.byteCount += chosen[i].size;
      if (i + 1 < chosen.length) {
        audio.durations.push(chosen[i + 1].time - chosen[i].time);
      } else {
        audio.durations.push(chosen[i].duration);
      }
    }
    if (track.codec === "Opus") {
      audio.entry = audioSetOpusSkip(track.entry, audio.skip);
    }
    onDone(audio);
  }, onError);
}

/*
 * Opus 的格式說明裡也記著「開頭要跳過多少」，瀏覽器是看這個值，
 * 所以要改成和切點一致，聲音才不會變慢。
 */
function audioSetOpusSkip(entry, skip) {
  const result = entry.slice();
  const at = 46; // 固定位置：外盒 8 + 固定欄位 28 + dOps 盒子 8 + 版本與聲道數 2
  result.set(mp4Number(skip, 2), at);
  return result;
}

/* ---------- 聲音格式說明 ---------- */

/*
 * 播放器要先讀到格式說明，才知道怎麼解開後面的聲音。
 *   esds  AAC 與 MP3 使用
 *   dOps  Opus 使用
 */

/* 組成 MP4 的聲音格式說明。config 是解碼器需要的設定盒子（esds、dOps 等）。 */
function audioBuildEntry(name, channels, sampleRate, config) {
  let rate = sampleRate;
  if (rate > 65535) {
    rate = 0; // 這個欄位只有 16 位元，放不下時以 config 裡的為準
  }
  return mp4Box(name, [
    mp4Zeros(6), mp4Number(1, 2), mp4Zeros(8),
    mp4Number(channels, 2), mp4Number(16, 2), mp4Zeros(4), mp4Number(rate * 65536, 4),
    config
  ]);
}

/* AAC 與 MP3 的設定盒子。type 是格式代號，settings 是 AAC 解碼器需要的設定（MP3 沒有，傳 null）。 */
function audioBuildEsds(type, settings) {
  let decoder = mp4Join([new Uint8Array([type, 0x15]), mp4Zeros(11)]);
  if (settings !== null) {
    decoder = mp4Join([decoder, audioDescriptor(5, settings)]);
  }
  const stream = mp4Join([mp4Zeros(3), audioDescriptor(4, decoder), audioDescriptor(6, new Uint8Array([2]))]);
  return mp4FullBox("esds", 0, [audioDescriptor(3, stream)]);
}

/* esds 裡的一個欄位：種類 + 長度 + 內容。長度每個 byte 只用 7 個位元。 */
function audioDescriptor(tag, content) {
  return mp4Join([
    new Uint8Array([tag, 0x80 | (content.length >> 7), content.length & 127]), content
  ]);
}

/* 內容和原本的 OpusHead 相同，只是 MP4 規定數字的高位在前，所以要反過來寫。 */
function audioBuildOpusConfig(head) {
  return mp4Box("dOps", [new Uint8Array([
    0, head[9], head[11], head[10], head[15], head[14], head[13], head[12], head[17], head[16], head[18]
  ]), head.slice(19)]);
}
