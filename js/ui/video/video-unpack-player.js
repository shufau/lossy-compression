/*
 * video-unpack-player.js：播放解壓縮後的影片
 *
 * 畫面是把還原的每一幀畫到 canvas 上，沒有現成的播放器，
 * 所以聲音也要自己播，使用瀏覽器內建的 Web Audio。
 */

/* ---------- 畫面 ---------- */

/* 畫出第 index 幀，並更新拖桿與文字。 */
function showUnpackFrame(index) {
  const clip = videoUnpackState.clip;
  const canvas = byId("video-unpack-canvas");
  const context = canvas.getContext("2d");
  const image = context.createImageData(clip.width, clip.height);
  h264PlanesToRgba(clip.frames[index], clip.width, clip.height, image.data);
  context.putImageData(image, 0, 0);
  videoUnpackState.frameIndex = index;
  byId("video-unpack-seek").value = index;
  setText("video-unpack-frame", (index + 1) + " / " + clip.frames.length + " 幀");
}

/* 播放或暫停。 */
function toggleUnpackPlayback() {
  if (videoUnpackState.timer !== 0) {
    stopUnpackPlayback();
    return;
  }
  const clip = videoUnpackState.clip;
  let firstFrame = videoUnpackState.frameIndex;
  if (firstFrame === clip.frames.length - 1) {
    firstFrame = 0; // 已經在結尾，從頭開始
  }
  startUnpackSound(firstFrame / clip.fps);
  const startTime = unpackClock();
  setText("video-unpack-play", "暫停");
  videoUnpackState.timer = setInterval(function () {
    // 依照經過的時間決定該顯示哪一幀，電腦慢時會自動跳幀
    const passed = Math.floor((unpackClock() - startTime) * clip.fps);
    const index = Math.min(firstFrame + passed, clip.frames.length - 1);
    if (index !== videoUnpackState.frameIndex) {
      showUnpackFrame(index);
    }
    if (firstFrame + passed >= clip.frames.length) {
      stopUnpackPlayback(); // 最後一幀也播完了
    }
  }, 1000 / clip.fps / 2);
}

/* 停止播放畫面與聲音。 */
function stopUnpackPlayback() {
  if (videoUnpackState.timer !== 0) {
    clearInterval(videoUnpackState.timer);
    videoUnpackState.timer = 0;
  }
  stopUnpackSound();
  setText("video-unpack-play", "播放");
}

/* ---------- 聲音 ---------- */

const videoUnpackSound = {
  context: null, // 瀏覽器的聲音播放環境，第一次播放時才建立
  volume: null,  // 控制音量的節點
  source: null   // 正在播放的聲音；null 代表沒有在播放
};

/* 設定音量拖桿。 */
function setupUnpackSound() {
  const slider = byId("video-unpack-volume");
  slider.addEventListener("input", function () {
    setText("video-unpack-volume-value", slider.value + "%");
    if (videoUnpackSound.volume !== null) {
      videoUnpackSound.volume.gain.value = Number(slider.value) / 100;
    }
  });
}

/* 從影片的第 startTime 秒開始播放。沒有聲音時什麼都不做。 */
function startUnpackSound(startTime) {
  const sound = videoUnpackState.sound;
  if (sound.state !== "ready") {
    return;
  }
  if (videoUnpackSound.context === null) {
    const created = new AudioContext();
    videoUnpackSound.context = created;
    videoUnpackSound.volume = created.createGain();
    videoUnpackSound.volume.connect(created.destination);
  }
  const context = videoUnpackSound.context;
  context.resume();
  videoUnpackSound.volume.gain.value = Number(byId("video-unpack-volume").value) / 100;

  const source = context.createBufferSource();
  source.buffer = sound.buffer;
  source.connect(videoUnpackSound.volume);
  const position = startTime - sound.delay; // 要從聲音的第幾秒開始
  if (position >= 0) {
    source.start(0, position);
  } else {
    source.start(context.currentTime - position); // 聲音還沒開始，先等一下
  }
  videoUnpackSound.source = source;
}

/* 停止聲音。 */
function stopUnpackSound() {
  if (videoUnpackSound.source !== null) {
    videoUnpackSound.source.stop();
    videoUnpackSound.source = null;
  }
}

/* 播放用的時鐘（秒）。有聲音時以聲音的時間為準，畫面才會和聲音對齊。 */
function unpackClock() {
  if (videoUnpackSound.source !== null) {
    return videoUnpackSound.context.currentTime;
  }
  return performance.now() / 1000;
}
