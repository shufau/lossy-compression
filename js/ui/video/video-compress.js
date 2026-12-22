/*
 * video-compress.js：依照設定壓縮影片
 *
 * 流程：算出輸出大小與幀數 -> 一幀一幀取出像素 -> 呼叫 h264EncodeFrame 壓縮
 *       -> 複製同一段時間的聲音 -> 用 mp4Write 裝成 MP4
 */

/* ---------- 設定：要輸出多大、幾幀，以及拿多大的原檔案來比較 ---------- */

/* 依設定算出輸出大小與幀數。 */
function createVideoPlan() {
  const video = videoState.video;
  const limit = Number(byId("video-size").value); // 短邊上限，0 代表原尺寸
  const shortSide = Math.min(video.videoWidth, video.videoHeight);
  let scale = 1;
  if (limit > 0 && shortSide > limit) {
    scale = limit / shortSide;
  }
  const fps = Number(byId("video-fps").value);
  let startTime = Number(byId("video-from").value);
  startTime = Math.max(0, Math.min(startTime, video.duration));
  let length = Number(byId("video-length").value);
  length = Math.max(0, Math.min(length, video.duration - startTime));
  return {
    // 顏色縮小一半儲存，所以長寬必須是偶數
    width: Math.max(16, Math.round(video.videoWidth * scale / 2) * 2),
    height: Math.max(16, Math.round(video.videoHeight * scale / 2) * 2),
    fps: fps,
    startTime: startTime,
    frameCount: Math.max(1, Math.round(length * fps))
  };
}

/* 在設定欄顯示將要壓縮的幀數與大小。 */
function showVideoPlan() {
  if (videoState.video === null) {
    return;
  }
  const plan = createVideoPlan();
  setText("video-plan", "將壓縮 " + plan.frameCount + " 幀，" + plan.width + " x " + plan.height);
}

/* 是否只壓縮了影片的其中一段。 */
function isPartOfVideo(plan) {
  return Math.abs(videoState.video.duration - plan.frameCount / plan.fps) > 0.1;
}

/*
 * 拿來和壓縮後比較的「原檔案大小」。
 * 只壓縮其中一段時，拿整支檔案來比並不公平，所以依時間比例換算。
 */
function originalSizeOfSegment(plan) {
  if (!isPartOfVideo(plan)) {
    return videoState.file.size;
  }
  const duration = plan.frameCount / plan.fps;
  return videoState.file.size * duration / videoState.video.duration;
}

/* ---------- 執行壓縮 ---------- */

/* 按下「壓縮影片」後執行。 */
function startVideoCompression() {
  const plan = createVideoPlan();
  const encoder = h264CreateEncoder({
    width: plan.width,
    height: plan.height,
    fps: plan.fps,
    qp: Number(byId("video-qp").value)
  });
  const frames = [];
  const counter = createDistortionCounter();
  const startTime = performance.now();

  setVideoBusy(true);
  byId("video-original").pause();
  updateVideoProgress(0, plan.frameCount, startTime);

  videoState.task = readVideoFrames(videoState.video, plan, function (rgba, index) {
    const result = h264EncodeFrame(encoder, rgba);
    frames.push({ nal: result.nal, isKeyFrame: result.isKeyFrame });
    // result.picture 就是解碼端會看到的畫面，直接拿來和原始亮度比較
    distortionAddPlane(counter, encoder.source.y, encoder.source.width,
      result.picture.y, result.picture.width, plan.width, plan.height);
    updateVideoProgress(index + 1, plan.frameCount, startTime);
  }, function () {
    const file = videoState.file;
    copyVideoSound(plan, function (audio) {
      if (videoState.file !== file || videoState.task === null) {
        return; // 使用者已經換了檔案，或按了取消
      }
      videoState.copiedAudio = audio;
      videoState.compressed = mp4Write({
        width: plan.width, height: plan.height, fps: plan.fps,
        sps: encoder.sps, pps: encoder.pps, frames: frames, audio: audio
      });
      const seconds = (performance.now() - startTime) / 1000;
      setVideoBusy(false);
      showCompressedVideo(plan);
      showVideoNumbers(plan, encoder.stats, distortionSummary(counter), seconds);
    });
  }, function (message) {
    setVideoBusy(false);
    showStatus("video-status", message, "error");
  });
}

/* 取出和畫面同一段時間的聲音。不能複製時得到 null，影片仍然會完成。 */
function copyVideoSound(plan, onDone) {
  if (videoState.audio.state !== "copy") {
    onDone(null);
    return;
  }
  audioCutSegment(videoState.file, videoState.audio.track, plan.startTime, plan.frameCount / plan.fps,
    onDone, function () {
      onDone(null);
    });
}

/* 壓縮中：顯示進度與取消按鈕，並鎖住設定。 */
function setVideoBusy(isBusy) {
  if (!isBusy) {
    videoState.task = null;
  }
  setVisible("video-start", !isBusy);
  setVisible("video-cancel", isBusy);
  setVisible("video-progress-row", isBusy);
  byId("video-settings").disabled = isBusy;
}

/* 取消進行中的壓縮。 */
function cancelVideoCompression() {
  if (videoState.task !== null) {
    videoState.task.isCancelled = true;
    setVideoBusy(false);
    showStatus("video-status", "已取消壓縮。", "info");
  }
}

/* 更新進度條與剩餘時間。 */
function updateVideoProgress(done, total, startTime) {
  byId("video-progress").max = total;
  byId("video-progress").value = done;
  let text = "第 " + done + " / " + total + " 幀";
  if (done >= 5) {
    const elapsed = (performance.now() - startTime) / 1000;
    text += "，約剩 " + Math.ceil((elapsed / done) * (total - done)) + " 秒";
  }
  setText("video-progress-text", text);
}
