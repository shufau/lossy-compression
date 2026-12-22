/*
 * samples.js：產生範例照片與範例影片，手邊沒有檔案時也能試用
 */

/* ---------- 照片與影片共用的風景 ---------- */

/* 固定的假亂數（0 到 1），同樣的 seed 每次都得到同樣的值，草才不會閃動。 */
function sampleRandom(seed) {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return value - Math.floor(value);
}

/* 畫一張風景。shift 會讓景物左右移動，影片用它做出鏡頭平移。 */
function drawSampleScene(context, width, height, shift) {
  const sky = context.createLinearGradient(0, 0, 0, height * 0.7);
  sky.addColorStop(0, "#d9783f");
  sky.addColorStop(1, "#ffe6b8");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#fff3c4";
  context.beginPath();
  context.arc(width * 0.72, height * 0.3, height * 0.09, 0, Math.PI * 2);
  context.fill();

  const layers = [["#c9a78c", 0.52, 0.1, 0.3], ["#8c7464", 0.62, 0.08, 0.6], ["#4b433e", 0.74, 0.05, 1]];
  for (let i = 0; i < layers.length; i += 1) {
    const layer = layers[i];
    context.fillStyle = layer[0];
    context.beginPath();
    context.moveTo(0, height);
    for (let x = 0; x <= width; x += 2) {
      const at = (x + shift * layer[3]) / width;
      const ridge = Math.sin(at * 7 + i * 2) + 0.45 * Math.sin(at * 19 + i) + 0.12 * Math.sin(at * 67);
      context.lineTo(x, height * (layer[1] - layer[2] * ridge));
    }
    context.lineTo(width, height);
    context.fill();
  }

  // 前景的草地，細節多，最容易看出壓縮失真
  const fieldWidth = width * 1.6;
  for (let i = 0; i < 2600; i += 1) {
    const depth = i / 2600; // 由遠到近
    const x = sampleRandom(i) * fieldWidth - shift;
    const y = height * (0.84 + depth * 0.2);
    const bend = (sampleRandom(i + 5000) - 0.5) * height * 0.05;
    const hue = 80 + Math.floor(sampleRandom(i + 9000) * 50);
    const light = 16 + Math.floor(sampleRandom(i + 13000) * 30);
    context.strokeStyle = "hsl(" + hue + ", 45%, " + light + "%)";
    context.lineWidth = height / 420;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + bend, y - height * (0.03 + depth * 0.05));
    context.stroke();
  }
}

/* ---------- 範例照片 ---------- */

/* 完成後呼叫 onReady(file)。 */
function createSamplePhoto(onReady) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 800;
  const context = canvas.getContext("2d");
  drawSampleScene(context, 1200, 800, 0);
  canvas.toBlob(function (blob) {
    onReady(new File([blob], "範例照片.png", { type: "image/png" }));
  }, "image/png");
}

/* ---------- 範例影片 ---------- */

/* 用自己寫的 H.264 編碼器，以高品質產生一段 3 秒的影片。 */
function createSampleVideo(onProgress, onReady) {
  const width = 640;
  const height = 360;
  const fps = 24;
  const frameCount = 72;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const encoder = h264CreateEncoder({ width: width, height: height, fps: fps, qp: 14 });
  const frames = [];

  function next() {
    const index = frames.length;
    if (index === frameCount) {
      createSampleAudio(frameCount / fps, function (audio) {
        const bytes = mp4Write({
          width: width, height: height, fps: fps,
          sps: encoder.sps, pps: encoder.pps, frames: frames, audio: audio
        });
        onReady(new File([bytes], "範例影片.mp4", { type: "video/mp4" }));
      });
      return;
    }
    drawSampleScene(context, width, height, index * 2);
    drawSampleBall(context, height, index);
    const pixels = context.getImageData(0, 0, width, height);
    const result = h264EncodeFrame(encoder, pixels.data);
    frames.push({ nal: result.nal, isKeyFrame: result.isKeyFrame });
    onProgress(frames.length / frameCount);
    setTimeout(next, 0);
  }
  next();
}

/* 畫出彈跳的球，index 是第幾幀。 */
function drawSampleBall(context, height, index) {
  const radius = height * 0.075;
  const x = 60 + index * 7;
  const y = height * 0.8 - Math.abs(Math.sin(index / 9)) * height * 0.45;
  context.fillStyle = "#f04a24";
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
  context.strokeStyle = "#ffffff";
  context.lineWidth = 4;
  context.beginPath();
  context.arc(x, y, radius * 0.55, index / 6, index / 6 + 2.4);
  context.stroke();
}

/* ---------- 範例影片的配樂 ---------- */

/*
 * 範例影片的配樂：一小段旋律，球每次落地時有「咚」一聲，方便檢查聲音有沒有對準畫面。
 * 聲音用瀏覽器內建的 AudioEncoder 壓縮成 Opus；瀏覽器沒有這個功能時就沒有配樂。
 * 完成後呼叫 onReady(audio)，格式見 audio-copy.js。
 */
function createSampleAudio(seconds, onReady) {
  if (typeof AudioEncoder === "undefined") {
    onReady(null);
    return;
  }
  const rate = 48000;
  const wave = drawSampleWave(seconds, rate);
  const audio = { entry: null, timeScale: rate, packets: [], durations: [], skip: 0, delay: 0, byteCount: 0 };
  let isDone = false;
  function finish(result) {
    if (!isDone) {
      isDone = true;
      onReady(result);
    }
  }
  function fail() {
    finish(null);
  }

  try {
    const encoder = new AudioEncoder({
      output: function (chunk, details) {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        if (audio.entry === null) {
          const head = new Uint8Array(details.decoderConfig.description);
          audio.entry = audioBuildEntry("Opus", 1, rate, audioBuildOpusConfig(head));
          audio.skip = head[10] + head[11] * 256; // 編碼器開頭多出來的部分，播放時跳過
        }
        audio.packets.push(bytes);
        audio.durations.push(960); // 每包 0.02 秒
        audio.byteCount += bytes.length;
      },
      error: fail
    });
    encoder.configure({ codec: "opus", sampleRate: rate, numberOfChannels: 1, bitrate: 64000 });
    const data = new AudioData({
      format: "f32", sampleRate: rate, numberOfFrames: wave.length, numberOfChannels: 1, timestamp: 0, data: wave
    });
    encoder.encode(data);
    data.close();
    encoder.flush().then(function () {
      encoder.close();
      if (audio.entry === null) {
        fail();
        return;
      }
      finish(audio);
    }, fail);
  } catch (error) {
    fail();
  }
}

/* 直接用正弦波算出每個時間點的聲音。 */
function drawSampleWave(seconds, rate) {
  const wave = new Float32Array(Math.round(seconds * rate));
  const melody = [261.6, 329.6, 392, 523.3, 440, 392, 329.6, 293.7]; // Do Mi Sol Do La Sol Mi Re
  const noteLength = 0.375;
  const landing = Math.PI * 9 / 24; // 球每隔幾秒落地一次，見 drawSampleBall
  for (let i = 0; i < wave.length; i += 1) {
    const time = i / rate;
    const note = Math.floor(time / noteLength);
    const noteTime = time - note * noteLength;
    const tone = Math.sin(2 * Math.PI * melody[note % melody.length] * time);
    wave[i] = 0.16 * tone * Math.min(1, noteTime * 100) * Math.exp(-noteTime * 6);

    const bounceTime = time % landing;
    if (time >= landing) {
      wave[i] += 0.5 * Math.sin(2 * Math.PI * 110 * bounceTime) * Math.exp(-bounceTime * 22);
    }
  }
  return wave;
}
