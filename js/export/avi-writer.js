/*
 * avi-writer.js：把還原後的影片存成「未壓縮」的 .avi
 *
 * AVI 和 MP4 一樣是裝資料的盒子，差別是數字用低位在前的寫法。
 *   畫面  直接存 Y、U、V 像素（格式代號 I420）
 *   聲音  直接存 16 位元的 PCM 樣本
 * 兩者都沒有壓縮，所以檔案會很大。
 */

/* ---------- 盒子 ---------- */

/* 把數字寫成 count 個 byte，低位在前。 */
function aviNumber(value, count) {
  return mp4Number(value, count).reverse();
}

/* 盒子的開頭：4 個字母的名稱 + 內容長度。 */
function aviChunkHeader(name, size) {
  return mp4Join([mp4Text(name), aviNumber(size, 4)]);
}

/* 一個完整的盒子。 */
function aviChunk(name, content) {
  return mp4Join([aviChunkHeader(name, content.length), content]);
}

/* LIST 是「裡面還有盒子」的盒子。 */
function aviList(name, content) {
  return aviChunk("LIST", mp4Join([mp4Text(name), content]));
}

/* ---------- 組成檔案 ---------- */

/*
 *   clip { width, height, fps, frames }，frames 的每一項是 { y, u, v }
 *   pcm  { data, channels, rate }，見 audio-decode.js；沒有聲音時是 null
 * 回傳一個陣列，裡面是依序排列的小段資料，交給 Blob 合併，
 * 避免一次配置幾百 MB 的連續記憶體。
 */
function aviWrite(clip, pcm) {
  const frameSize = clip.width * clip.height * 3 / 2;
  const body = [];        // 畫面與聲音的資料
  const index = [];       // 每一段資料在哪裡
  let position = 4;       // 從 movi 這個名稱開始算的位置

  function addChunk(name, parts, size) {
    body.push(aviChunkHeader(name, size));
    for (let i = 0; i < parts.length; i += 1) {
      body.push(parts[i]);
    }
    index.push(mp4Join([mp4Text(name), aviNumber(16, 4), aviNumber(position, 4), aviNumber(size, 4)]));
    position += 8 + size;
  }

  for (let i = 0; i < clip.frames.length; i += 1) {
    const frame = clip.frames[i];
    addChunk("00db", [frame.y, frame.u, frame.v], frameSize);
    if (pcm !== null) {
      // 每一幀後面接著放同一段時間的聲音
      const from = Math.round(i / clip.fps * pcm.rate) * pcm.channels;
      const to = Math.round((i + 1) / clip.fps * pcm.rate) * pcm.channels;
      const part = pcm.data.subarray(from, to);
      addChunk("01wb", [part], part.byteLength);
    }
  }

  const headers = aviBuildHeaders(clip, pcm, frameSize);
  const indexChunk = aviChunk("idx1", mp4Join(index));
  const riffSize = 4 + headers.length + 8 + position + indexChunk.length;
  return [aviChunkHeader("RIFF", riffSize), mp4Text("AVI "), headers,
    aviChunkHeader("LIST", position), mp4Text("movi")].concat(body, [indexChunk]);
}

/* ---------- 檔頭 ---------- */

/* 檔頭：整支影片的資訊，加上畫面與聲音各自的說明。 */
function aviBuildHeaders(clip, pcm, frameSize) {
  let bytesPerSecond = Math.round(frameSize * clip.fps);
  let streamCount = 1;
  const streams = [aviBuildVideoStream(clip, frameSize)];
  if (pcm !== null) {
    bytesPerSecond += pcm.rate * pcm.channels * 2;
    streamCount = 2;
    streams.push(aviBuildAudioStream(clip, pcm));
  }
  const mainHeader = aviChunk("avih", mp4Join([
    aviNumber(Math.round(1000000 / clip.fps), 4), aviNumber(bytesPerSecond, 4),
    aviNumber(0, 4), aviNumber(0x110, 4), // 有索引，而且畫面與聲音交錯存放
    aviNumber(clip.frames.length, 4), aviNumber(0, 4), aviNumber(streamCount, 4),
    aviNumber(frameSize, 4), aviNumber(clip.width, 4), aviNumber(clip.height, 4), mp4Zeros(16)
  ]));
  return aviList("hdrl", mp4Join([mainHeader].concat(streams)));
}

/* 畫面的說明：幀率、大小、像素格式。 */
function aviBuildVideoStream(clip, frameSize) {
  // 用分數表示幀率，29.97 這類小數也能精確記錄
  const rateScale = 1000;
  const header = aviChunk("strh", mp4Join([
    mp4Text("vids"), mp4Text("I420"), mp4Zeros(12),
    aviNumber(rateScale, 4), aviNumber(Math.round(clip.fps * rateScale), 4),
    aviNumber(0, 4), aviNumber(clip.frames.length, 4),
    aviNumber(frameSize, 4), aviNumber(10000, 4), aviNumber(0, 4),
    mp4Zeros(4), aviNumber(clip.width, 2), aviNumber(clip.height, 2)
  ]));
  const format = aviChunk("strf", mp4Join([
    aviNumber(40, 4), aviNumber(clip.width, 4), aviNumber(clip.height, 4), aviNumber(1, 2),
    aviNumber(12, 2), mp4Text("I420"), aviNumber(frameSize, 4), mp4Zeros(16)
  ]));
  return aviList("strl", mp4Join([header, format]));
}

/* 聲音的說明：聲道數、取樣率、每個樣本幾個位元。 */
function aviBuildAudioStream(clip, pcm) {
  const blockSize = pcm.channels * 2; // 同一個時間點所有聲道的樣本，每個 2 bytes
  const bytesPerSecond = pcm.rate * blockSize;
  const header = aviChunk("strh", mp4Join([
    mp4Text("auds"), mp4Zeros(16),
    aviNumber(blockSize, 4), aviNumber(bytesPerSecond, 4),
    aviNumber(0, 4), aviNumber(pcm.data.length / pcm.channels, 4),
    aviNumber(Math.ceil(bytesPerSecond / clip.fps), 4), aviNumber(10000, 4), aviNumber(blockSize, 4),
    mp4Zeros(8)
  ]));
  const format = aviChunk("strf", mp4Join([
    aviNumber(1, 2), aviNumber(pcm.channels, 2), aviNumber(pcm.rate, 4), // 1 代表 PCM
    aviNumber(bytesPerSecond, 4), aviNumber(blockSize, 2), aviNumber(16, 2)
  ]));
  return aviList("strl", mp4Join([header, format]));
}
