/*
 * video-results.js：顯示影片的壓縮結果：數值方塊、對比區、四個步驟的統計
 */

/* 填入 8 個數值方塊與四個步驟的統計。 */
function showVideoNumbers(plan, stats, distortion, seconds) {
  const fileSize = videoState.compressed.length;
  const mbCount = stats.intraCount + stats.interCount + stats.skipCount;

  showSoundReminder();
  showCompressionNumbers("video", originalSizeOfSegment(plan), fileSize, soundSuffix());
  setText("video-distortion", formatPercent(distortion.distortionPercent));
  setText("video-psnr", formatDecibel(distortion.psnr));
  setText("video-mse", distortion.mse.toFixed(2));
  setText("video-snr", formatDecibel(distortion.snr));
  setText("video-types", stats.keyFrameCount + " / " + (stats.frameCount - stats.keyFrameCount));
  setText("video-time", seconds.toFixed(1) + " 秒");
  showVideoComparison({ size: fileSize, plan: plan });

  setText("video-step-1", "照抄 " + percentOf(stats.skipCount, mbCount) + "、動態補償 " +
    percentOf(stats.interCount, mbCount) + "、幀內 " + percentOf(stats.intraCount, mbCount));
  setText("video-step-2", mbCount.toLocaleString() + " 個 16x16 區塊");
  setText("video-step-3", percentOf(stats.coefficientCount - stats.nonZeroCount, stats.coefficientCount) +
    " 的係數變成 0");
  let soundSize = 0;
  if (videoState.copiedAudio !== null) {
    soundSize = videoState.copiedAudio.byteCount;
  }
  setText("video-step-4", "畫面共 " + formatBytes(fileSize - soundSize));
}

/* 說明哪些數值把聲音算進去了。 */
function showSoundReminder() {
  let text = "這支影片沒有聲音，所有數值都只計算畫面。";
  if (videoState.copiedAudio !== null) {
    text = "檔案大小、壓縮比、壓縮率與平均位元率都是用「含聲音」的檔案計算，其中聲音占 " +
      formatBytes(videoState.copiedAudio.byteCount) + "，直接複製、沒有再壓縮。失真率、PSNR、MSE、SNR 只計算畫面。";
  } else if (videoState.audio.state !== "none") {
    text = "原始檔案含聲音，但壓縮後沒有聲音，所以壓縮比與壓縮率會比實際高一點。失真率、PSNR、MSE、SNR 只計算畫面。";
  }
  setText("video-size-note", text);
}

/* 接在數值後面的短提示。 */
function soundSuffix() {
  if (videoState.copiedAudio !== null) {
    return "，含聲音";
  }
  return "";
}

/* 對比區。output 是 null 代表還沒壓縮，先只顯示原始檔案的資訊。 */
function showVideoComparison(output) {
  const file = videoState.file;
  const video = videoState.video;
  const info = videoState.info; // 不是 MP4 時是 null，查不到編碼與幀率
  let format = formatFileType(file);
  let fpsText = "無法得知";
  let frameText = "無法得知";
  let audioText = "無法得知";
  if (info !== null) {
    format += "，" + info.codec;
    if (info.fps > 0) {
      fpsText = formatFps(info.fps);
      frameText = info.frameCount.toLocaleString();
    }
  }
  if (videoState.audio !== null) {
    audioText = videoState.audio.codec;
    if (videoState.audio.state === "none") {
      audioText = "沒有";
    }
  }
  const bitrate = file.size * 8 / 1000 / video.duration;
  const before = {
    name: file.name,
    size: file.size,
    sizeLabel: "原始檔案",
    items: [
      ["檔案大小", formatBytes(file.size)],
      ["尺寸", video.videoWidth + " x " + video.videoHeight],
      ["長度", video.duration.toFixed(1) + " 秒"],
      ["格式", format],
      ["每秒幀數", fpsText],
      ["總幀數", frameText],
      ["平均位元率", bitrate.toFixed(0) + " kbps"],
      ["聲音", audioText]
    ]
  };
  if (output === null) {
    showFileCompare("video", before, null);
    return;
  }

  const plan = output.plan;
  const duration = plan.frameCount / plan.fps;
  const outputBitrate = output.size * 8 / 1000 / duration;
  let lengthNote = "長度不變";
  let sizeNote = formatChange(file.size, output.size);
  if (isPartOfVideo(plan)) {
    before.size = originalSizeOfSegment(plan);
    before.sizeLabel = "原始檔案（其中 " + duration.toFixed(1) + " 秒，依時間比例換算）";
    lengthNote = "只壓縮其中一段";
    sizeNote = "以同樣長度計算，" + formatChange(before.size, output.size);
  }
  let dimensionNote = "尺寸不變";
  if (plan.width !== video.videoWidth || plan.height !== video.videoHeight) {
    dimensionNote = "像素" + formatChange(video.videoWidth * video.videoHeight, plan.width * plan.height);
  }
  let outputAudioText = "沒有";
  let audioNote = "";
  if (videoState.copiedAudio !== null) {
    outputAudioText = videoState.audio.codec;
    audioNote = "直接複製，" + formatBytes(videoState.copiedAudio.byteCount);
  }
  showFileCompare("video", before, {
    name: baseName(file.name) + "_壓縮.mp4",
    size: output.size,
    items: [
      ["檔案大小", formatBytes(output.size), sizeNote + soundSuffix()],
      ["尺寸", plan.width + " x " + plan.height, dimensionNote],
      ["長度", duration.toFixed(1) + " 秒", lengthNote],
      ["格式", "MP4，H.264", "QP " + byId("video-qp").value],
      ["每秒幀數", formatFps(plan.fps)],
      ["總幀數", plan.frameCount.toLocaleString(), "I 幀與 P 幀合計"],
      ["平均位元率", outputBitrate.toFixed(0) + " kbps", formatChange(bitrate, outputBitrate) + soundSuffix()],
      ["聲音", outputAudioText, audioNote]
    ]
  });
}

/* 清空四個步驟的統計。 */
function resetVideoSteps() {
  for (let i = 1; i <= 4; i += 1) {
    setText("video-step-" + i, "");
  }
}
