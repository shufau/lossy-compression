/*
 * h264-intra4.js：H.264 第 1 步之二，幀內預測：4x4 亮度，9 種模式
 *
 * 對照教材 zip-video.pdf 第 29 到 31 頁。
 * 細節多的地方，整塊一起猜會不準，所以切成 16 個 4x4 小塊分別猜，
 * 而且多了幾種斜的方向。
 */

/* ---------- 鄰居像素 ---------- */

/*
 * 收集一個 4x4 小塊的鄰居。回傳物件重複使用，不要保留它。
 * edge 是把鄰居排成一條線，從左下角繞到右上角，斜向預測就能用同一條公式：
 *   index:  0  1  2  3 | 4 | 5  6  7  8 | 9 10 11 12
 *          左下 ... 左上 |角落|   上面     |   右上
 */
const h264Neighbors = {
  edge: new Int32Array(13),
  hasLeft: false,
  hasTop: false,
  hasCorner: false
};

/* 把第 block 個小塊周圍的像素收集到 h264Neighbors。 */
function h264LoadNeighbors(picture, mbX, mbY, block) {
  const plane = picture.y;
  const stride = picture.width;
  const blockX = H264_BLOCK_X[block];
  const blockY = H264_BLOCK_Y[block];
  const left = mbX * 16 + blockX * 4;
  const top = mbY * 16 + blockY * 4;
  const edge = h264Neighbors.edge;

  h264Neighbors.hasLeft = left > 0;
  h264Neighbors.hasTop = top > 0;
  h264Neighbors.hasCorner = left > 0 && top > 0;

  if (h264Neighbors.hasLeft) {
    for (let i = 0; i < 4; i += 1) {
      edge[3 - i] = plane[(top + i) * stride + left - 1];
    }
  }
  if (h264Neighbors.hasCorner) {
    edge[4] = plane[(top - 1) * stride + left - 1];
  }
  if (h264Neighbors.hasTop) {
    const above = (top - 1) * stride + left;
    const hasTopRight = h264HasTopRight(picture, mbX, mbY, block);
    for (let i = 0; i < 4; i += 1) {
      edge[5 + i] = plane[above + i];
    }
    for (let i = 4; i < 8; i += 1) {
      if (hasTopRight) {
        edge[5 + i] = plane[above + i];
      } else {
        edge[5 + i] = plane[above + 3]; // 右上還沒解碼，重複最後一個像素
      }
    }
  }
  return h264Neighbors;
}

/* 右上方的小塊是否已經解碼。由 4x4 小塊的編碼順序決定。 */
function h264HasTopRight(picture, mbX, mbY, block) {
  if (block === 3 || block === 7 || block === 11 || block === 13 || block === 15) {
    return false;
  }
  if (block === 5) {
    return mbY > 0 && mbX < picture.mbColumns - 1; // 要看右上的巨集區塊
  }
  return true;
}

/* ---------- 9 種預測模式 ---------- */

/* 需要的鄰居都存在，這種模式才能使用。 */
function h264CanUseIntra4Mode(mode, neighbors) {
  if (mode === 0 || mode === 3 || mode === 7) {
    return neighbors.hasTop;
  }
  if (mode === 1 || mode === 8) {
    return neighbors.hasLeft;
  }
  if (mode === 2) {
    return true;
  }
  return neighbors.hasCorner; // 4、5、6 需要左邊、上面與角落
}

/* 算出 4x4 預測，寫進 output 的 16 個值。 */
function h264PredictIntra4(neighbors, mode, output) {
  const edge = neighbors.edge;
  if (mode === 2) {
    output.fill(h264Intra4Average(neighbors), 0, 16);
    return;
  }
  for (let y = 0; y < 4; y += 1) {
    for (let x = 0; x < 4; x += 1) {
      let value = 0;
      if (mode === 0) {
        value = edge[5 + x];                       // 垂直
      } else if (mode === 1) {
        value = edge[3 - y];                       // 水平
      } else if (mode === 3) {
        value = h264DiagonalDownLeft(edge, x, y);  // 往左下 45 度
      } else if (mode === 4) {
        value = h264Average3(edge, 4 + x - y);     // 往右下 45 度
      } else if (mode === 5) {
        value = h264VerticalRight(edge, x, y);     // 垂直偏右
      } else if (mode === 6) {
        value = h264HorizontalDown(edge, x, y);    // 水平偏下
      } else if (mode === 7) {
        value = h264VerticalLeft(edge, x, y);      // 垂直偏左
      } else {
        value = h264HorizontalUp(edge, x, y);      // 水平偏上
      }
      output[y * 4 + x] = value;
    }
  }
}

/* 兩點平均與三點加權平均，都是四捨五入的整數計算。 */
function h264Average2(edge, i) {
  return (edge[i] + edge[i + 1] + 1) >> 1;
}

/* 三點加權平均，中間的權重是 2。 */
function h264Average3(edge, center) {
  return (edge[center - 1] + 2 * edge[center] + edge[center + 1] + 2) >> 2;
}

/* 模式 2（DC）：鄰居的平均。 */
function h264Intra4Average(neighbors) {
  const edge = neighbors.edge;
  let sum = 0;
  let count = 0;
  for (let i = 0; i < 4; i += 1) {
    if (neighbors.hasTop) {
      sum += edge[5 + i];
      count += 1;
    }
    if (neighbors.hasLeft) {
      sum += edge[i];
      count += 1;
    }
  }
  if (count === 0) {
    return 128;
  }
  return Math.floor((sum + count / 2) / count);
}

/* 模式 3：沿著左下方向 45 度。 */
function h264DiagonalDownLeft(edge, x, y) {
  if (x === 3 && y === 3) {
    return (edge[11] + 3 * edge[12] + 2) >> 2;
  }
  return h264Average3(edge, 6 + x + y);
}

/* 模式 5：接近垂直，稍微偏右。 */
function h264VerticalRight(edge, x, y) {
  const slope = 2 * x - y;
  if (slope < -1) {
    return h264Average3(edge, 5 - y);
  }
  if (slope === -1) {
    return h264Average3(edge, 4);
  }
  const i = 4 + x - (y >> 1);
  if (slope % 2 === 0) {
    return h264Average2(edge, i);
  }
  return h264Average3(edge, i);
}

/* 模式 6：接近水平，稍微偏下。 */
function h264HorizontalDown(edge, x, y) {
  const slope = 2 * y - x;
  if (slope < -1) {
    return h264Average3(edge, 3 + x);
  }
  if (slope === -1) {
    return h264Average3(edge, 4);
  }
  const i = 3 - (y - (x >> 1));
  if (slope % 2 === 0) {
    return h264Average2(edge, i);
  }
  return h264Average3(edge, i + 1);
}

/* 模式 7：接近垂直，稍微偏左。 */
function h264VerticalLeft(edge, x, y) {
  const i = 5 + x + (y >> 1);
  if (y % 2 === 0) {
    return h264Average2(edge, i);
  }
  return h264Average3(edge, i + 1);
}

/* 模式 8：接近水平，稍微偏上。 */
function h264HorizontalUp(edge, x, y) {
  // 這個模式只看左邊，edge[3] 是最上面、edge[0] 是最下面
  const slope = x + 2 * y;
  const i = y + (x >> 1);
  if (slope > 5) {
    return edge[0];
  }
  if (slope === 5) {
    return (edge[1] + 3 * edge[0] + 2) >> 2;
  }
  if (slope % 2 === 0) {
    return (edge[3 - i] + edge[2 - i] + 1) >> 1;
  }
  return h264Average3(edge, 2 - i);
}

/* ---------- 猜測會用哪一種模式 ---------- */

/*
 * 猜測這個 4x4 小塊會用哪種模式：取左邊與上面鄰居模式中較小的那個。
 * 猜中時只需要 1 個位元。
 */
function h264GuessIntra4Mode(picture, mbX, mbY, block) {
  const stride = picture.mbColumns * 4;
  const x = mbX * 4 + H264_BLOCK_X[block];
  const y = mbY * 4 + H264_BLOCK_Y[block];
  if (x === 0 || y === 0) {
    return 2;
  }
  const leftMode = picture.intra4Modes[y * stride + x - 1];
  const topMode = picture.intra4Modes[(y - 1) * stride + x];
  return Math.min(leftMode, topMode);
}
