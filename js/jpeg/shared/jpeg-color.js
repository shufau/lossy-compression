/*
 * jpeg-color.js：JPEG 第 1 步，色彩轉換與色度縮減
 *
 * RGB 三個顏色彼此很像（亮的地方三個都大），直接壓很浪費。
 * 先換成：
 *   Y  亮度（黑白照片的樣子）
 *   Cb 偏藍的程度
 *   Cr 偏紅的程度
 * 人眼對亮度敏感、對顏色遲鈍，所以 Cb、Cr 可以縮小一半再存（4:2:0）。
 * 縮小顏色會丟掉一點資料，這是 JPEG 除了量化以外的另一個失真來源。
 */

/* 四捨五入，並限制在 0 到 255。 */
function clampToByte(value) {
  if (value < 0) {
    return 0;
  }
  if (value > 255) {
    return 255;
  }
  return Math.round(value);
}

/* ---------- 壓縮：RGB 換成 Y、Cb、Cr ---------- */

/*
 * 把 RGBA 影像拆成 Y、Cb、Cr 三個平面。
 * paddedWidth、paddedHeight 是補滿到方塊整數倍後的大小，
 * 超出影像的部分重複使用最邊緣的像素，避免產生假的邊界。
 */
function jpegRgbaToPlanes(rgba, width, height, paddedWidth, paddedHeight) {
  const size = paddedWidth * paddedHeight;
  const luma = new Uint8Array(size);
  const blue = new Uint8Array(size);
  const red = new Uint8Array(size);

  for (let y = 0; y < paddedHeight; y += 1) {
    const sourceY = Math.min(y, height - 1);
    for (let x = 0; x < paddedWidth; x += 1) {
      const sourceX = Math.min(x, width - 1);
      const from = (sourceY * width + sourceX) * 4;
      const to = y * paddedWidth + x;
      const r = rgba[from];
      const g = rgba[from + 1];
      const b = rgba[from + 2];
      luma[to] = clampToByte(0.299 * r + 0.587 * g + 0.114 * b);
      blue[to] = clampToByte(128 - 0.168736 * r - 0.331264 * g + 0.5 * b);
      red[to] = clampToByte(128 + 0.5 * r - 0.418688 * g - 0.081312 * b);
    }
  }
  return { luma: luma, blue: blue, red: red };
}

/* 色度縮減：每 2x2 個像素取平均，變成 1 個。 */
function jpegHalvePlane(plane, width, height) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const result = new Uint8Array(halfWidth * halfHeight);
  for (let y = 0; y < halfHeight; y += 1) {
    for (let x = 0; x < halfWidth; x += 1) {
      const topLeft = y * 2 * width + x * 2;
      const sum = plane[topLeft] + plane[topLeft + 1] +
                  plane[topLeft + width] + plane[topLeft + width + 1];
      result[y * halfWidth + x] = (sum + 2) >> 2;
    }
  }
  return result;
}

/* ---------- 解壓縮：換回 RGB ---------- */

/*
 * 解壓縮用：把 Y、Cb、Cr 合回 RGBA。
 * 每個 component 有 plane、stride、horizontal、vertical（取樣倍率）。
 * 縮小過的顏色平面直接重複使用同一個值放大回來。
 */
function jpegPlanesToRgba(components, width, height, maxHorizontal, maxVertical) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const isGray = components.length === 1;
  const lumaPart = components[0];

  for (let y = 0; y < height; y += 1) {
    const lumaRow = Math.floor(y * lumaPart.vertical / maxVertical) * lumaPart.stride;
    for (let x = 0; x < width; x += 1) {
      const to = (y * width + x) * 4;
      const lumaX = Math.floor(x * lumaPart.horizontal / maxHorizontal);
      const luma = lumaPart.plane[lumaRow + lumaX];
      if (isGray) {
        rgba[to] = luma;
        rgba[to + 1] = luma;
        rgba[to + 2] = luma;
      } else {
        const blue = jpegSamplePlane(components[1], x, y, maxHorizontal, maxVertical) - 128;
        const red = jpegSamplePlane(components[2], x, y, maxHorizontal, maxVertical) - 128;
        // Uint8ClampedArray 會自動四捨五入並限制在 0 到 255
        rgba[to] = luma + 1.402 * red;
        rgba[to + 1] = luma - 0.344136 * blue - 0.714136 * red;
        rgba[to + 2] = luma + 1.772 * blue;
      }
      rgba[to + 3] = 255;
    }
  }
  return rgba;
}

/* 找出原圖座標 (x, y) 對應到某個平面的哪一個值。 */
function jpegSamplePlane(component, x, y, maxHorizontal, maxVertical) {
  const planeX = Math.floor(x * component.horizontal / maxHorizontal);
  const planeY = Math.floor(y * component.vertical / maxVertical);
  return component.plane[planeY * component.stride + planeX];
}
