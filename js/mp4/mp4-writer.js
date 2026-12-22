/*
 * mp4-writer.js：把 H.264 的每一幀與聲音裝進 .mp4 檔案
 *
 * 檔案裡主要有三個大盒子：
 *   ftyp  檔案類型
 *   moov  目錄
 *     mvhd   整支影片的長度
 *     trak   每條軌道一個（畫面、聲音）
 *       tkhd   軌道編號、畫面大小、音量
 *       edts   剪輯表，只有聲音使用
 *       mdia   這條軌道的格式，以及位置表 stbl
 *   mdat  真正的壓縮資料（畫面與聲音）
 * 從 mp4Write 開始讀即可。
 */

/* ---------- 主流程 ---------- */

/*
 * 建立 MP4。
 *   video { width, height, fps, sps, pps, frames, audio }
 *   frames 的每一項是 { nal, isKeyFrame }
 *   audio  要一起放進去的聲音，格式見 audio-copy.js；沒有聲音時是 null
 */
function mp4Write(video) {
  const tracks = [mp4PrepareVideo(video)];
  if (video.audio !== null) {
    tracks.push(mp4PrepareAudio(video));
  }
  const chunks = mp4Interleave(tracks);

  const fileType = mp4Box("ftyp", [
    mp4Text("isom"), mp4Number(512, 4), mp4Text("isomavc1mp41")
  ]);
  // 目錄裡要寫資料的位置，但位置又取決於目錄多大，所以先做一次量大小
  const measured = mp4BuildDirectory(video, tracks, 0);
  const dataStart = fileType.length + measured.length + 8;
  const directory = mp4BuildDirectory(video, tracks, dataStart);
  const data = mp4Box("mdat", chunks);
  return mp4Join([fileType, directory, data]);
}

/*
 * 畫面與聲音整理成同樣的格式，後面就能用同一套程式處理。
 *   samples    每一幀或每一包聲音的資料
 *   durations  每一個占幾個時間單位
 *   timeScale  1 秒有幾個時間單位
 *   chunks     分成幾段存放，由 mp4Interleave 填入
 */
function mp4PrepareVideo(video) {
  const track = {
    kind: "video", samples: [], durations: [], timeScale: video.fps, skip: 0, delay: 0, chunks: []
  };
  for (let i = 0; i < video.frames.length; i += 1) {
    const nal = video.frames[i].nal;
    track.samples.push(mp4Join([mp4Number(nal.length, 4), nal])); // 每一幀前面加上長度
    track.durations.push(1); // 時間單位設成 fps，所以每一幀剛好占 1 個單位
  }
  return track;
}

/* 整理聲音。資料已經準備好，只要換成同樣的格式。 */
function mp4PrepareAudio(video) {
  const audio = video.audio;
  return {
    kind: "audio", samples: audio.packets, durations: audio.durations, timeScale: audio.timeScale,
    skip: audio.skip, delay: audio.delay, chunks: []
  };
}

/*
 * 決定資料的存放順序：每 1 秒的畫面後面，接著放同 1 秒的聲音。
 * 交錯存放，播放器才不用在檔案裡跳來跳去。
 */
function mp4Interleave(tracks) {
  const parts = [];
  const next = [];  // 每條軌道下一個要放的是第幾個
  const times = []; // 每條軌道目前放到什麼時間
  let remaining = 0;
  for (let i = 0; i < tracks.length; i += 1) {
    next.push(0);
    times.push(tracks[i].delay - tracks[i].skip);
    remaining += tracks[i].samples.length;
  }
  let position = 0;
  for (let second = 1; remaining > 0; second += 1) {
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      const chunk = { position: position, count: 0 };
      while (next[i] < track.samples.length && times[i] < second * track.timeScale) {
        const sample = track.samples[next[i]];
        parts.push(sample);
        position += sample.length;
        times[i] += track.durations[next[i]];
        next[i] += 1;
        chunk.count += 1;
        remaining -= 1;
      }
      if (chunk.count > 0) {
        track.chunks.push(chunk);
      }
    }
  }
  return parts;
}

/* ---------- 目錄 ---------- */

/* 整支影片的時間單位：千分之一幀，剪輯表才能寫出精確的時間。 */
function mp4MovieScale(video) {
  return video.fps * 1000;
}

/* 畫面的旋轉與縮放設定：不旋轉、不縮放。 */
function mp4Matrix() { // 不旋轉、不縮放
  return mp4Join([
    mp4Number(65536, 4), mp4Zeros(12), mp4Number(65536, 4), mp4Zeros(12), mp4Number(1073741824, 4)
  ]);
}

/* 整個 moov 盒子。dataStart 是壓縮資料在檔案的起點。 */
function mp4BuildDirectory(video, tracks, dataStart) {
  const movieHeader = mp4FullBox("mvhd", 0, [
    mp4Zeros(8), mp4Number(mp4MovieScale(video), 4), mp4Number(video.frames.length * 1000, 4),
    mp4Number(65536, 4), mp4Number(256, 2), mp4Zeros(10), mp4Matrix(), mp4Zeros(24),
    mp4Number(tracks.length + 1, 4)
  ]);
  const parts = [movieHeader];
  for (let i = 0; i < tracks.length; i += 1) {
    parts.push(mp4BuildTrack(video, tracks[i], i + 1, dataStart));
  }
  return mp4Box("moov", parts);
}

/* 一條軌道的 trak 盒子。 */
function mp4BuildTrack(video, track, trackId, dataStart) {
  let mediaDuration = 0;
  for (let i = 0; i < track.durations.length; i += 1) {
    mediaDuration += track.durations[i];
  }

  // 畫面與聲音只有這幾個欄位不同
  let volume = 0;
  let width = video.width;
  let height = video.height;
  let handlerType = "vide";
  let handlerName = "VideoHandler";
  let typeHeader = mp4FullBox("vmhd", 1, [mp4Zeros(8)]);
  if (track.kind === "audio") {
    volume = 256; // 代表 1.0，也就是原本的音量
    width = 0;
    height = 0;
    handlerType = "soun";
    handlerName = "SoundHandler";
    typeHeader = mp4FullBox("smhd", 0, [mp4Zeros(4)]);
  }

  const trackHeader = mp4FullBox("tkhd", 3, [
    mp4Zeros(8), mp4Number(trackId, 4), mp4Zeros(4), mp4Number(video.frames.length * 1000, 4),
    mp4Zeros(12), mp4Number(volume, 2), mp4Zeros(2), mp4Matrix(),
    mp4Number(width * 65536, 4), mp4Number(height * 65536, 4)
  ]);
  const mediaHeader = mp4FullBox("mdhd", 0, [
    mp4Zeros(8), mp4Number(track.timeScale, 4), mp4Number(mediaDuration, 4), mp4Number(0x55c4, 2), mp4Zeros(2)
  ]);
  const handler = mp4FullBox("hdlr", 0, [
    mp4Zeros(4), mp4Text(handlerType), mp4Zeros(12), mp4Text(handlerName), mp4Zeros(1)
  ]);
  const dataInfo = mp4Box("dinf", [
    mp4FullBox("dref", 0, [mp4Number(1, 4), mp4FullBox("url ", 1, [])])
  ]);
  const mediaInfo = mp4Box("minf", [typeHeader, dataInfo, mp4BuildSampleTable(video, track, dataStart)]);

  const parts = [trackHeader];
  if (track.kind === "audio") {
    parts.push(mp4BuildEditList(video, track, mediaDuration));
  }
  parts.push(mp4Box("mdia", [mediaHeader, handler, mediaInfo]));
  return mp4Box("trak", parts);
}

/*
 * 剪輯表：告訴播放器聲音要從哪裡開始播、播多久，畫面與聲音才會對準。
 */
function mp4BuildEditList(video, track, mediaDuration) {
  const movieScale = mp4MovieScale(video);
  const delay = Math.round(track.delay * movieScale / track.timeScale);
  const available = Math.floor((mediaDuration - track.skip) * movieScale / track.timeScale);
  const duration = Math.min(video.frames.length * 1000 - delay, available);
  const edits = [];
  if (delay > 0) {
    // 聲音比較晚開始：先空一段。全部是 1 代表「這段沒有聲音」
    edits.push(mp4Number(delay, 4), mp4Number(0xffffffff, 4), mp4Number(65536, 4));
  }
  edits.push(mp4Number(duration, 4), mp4Number(track.skip, 4), mp4Number(65536, 4));
  return mp4Box("edts", [mp4FullBox("elst", 0, [mp4Number(edits.length / 3, 4)].concat(edits))]);
}

/* ---------- 位置表：每一幀在檔案的哪裡 ---------- */

/* 整個 stbl 盒子。 */
function mp4BuildSampleTable(video, track, dataStart) {
  // stts：連續幾個一樣長的寫成一組 [幾個, 多長]
  const timing = [];
  let runLength = 0;
  for (let i = 0; i < track.durations.length; i += 1) {
    runLength += 1;
    if (i + 1 === track.durations.length || track.durations[i + 1] !== track.durations[i]) {
      timing.push(mp4Number(runLength, 4), mp4Number(track.durations[i], 4));
      runLength = 0;
    }
  }
  const sizes = [];
  for (let i = 0; i < track.samples.length; i += 1) {
    sizes.push(mp4Number(track.samples[i].length, 4));
  }
  const chunkRules = [];
  const positions = [];
  for (let i = 0; i < track.chunks.length; i += 1) {
    chunkRules.push(mp4Number(i + 1, 4), mp4Number(track.chunks[i].count, 4), mp4Number(1, 4));
    positions.push(mp4Number(dataStart + track.chunks[i].position, 4));
  }

  let entry = null;
  if (track.kind === "audio") {
    entry = video.audio.entry;
  } else {
    entry = mp4BuildVideoEntry(video);
  }
  const parts = [
    mp4FullBox("stsd", 0, [mp4Number(1, 4), entry]),
    mp4FullBox("stts", 0, [mp4Number(timing.length / 2, 4)].concat(timing)),
    // 每一段存了幾幀
    mp4FullBox("stsc", 0, [mp4Number(track.chunks.length, 4)].concat(chunkRules)),
    mp4FullBox("stsz", 0, [mp4Number(0, 4), mp4Number(sizes.length, 4)].concat(sizes)),
    // 每一段在檔案的哪裡
    mp4FullBox("stco", 0, [mp4Number(positions.length, 4)].concat(positions))
  ];
  if (track.kind === "video") {
    // 可以直接跳過去播放的 I 幀
    const keyFrames = [];
    for (let i = 0; i < video.frames.length; i += 1) {
      if (video.frames[i].isKeyFrame) {
        keyFrames.push(mp4Number(i + 1, 4));
      }
    }
    parts.push(mp4FullBox("stss", 0, [mp4Number(keyFrames.length, 4)].concat(keyFrames)));
  }
  return mp4Box("stbl", parts);
}

/* 畫面的格式說明，avcC 是解碼器需要的 SPS 與 PPS。 */
function mp4BuildVideoEntry(video) {
  const config = mp4Box("avcC", [
    new Uint8Array([1, video.sps[1], video.sps[2], video.sps[3], 0xff, 0xe1]),
    mp4Number(video.sps.length, 2), video.sps,
    new Uint8Array([1]),
    mp4Number(video.pps.length, 2), video.pps
  ]);
  return mp4Box("avc1", [
    mp4Zeros(6), mp4Number(1, 2), mp4Zeros(16),
    mp4Number(video.width, 2), mp4Number(video.height, 2),
    mp4Number(4718592, 4), mp4Number(4718592, 4), mp4Zeros(4), mp4Number(1, 2),
    mp4Zeros(32), mp4Number(24, 2), mp4Number(65535, 2), config
  ]);
}
