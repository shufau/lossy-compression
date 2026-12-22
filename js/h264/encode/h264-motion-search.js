/*
 * h264-motion-search.js：在前一幀尋找最像的位置，得到移動向量
 *
 * 對照教材 zip-video.pdf 第 9、12 到 14、42 頁。
 * 使用教材的 2D 對數搜尋，最後再用 1/2、1/4 像素微調。
 */

/* ---------- 搜尋 ---------- */

/*
 * 找出最好的移動向量，回傳 { x, y, cost }。
 * 使用教材的 2D 對數搜尋（zip-video.pdf 第 12 到 14 頁）：
 *   以目前最好的位置為中心，檢查周圍 8 個點，
 *   間隔從 16 開始，每輪減半，直到 1 個像素。
 * 最後再用 1/2、1/4 像素微調。
 */
function h264SearchMotion(source, reference, mbX, mbY, guess, lambda) {
  const search = {
    source: source,
    reference: reference,
    left: mbX * 16,
    top: mbY * 16,
    guess: guess,
    lambda: lambda,
    bestX: 0,      // 整數像素單位
    bestY: 0,
    bestCost: Infinity
  };
  // 兩個起點：不動，以及鄰居的移動方向
  h264TryWhole(search, 0, 0);
  h264TryWhole(search, Math.round(guess.x / 4), Math.round(guess.y / 4));

  let offset = 16;
  while (offset >= 1) {
    const centerX = search.bestX;
    const centerY = search.bestY;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx !== 0 || dy !== 0) {
          h264TryWhole(search, centerX + dx * offset, centerY + dy * offset);
        }
      }
    }
    offset = offset / 2;
  }
  return h264RefineMotion(search);
}

/* 試一個整數像素的位置，比目前最好的還好就記下來。 */
function h264TryWhole(search, moveX, moveY) {
  const width = search.reference.width;
  const x = search.left + moveX;
  const y = search.top + moveY;
  if (x < 0 || y < 0 || x + 16 > width || y + 16 > search.reference.height) {
    return; // 搜尋時不超出畫面
  }
  const vectorCost = h264VectorCost(search, moveX * 4, moveY * 4);
  const sad = h264SadWhole(search.source.y, search.reference.y, width,
    search.top * width + search.left, y * width + x, search.bestCost - vectorCost);
  if (sad + vectorCost < search.bestCost) {
    search.bestCost = sad + vectorCost;
    search.bestX = moveX;
    search.bestY = moveY;
  }
}

/* 向量離猜測越遠，存它要越多位元，所以加上一點代價。 */
function h264VectorCost(search, vectorX, vectorY) {
  const bits = h264SignedBits(vectorX - search.guess.x) +
               h264SignedBits(vectorY - search.guess.y);
  return search.lambda * bits;
}

const h264SearchBlock = new Int32Array(256);

/* 在最好的整數位置周圍，再找 1/2 與 1/4 像素的位置。 */
function h264RefineMotion(search) {
  let best = { x: search.bestX * 4, y: search.bestY * 4, cost: search.bestCost };
  // step 2 是半像素，step 1 是 1/4 像素
  for (let step = 2; step >= 1; step -= 1) {
    const centerX = best.x;
    const centerY = best.y;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx !== 0 || dy !== 0) {
          const x = centerX + dx * step;
          const y = centerY + dy * step;
          const cost = h264FractionCost(search, x, y);
          if (cost < best.cost) {
            best = { x: x, y: y, cost: cost };
          }
        }
      }
    }
  }
  return best;
}

/* 某個小數位置的代價：不像的程度，加上存這個向量要花的位元。 */
function h264FractionCost(search, vectorX, vectorY) {
  h264PredictLuma(search.reference, search.left * 4 + vectorX,
    search.top * 4 + vectorY, h264SearchBlock);
  const sad = h264SadBlock(search.source.y, search.source.width,
    search.left, search.top, 16, h264SearchBlock);
  return sad + h264VectorCost(search, vectorX, vectorY);
}

/* ---------- 比較兩個區塊有多像（SAD） ---------- */

/*
 * SAD：兩個 16x16 區塊逐點相減、取絕對值再加總，越小代表越像。
 * 教材的 MAD 就是 SAD 除以 256。超過 limit 就提早放棄，節省時間。
 */
function h264SadWhole(source, reference, stride, sourceAt, referenceAt, limit) {
  let sum = 0;
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < 16; x += 1) {
      const difference = source[sourceAt + x] - reference[referenceAt + x];
      if (difference < 0) {
        sum -= difference;
      } else {
        sum += difference;
      }
    }
    if (sum >= limit) {
      return sum;
    }
    sourceAt += stride;
    referenceAt += stride;
  }
  return sum;
}

/* 原始畫面與一個預測區塊的 SAD。size 是區塊邊長。 */
function h264SadBlock(plane, stride, left, top, size, prediction) {
  let sum = 0;
  for (let y = 0; y < size; y += 1) {
    const row = (top + y) * stride + left;
    for (let x = 0; x < size; x += 1) {
      const difference = plane[row + x] - prediction[y * size + x];
      if (difference < 0) {
        sum -= difference;
      } else {
        sum += difference;
      }
    }
  }
  return sum;
}
