/*
 * h264-deblock.js：去方塊濾波（Deblocking filter）
 *
 * 每塊分開量化，壓得兇時方塊邊界會出現一條條假的線（blocking artifacts）。
 * 整張畫面還原後，沿著每條 4x4 邊界檢查：
 *   兩側差距不大 -> 應該是壓縮造成的假邊界，把它抹平
 *   兩側差距很大 -> 可能是真的物體邊緣，保留不動
 *
 * 編碼器與解碼器都要做，因為濾波後的畫面會被下一幀拿來參考。
 */

/* 處理整張畫面。順序是標準規定的：每個巨集區塊先處理直的邊界，再處理橫的。 */
function h264DeblockPicture(picture) {
  for (let mbY = 0; mbY < picture.mbRows; mbY += 1) {
    for (let mbX = 0; mbX < picture.mbColumns; mbX += 1) {
      h264DeblockMacroblock(picture, mbX, mbY, true);  // 先處理直的邊界
      h264DeblockMacroblock(picture, mbX, mbY, false); // 再處理橫的邊界
    }
  }
}

/* 處理一個巨集區塊的 4 條直線或 4 條橫線。 */
function h264DeblockMacroblock(picture, mbX, mbY, isVerticalEdge) {
  const lumaStride = picture.width;
  const chromaStride = picture.width / 2;
  const lumaQp = picture.qp;
  const chromaQp = H264_CHROMA_QP[picture.qp];

  for (let edge = 0; edge < 4; edge += 1) {
    const isPictureBorder = edge === 0 &&
      ((isVerticalEdge && mbX === 0) || (!isVerticalEdge && mbY === 0));
    if (!isPictureBorder) {
      for (let part = 0; part < 4; part += 1) {
        const strength = h264EdgeStrength(picture, mbX, mbY, edge, part, isVerticalEdge);
        if (strength > 0) {
          // across：跨過邊界走一步；along：沿著邊界走一步
          let start;
          let across;
          let along;
          if (isVerticalEdge) {
            start = (mbY * 16 + part * 4) * lumaStride + mbX * 16 + edge * 4;
            across = 1;
            along = lumaStride;
          } else {
            start = (mbY * 16 + edge * 4) * lumaStride + mbX * 16 + part * 4;
            across = lumaStride;
            along = 1;
          }
          h264FilterEdge(picture.y, start, across, along, 4, strength, lumaQp, true);

          // 色度長寬只有一半，所以只有第 0、2 條邊界對得上
          if (edge % 2 === 0) {
            if (isVerticalEdge) {
              start = (mbY * 8 + part * 2) * chromaStride + mbX * 8 + edge * 2;
              along = chromaStride;
            } else {
              start = (mbY * 8 + edge * 2) * chromaStride + mbX * 8 + part * 2;
              across = chromaStride;
            }
            h264FilterEdge(picture.u, start, across, along, 2, strength, chromaQp, false);
            h264FilterEdge(picture.v, start, across, along, 2, strength, chromaQp, false);
          }
        }
      }
    }
  }
}

/*
 * 邊界強度 0 到 4，越大抹得越用力：
 *   4 幀內預測的巨集區塊邊界   3 幀內預測的內部邊界
 *   2 有殘差                   1 兩側移動方向不同      0 不處理
 */
function h264EdgeStrength(picture, mbX, mbY, edge, part, isVerticalEdge) {
  const mbIndex = mbY * picture.mbColumns + mbX;
  let otherIndex = mbIndex;
  let blockX = mbX * 4 + part;
  let blockY = mbY * 4 + part;
  let otherX;
  let otherY;
  if (isVerticalEdge) {
    blockX = mbX * 4 + edge;
    otherX = blockX - 1;
    otherY = blockY;
    if (edge === 0) {
      otherIndex = mbIndex - 1;
    }
  } else {
    blockY = mbY * 4 + edge;
    otherX = blockX;
    otherY = blockY - 1;
    if (edge === 0) {
      otherIndex = mbIndex - picture.mbColumns;
    }
  }

  if (h264IsIntra(picture.mbTypes[mbIndex]) || h264IsIntra(picture.mbTypes[otherIndex])) {
    if (edge === 0) {
      return 4;
    }
    return 3;
  }
  const stride = picture.mbColumns * 4;
  if (picture.lumaTotals[blockY * stride + blockX] > 0 ||
      picture.lumaTotals[otherY * stride + otherX] > 0) {
    return 2;
  }
  // 移動向量相差 4 以上，代表差了 1 個像素以上
  if (Math.abs(picture.motionX[mbIndex] - picture.motionX[otherIndex]) >= 4 ||
      Math.abs(picture.motionY[mbIndex] - picture.motionY[otherIndex]) >= 4) {
    return 1;
  }
  return 0;
}

/*
 * 處理一小段邊界。p0、p1、p2 是邊界一側由近到遠的像素，q0、q1、q2 是另一側。
 */
function h264FilterEdge(plane, start, across, along, length, strength, qp, isLuma) {
  const alpha = H264_DEBLOCK_ALPHA[qp];
  const beta = H264_DEBLOCK_BETA[qp];
  for (let i = 0; i < length; i += 1) {
    const at = start + i * along;
    const p0 = plane[at - across];
    const p1 = plane[at - 2 * across];
    const q0 = plane[at];
    const q1 = plane[at + across];

    const looksLikeArtifact = Math.abs(p0 - q0) < alpha &&
      Math.abs(p1 - p0) < beta && Math.abs(q1 - q0) < beta;
    if (looksLikeArtifact) {
      if (strength === 4) {
        h264FilterStrong(plane, at, across, alpha, beta, isLuma);
      } else {
        h264FilterNormal(plane, at, across, beta, H264_DEBLOCK_TC0[strength - 1][qp], isLuma);
      }
    }
  }
}

/* 一般濾波：兩側各往中間靠一點，移動量不超過 limit。 */
function h264FilterNormal(plane, at, across, beta, tc0, isLuma) {
  const p0 = plane[at - across];
  const p1 = plane[at - 2 * across];
  const q0 = plane[at];
  const q1 = plane[at + across];
  let limit = tc0;

  if (isLuma) {
    const p2 = plane[at - 3 * across];
    const q2 = plane[at + 2 * across];
    if (Math.abs(p2 - p0) < beta) {
      const change = (p2 + ((p0 + q0 + 1) >> 1) - 2 * p1) >> 1;
      plane[at - 2 * across] = p1 + h264Limit(change, tc0);
      limit += 1;
    }
    if (Math.abs(q2 - q0) < beta) {
      const change = (q2 + ((p0 + q0 + 1) >> 1) - 2 * q1) >> 1;
      plane[at + across] = q1 + h264Limit(change, tc0);
      limit += 1;
    }
  } else {
    limit += 1;
  }
  const delta = h264Limit((4 * (q0 - p0) + (p1 - q1) + 4) >> 3, limit);
  plane[at - across] = h264Clamp(p0 + delta);
  plane[at] = h264Clamp(q0 - delta);
}

/* 強濾波：用在幀內預測的巨集區塊邊界，一次最多改到兩側各 3 個像素。 */
function h264FilterStrong(plane, at, across, alpha, beta, isLuma) {
  const p0 = plane[at - across];
  const p1 = plane[at - 2 * across];
  const q0 = plane[at];
  const q1 = plane[at + across];
  if (!isLuma) {
    plane[at - across] = (2 * p1 + p0 + q1 + 2) >> 2;
    plane[at] = (2 * q1 + q0 + p1 + 2) >> 2;
    return;
  }

  const p2 = plane[at - 3 * across];
  const q2 = plane[at + 2 * across];
  const isSmooth = Math.abs(p0 - q0) < (alpha >> 2) + 2;
  if (isSmooth && Math.abs(p2 - p0) < beta) {
    const p3 = plane[at - 4 * across];
    plane[at - across] = (p2 + 2 * p1 + 2 * p0 + 2 * q0 + q1 + 4) >> 3;
    plane[at - 2 * across] = (p2 + p1 + p0 + q0 + 2) >> 2;
    plane[at - 3 * across] = (2 * p3 + 3 * p2 + p1 + p0 + q0 + 4) >> 3;
  } else {
    plane[at - across] = (2 * p1 + p0 + q1 + 2) >> 2;
  }
  if (isSmooth && Math.abs(q2 - q0) < beta) {
    const q3 = plane[at + 3 * across];
    plane[at] = (p1 + 2 * p0 + 2 * q0 + 2 * q1 + q2 + 4) >> 3;
    plane[at + across] = (p0 + q0 + q1 + q2 + 2) >> 2;
    plane[at + 2 * across] = (2 * q3 + 3 * q2 + q1 + q0 + p0 + 4) >> 3;
  } else {
    plane[at] = (2 * q1 + q0 + p1 + 2) >> 2;
  }
}

/* 把 value 限制在 -limit 到 limit 之間。 */
function h264Limit(value, limit) {
  if (value < -limit) {
    return -limit;
  }
  if (value > limit) {
    return limit;
  }
  return value;
}
