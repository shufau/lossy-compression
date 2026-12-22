/*
 * audio-decode.js：解開 MP4 裡的聲音，給解壓縮頁播放與存成 AVI
 *
 * 聲音不是本網站壓縮的（只是從原檔複製過來），格式也有好幾種，
 * 所以這一步交給瀏覽器內建的解碼器；畫面仍然使用自己寫的 H.264 解碼器。
 */

const AUDIO_DECODE_RATE = 48000; // 解開後每秒有幾個聲音樣本

/*
 * 解開檔案裡的聲音，完成後呼叫 onDone(sound)。
 * sound { state, codec, buffer, delay }
 *   state   "ready" 成功、"none" 沒有聲音、"failed" 解不開
 *   buffer  瀏覽器的 AudioBuffer，裡面是還原後的聲音
 *   delay   聲音比畫面晚幾秒開始
 */
function audioDecodeFile(file, onDone) {
  audioOpenTrack(file, function (result) {
    function fail() {
      onDone({ state: "failed", codec: result.codec, buffer: null, delay: 0 });
    }
    if (result.state === "none") {
      onDone({ state: "none", codec: "", buffer: null, delay: 0 });
      return;
    }
    if (result.state !== "copy" || result.track.packets.length === 0) {
      fail();
      return;
    }
    file.arrayBuffer().then(function (content) {
      const context = new OfflineAudioContext(1, 1, AUDIO_DECODE_RATE);
      context.decodeAudioData(content).then(function (buffer) {
        const track = result.track;
        onDone({
          state: "ready",
          codec: result.codec,
          buffer: buffer,
          delay: Math.max(0, track.packets[0].time / track.timeScale)
        });
      }, fail);
    }, fail);
  });
}

/*
 * 把聲音排成 PCM：每個樣本用 16 位元的整數表示，左右聲道輪流放。
 * 長度固定是 seconds 秒，和畫面一樣長；聲音不夠長的地方是 0（靜音）。
 * 回傳 { data, channels, rate }，超過 2 個聲道時只取前 2 個。
 */
function audioToPcm(sound, seconds) {
  const buffer = sound.buffer;
  const rate = buffer.sampleRate;
  const channels = Math.min(2, buffer.numberOfChannels);
  const total = Math.round(seconds * rate);
  const start = Math.round(sound.delay * rate);
  const data = new Int16Array(total * channels);
  for (let channel = 0; channel < channels; channel += 1) {
    const wave = buffer.getChannelData(channel); // 每個樣本是 -1 到 1 的小數
    const count = Math.min(wave.length, total - start);
    for (let i = 0; i < count; i += 1) {
      const value = Math.max(-1, Math.min(1, wave[i]));
      data[(start + i) * channels + channel] = Math.round(value * 32767);
    }
  }
  return { data: data, channels: channels, rate: rate };
}
