/*
 * video-player.js：播放與比較影片：原影片、壓縮後、兩邊一起，以及音量
 */

/* ---------- 檢視方式 ---------- */

/* 壓縮完成後，載入結果並切換到「壓縮後」。 */
function showCompressedVideo(plan) {
  if (videoState.compressedUrl !== "") {
    URL.revokeObjectURL(videoState.compressedUrl);
  }
  videoState.compressedUrl = URL.createObjectURL(new Blob([videoState.compressed], { type: "video/mp4" }));
  byId("video-restored").src = videoState.compressedUrl;
  videoState.compareStart = plan.startTime;
  byId("video-original").currentTime = plan.startTime;
  setVisible("video-results", true);
  showStatus("video-status", "", "info");
  setVideoView("restored");
}

/* 網站啟動時執行一次，設定檢視與同時播放按鈕。 */
function setupVideoView() {
  const buttons = document.querySelectorAll("#video-views button");
  for (let i = 0; i < buttons.length; i += 1) {
    buttons[i].addEventListener("click", function () {
      alignVideos();
      setVideoView(buttons[i].value);
    });
  }

  byId("video-play").addEventListener("click", toggleBothVideos);
  const original = byId("video-original");
  const restored = byId("video-restored");
  restored.addEventListener("play", updatePlayButton);
  restored.addEventListener("pause", updatePlayButton);
  restored.addEventListener("ended", function () {
    if (videoState.view === "both") {
      original.pause(); // 原影片可能比較長，壓縮的這一段播完就一起停
    }
  });
}

/* view：original 原影片、restored 壓縮後、both 兩邊一起 */
function setVideoView(view) {
  videoState.view = view;
  byId("video-original").pause();
  byId("video-restored").pause();

  const hasResult = videoState.compressed !== null;
  const buttons = document.querySelectorAll("#video-views button");
  for (let i = 0; i < buttons.length; i += 1) {
    buttons[i].setAttribute("aria-pressed", String(buttons[i].value === view));
    buttons[i].disabled = !hasResult && buttons[i].value !== "original";
  }
  setVisible("video-before", view !== "restored");
  setVisible("video-after", view !== "original");
  setVisible("video-play", view === "both");
  byId("video-pair").classList.toggle("both", view === "both");
  updatePlayButton();
}

/* 切換檢視前，讓兩支影片停在同一個畫面，才方便比較。 */
function alignVideos() {
  if (videoState.compressed === null) {
    return;
  }
  const original = byId("video-original");
  const restored = byId("video-restored");
  if (videoState.view === "original") {
    // 壓縮後的影片可能只有其中一段，超出範圍時停在開頭或結尾
    const time = original.currentTime - videoState.compareStart;
    restored.currentTime = Math.max(0, Math.min(time, restored.duration));
  } else {
    original.currentTime = videoState.compareStart + restored.currentTime;
  }
}

/* 兩支影片從同一個畫面開始一起播放，再按一次就一起暫停。 */
function toggleBothVideos() {
  const original = byId("video-original");
  const restored = byId("video-restored");
  if (!restored.paused) {
    original.pause();
    restored.pause();
    return;
  }
  if (restored.ended) {
    restored.currentTime = 0;
  }
  original.currentTime = videoState.compareStart + restored.currentTime;
  original.play();
  restored.play();
}

/* 按鈕文字跟著播放狀態改變。 */
function updatePlayButton() {
  if (byId("video-restored").paused) {
    setText("video-play", "同時播放");
  } else {
    setText("video-play", "同時暫停");
  }
}

/* ---------- 音量 ---------- */

/* 音量拖桿同時控制兩支影片，也和影片自己的音量按鈕保持一致。 */
function setupVideoSound() {
  const players = [byId("video-original"), byId("video-restored")];
  const slider = byId("video-volume");

  slider.addEventListener("input", function () {
    for (let i = 0; i < players.length; i += 1) {
      players[i].volume = Number(slider.value) / 100;
      players[i].muted = false;
    }
    videoState.isAutoMuted = false;
    updateVideoMuting();
  });

  for (let i = 0; i < players.length; i += 1) {
    const player = players[i];
    const other = players[1 - i];
    player.addEventListener("volumechange", function () {
      other.volume = player.volume;
      slider.value = Math.round(player.volume * 100);
      setText("video-volume-value", slider.value + "%");
    });
    player.addEventListener("play", updateVideoMuting);
    player.addEventListener("pause", updateVideoMuting);
  }
}

/*
 * 兩支一起播放時，同樣的聲音會重疊成回音，所以先把原影片靜音，
 * 只播壓縮後影片的聲音；停下來後再恢復。
 */
function updateVideoMuting() {
  const original = byId("video-original");
  const restored = byId("video-restored");
  const isBothPlaying = !original.paused && !restored.paused && videoState.copiedAudio !== null;
  if (isBothPlaying && !original.muted) {
    original.muted = true;
    videoState.isAutoMuted = true;
  } else if (!isBothPlaying && videoState.isAutoMuted) {
    original.muted = false;
    videoState.isAutoMuted = false;
  }
}
