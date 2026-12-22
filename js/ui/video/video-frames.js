/*
 * video-frames.js：從使用者的影片一幀一幀取出像素
 *
 * 影片原本可能是 MP4、WebM 等各種格式，這裡讓瀏覽器負責播放，
 * 把時間移到想要的位置，再把當下畫面畫到 canvas 上讀出 RGBA。
 */

/* 載入影片。成功時呼叫 onReady(video)，失敗時呼叫 onError(訊息)。 */
function openVideoFile(url, onReady, onError) {
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  let isDone = false;

  function finish() {
    if (isDone) {
      return;
    }
    if (video.videoWidth === 0) {
      isDone = true;
      onError("這個檔案沒有影像畫面。");
      return;
    }
    if (video.duration === Infinity) {
      video.currentTime = 1e7; // 有些錄影檔沒寫長度，跳到最後面瀏覽器就會算出來
      return;
    }
    isDone = true;
    onReady(video);
  }

  video.addEventListener("loadeddata", finish);
  video.addEventListener("seeked", function () {
    if (video.duration !== Infinity) {
      finish(); // 跳到最後面之後，長度就算出來了
    }
  });
  video.addEventListener("error", function () {
    if (!isDone) {
      isDone = true;
      onError("瀏覽器無法播放這支影片。請使用編碼為 H.264、VP8、VP9 或 AV1 的 MP4、MOV、WebM、MKV。iPhone 的 HEVC 影片請先轉成 H.264。");
    }
  });
  video.src = url;
}

/*
 * 依設定取出每一幀。
 *   plan：{ width, height, fps, startTime, frameCount }
 *   onFrame(rgba, index)  每取得一幀就呼叫
 *   onDone()              全部完成
 *   onError(訊息)
 * 回傳一個物件，把 isCancelled 設成 true 就會停止。
 */
function readVideoFrames(video, plan, onFrame, onDone, onError) {
  const task = { isCancelled: false };
  const canvas = document.createElement("canvas");
  canvas.width = plan.width;
  canvas.height = plan.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  let index = 0;
  let timeoutId = 0;

  function requestFrame() {
    if (task.isCancelled) {
      cleanUp();
      return;
    }
    if (index >= plan.frameCount) {
      cleanUp();
      onDone();
      return;
    }
    // 取每一格時間的正中間，避免剛好落在兩幀交界
    const time = plan.startTime + (index + 0.5) / plan.fps;
    const target = Math.min(time, video.duration - 0.001);
    timeoutId = setTimeout(function () {
      cleanUp();
      onError("讀取影片畫面逾時，請換一支影片或縮短長度。");
    }, 10000);
    if (Math.abs(video.currentTime - target) < 0.00001) {
      handleSeeked(); // 時間沒有改變時不會有 seeked 事件
    } else {
      video.currentTime = target;
    }
  }

  function handleSeeked() {
    clearTimeout(timeoutId);
    if (task.isCancelled) {
      cleanUp();
      return;
    }
    context.drawImage(video, 0, 0, plan.width, plan.height);
    const pixels = context.getImageData(0, 0, plan.width, plan.height);
    onFrame(pixels.data, index);
    index += 1;
    setTimeout(requestFrame, 0); // 讓瀏覽器有空更新進度條
  }

  function cleanUp() {
    clearTimeout(timeoutId);
    video.removeEventListener("seeked", handleSeeked);
  }

  video.addEventListener("seeked", handleSeeked);
  requestFrame();
  return task;
}
