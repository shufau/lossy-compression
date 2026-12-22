/*
 * video-unpack.js：「影片」裡「解壓縮」的起點：打開 .mp4 並還原每一幀
 *
 * 畫面使用自己寫的 h264DecodeFrame 還原，不使用瀏覽器內建的影片解碼。
 * 聲音是從原檔複製來的，由 audio-decode.js 解開。
 */

const videoUnpackState = {
  file: null,
  clip: null,       // 解開的畫面 { width, height, fps, frames }
  sound: null,      // 解開的聲音，見 audio-decode.js
  runId: 0,         // 每次開新檔案就加 1，讓舊的工作知道自己該停
  frameIndex: 0,
  timer: 0          // 播放用的計時器，0 代表沒有在播放
};

/* 網站啟動時執行一次，設定每個按鈕要做的事。 */
function setupVideoUnpack() {
  setupFileDrop("video-unpack-stage", "video-unpack-input", unpackVideoFile);
  byId("video-unpack-replace").addEventListener("click", function () {
    byId("video-unpack-input").click();
  });
  byId("video-unpack-play").addEventListener("click", toggleUnpackPlayback);
  setupUnpackSound();
  byId("video-unpack-seek").addEventListener("input", function () {
    stopUnpackPlayback();
    showUnpackFrame(Number(byId("video-unpack-seek").value));
  });
  byId("video-unpack-download").addEventListener("click", function () {
    const clip = videoUnpackState.clip;
    let pcm = null;
    if (videoUnpackState.sound.state === "ready") {
      pcm = audioToPcm(videoUnpackState.sound, clip.frames.length / clip.fps);
    }
    const parts = aviWrite(clip, pcm);
    saveFile(new Blob(parts, { type: "video/x-msvideo" }),
      baseName(videoUnpackState.file.name) + "_還原.avi", "video-unpack-status");
  });
}

/* 檢查檔案種類，正確才解壓縮。 */
function unpackVideoFile(file) {
  stopUnpackPlayback();
  videoUnpackState.runId += 1;
  const runId = videoUnpackState.runId;
  setVisible("video-unpack-progress-row", false);
  showStatus("video-unpack-status", "解壓縮中。", "info");
  file.arrayBuffer().then(function (buffer) {
    if (runId !== videoUnpackState.runId) {
      return;
    }
    const bytes = new Uint8Array(buffer);
    const kind = detectCompressedKind(bytes);
    if (kind === "jpeg") {
      showStatus("video-unpack-status", "這是照片，請到「照片」的「解壓縮」打開。", "error");
      return;
    }
    if (kind !== "mp4") {
      showStatus("video-unpack-status", "這裡只能解開 H.264（.mp4）檔案。", "error");
      return;
    }
    try {
      decodeVideo(file, bytes, runId);
    } catch (error) {
      showVideoUnpackError(error);
    }
  });
}

/* 顯示無法解壓縮的原因。 */
function showVideoUnpackError(error) {
  setVisible("video-unpack-progress-row", false);
  showStatus("video-unpack-status", "無法解壓縮：" + error.message, "error");
}

/* 逐幀解開畫面，最後再解開聲音。runId 用來判斷使用者是不是已經換了檔案。 */
function decodeVideo(file, bytes, runId) {
  const container = mp4Read(bytes);
  const decoder = h264CreateDecoder(container.sps, container.pps);
  const width = decoder.sps.width;
  const height = decoder.sps.height;
  const total = container.nals.length;
  const restoredSize = width * height * 1.5 * total; // YUV 4:2:0，每個像素 1.5 bytes
  if (restoredSize > 1200 * 1024 * 1024) {
    throw new Error("還原後會超過 1.2 GB，請用較短或較小的影片。");
  }

  const frames = [];
  const startTime = performance.now();
  setVisible("video-unpack-progress-row", true);
  byId("video-unpack-progress").max = total;

  function decodeSome() {
    if (runId !== videoUnpackState.runId) {
      return; // 使用者已經換了檔案
    }
    try {
      // 每輪最多算 40 毫秒，讓畫面保持反應
      const deadline = performance.now() + 40;
      while (frames.length < total && performance.now() < deadline) {
        const picture = h264DecodeFrame(decoder, container.nals[frames.length]);
        frames.push(h264CropPicture(picture, width, height));
      }
    } catch (error) {
      showVideoUnpackError(error);
      return;
    }
    byId("video-unpack-progress").value = frames.length;
    if (frames.length < total) {
      setTimeout(decodeSome, 0);
      return;
    }

    const seconds = (performance.now() - startTime) / 1000;
    const clip = { width: width, height: height, fps: container.fps, frames: frames };
    audioDecodeFile(file, function (sound) {
      if (runId === videoUnpackState.runId) {
        setVisible("video-unpack-progress-row", false);
        videoUnpackState.file = file;
        videoUnpackState.clip = clip;
        videoUnpackState.sound = sound;
        showUnpackedVideo(bytes.length, restoredSize, seconds);
      }
    });
  }
  decodeSome();
}

/* 顯示結果。pictureSize 是所有畫面還原後的大小，再加上聲音就是全部。 */
function showUnpackedVideo(compressedSize, pictureSize, seconds) {
  const clip = videoUnpackState.clip;
  const sound = videoUnpackState.sound;
  const length = clip.frames.length / clip.fps;
  let detail = clip.width + " x " + clip.height + "，" + clip.frames.length + " 幀，每秒 " + formatFps(clip.fps) + " 幀";
  let restoredSize = pictureSize;
  let sizeNote = "未壓縮的畫面（YUV 4:2:0，每個像素 1.5 bytes）";
  if (sound.state === "ready") {
    const channels = Math.min(2, sound.buffer.numberOfChannels);
    restoredSize += Math.round(length * sound.buffer.sampleRate) * channels * 2; // 每個樣本 2 bytes
    detail += "，聲音 " + sound.codec;
    sizeNote = "未壓縮的畫面（YUV 4:2:0）與聲音（PCM）";
  }

  byId("video-unpack-canvas").width = clip.width;
  byId("video-unpack-canvas").height = clip.height;
  byId("video-unpack-seek").max = clip.frames.length - 1;
  setVisible("video-unpack-volume-row", sound.state === "ready");
  setText("video-unpack-after-note", sizeNote);
  showUnpackNumbers("video-unpack", {
    fileName: videoUnpackState.file.name,
    detail: detail,
    compressedSize: compressedSize,
    restoredSize: restoredSize,
    seconds: seconds
  });
  if (sound.state === "failed") {
    showStatus("video-unpack-status", "畫面已還原，但這個瀏覽器解不開檔案裡的聲音。", "info");
  }
  showUnpackFrame(0);
}
