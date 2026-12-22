/*
 * video-page.js：「影片」裡「壓縮」的起點：按鈕、上傳與預覽原影片
 *
 * 接下來的工作分在同一個資料夾的其他檔案：
 *   video-compress.js  依設定壓縮，以及進度與取消
 *   video-player.js    原影片、壓縮後、兩邊一起，以及音量
 *   video-results.js   結果數值與對比區
 */

const videoState = {
  file: null,
  fileUrl: "",
  info: null,         // 從 MP4 目錄讀到的編碼、幀率等資訊
  audio: null,        // 原影片的聲音索引，見 audio-copy.js；null 代表還在讀取
  copiedAudio: null,  // 已經複製到壓縮後影片的聲音；null 代表沒有
  isAutoMuted: false, // 同時播放時，原影片是不是由程式暫時靜音
  view: "original",   // 目前的檢視方式，見 video-player.js
  compareStart: 0,    // 壓縮的這一段從原影片的第幾秒開始
  video: null,        // 用來取畫面的 <video>（不顯示在網頁上）
  task: null,         // 進行中的讀取工作，可以取消
  compressed: null,   // 壓縮後的 .mp4 內容
  compressedUrl: ""
};

/* 網站啟動時執行一次，設定每個按鈕要做的事。 */
function setupVideoPage() {
  setupFileDrop("video-stage", "video-input", loadVideo);
  byId("video-sample").addEventListener("click", startSampleVideo);
  byId("video-replace").addEventListener("click", function () {
    byId("video-input").click();
  });
  byId("video-qp").addEventListener("input", function () {
    setText("video-qp-value", byId("video-qp").value);
  });
  const planFields = ["video-size", "video-fps", "video-from", "video-length"];
  for (let i = 0; i < planFields.length; i += 1) {
    byId(planFields[i]).addEventListener("input", showVideoPlan);
  }
  byId("video-form").addEventListener("submit", function (event) {
    event.preventDefault();
    startVideoCompression();
  });
  byId("video-cancel").addEventListener("click", cancelVideoCompression);
  setupVideoView();
  setupVideoSound();
  byId("video-download").addEventListener("click", function () {
    saveFile(new Blob([videoState.compressed], { type: "video/mp4" }),
      baseName(videoState.file.name) + "_壓縮.mp4", "video-status");
  });
  byId("video-to-unpack").addEventListener("click", function () {
    const name = baseName(videoState.file.name) + "_壓縮.mp4";
    showView("video-unpack");
    unpackVideoFile(new File([videoState.compressed], name, { type: "video/mp4" }));
  });
}

/* 產生並載入範例影片。 */
function startSampleVideo() {
  byId("video-sample").disabled = true;
  createSampleVideo(function (progress) {
    showStatus("video-status", "正在產生範例影片 " + Math.round(progress * 100) + "%", "info");
  }, function (file) {
    byId("video-sample").disabled = false;
    loadVideo(file);
  });
}

/* 載入使用者選的影片。 */
function loadVideo(file) {
  if (file.type.indexOf("image/") === 0) {
    showStatus("video-status", "這是照片，請改到「照片」頁。", "error");
    return;
  }
  cancelVideoCompression();
  const url = URL.createObjectURL(file);
  showStatus("video-status", "讀取影片中。", "info");
  openVideoFile(url, function (video) {
    if (videoState.fileUrl !== "") {
      URL.revokeObjectURL(videoState.fileUrl);
    }
    videoState.file = file;
    videoState.fileUrl = url;
    videoState.video = video;
    videoState.info = null;
    videoState.audio = null;
    videoState.copiedAudio = null;
    videoState.compressed = null;
    showOriginalVideo();
    audioOpenTrack(file, function (audio) {
      if (videoState.file === file) {
        videoState.audio = audio;
        showOriginalSound();
      }
    });
    mp4ReadInfo(file, function (info) {
      // 讀取需要一點時間，確認使用者還沒換成別的檔案，也還沒開始顯示結果
      if (videoState.file === file && videoState.compressed === null) {
        videoState.info = info;
        showVideoComparison(null);
      }
    });
  }, function (message) {
    URL.revokeObjectURL(url);
    showStatus("video-status", message, "error");
  });
}

/* 顯示原影片預覽，並清掉上一次的結果。 */
function showOriginalVideo() {
  const video = videoState.video;
  byId("video-original").src = videoState.fileUrl;
  setText("video-caption", videoState.file.name + "，" + video.videoWidth + " x " + video.videoHeight +
    "，" + video.duration.toFixed(1) + " 秒，" + formatBytes(videoState.file.size));

  byId("video-from").value = 0;
  byId("video-from").max = Math.max(0, video.duration - 0.1).toFixed(1);
  byId("video-length").max = Math.max(0.1, video.duration).toFixed(1);
  byId("video-length").value = Math.min(10, video.duration).toFixed(1);

  setVisible("video-drop", false);
  setVisible("video-viewer", true);
  setVisible("video-volume-row", false);
  setVisible("video-results", false);
  setVisible("video-info", true);
  showVideoComparison(null);
  byId("video-start").disabled = true; // 等聲音的索引讀完才能開始
  setText("video-sound-note", "正在讀取聲音。");
  setVideoView("original");
  resetVideoSteps();
  showStatus("video-status", "", "info");
  showVideoPlan();
}

/* 聲音的索引讀完後，說明會怎麼處理，並允許開始壓縮。 */
function showOriginalSound() {
  const audio = videoState.audio;
  let note = "這支影片沒有聲音。";
  if (audio.state === "copy") {
    note = "聲音（" + audio.codec + "）會直接複製，不重新壓縮，音質不變。";
  } else if (audio.state === "unsupported") {
    note = "聲音是 " + audio.codec + " 格式，無法直接放進 MP4，壓縮後會沒有聲音。";
  } else if (audio.state === "unknown") {
    note = "讀不到這支影片的聲音，壓縮後會沒有聲音。";
  }
  setText("video-sound-note", note);
  setVisible("video-volume-row", audio.state !== "none");
  byId("video-start").disabled = false;
  showVideoComparison(null);
}
