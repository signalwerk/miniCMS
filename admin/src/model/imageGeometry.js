function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function cleanGeometryNumber(value) {
  if (Math.abs(value) < 1e-10) return 0;
  return Number(value.toFixed(10));
}

function normalizeImageRotation(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  let normalized = cleanGeometryNumber(number % 360);
  if (normalized > 180) normalized -= 360;
  if (normalized <= -180) normalized += 360;
  return cleanGeometryNumber(normalized);
}

function imageRotationStep(modifiers = {}) {
  if (modifiers.shiftKey) return 45;
  if (modifiers.altKey) return 0.1;
  return 1;
}

function steppedImageRotation(value, direction, step = 1) {
  const rotation = normalizeImageRotation(value);
  if (!direction) return rotation;
  if (step === 45) {
    return normalizeImageRotation(
      direction > 0
        ? Math.floor(rotation / step + 1) * step
        : Math.ceil(rotation / step - 1) * step
    );
  }
  return normalizeImageRotation(rotation + direction * step);
}

function boundedImageRegion(region, imageSize) {
  if (!imageSize) {
    return {
      ...region,
      rotation: normalizeImageRotation(region.rotation)
    };
  }
  const imageWidth = Math.max(1, finiteNumber(imageSize.width, 1));
  const imageHeight = Math.max(1, finiteNumber(imageSize.height, 1));
  let width = clamp(finiteNumber(region.width, 1), 1, imageWidth);
  let height = clamp(finiteNumber(region.height, 1), 1, imageHeight);
  const rotation = normalizeImageRotation(region.rotation);
  const radians = (rotation * Math.PI) / 180;
  const cosine = Math.abs(Math.cos(radians));
  const sine = Math.abs(Math.sin(radians));
  let halfBoundsWidth = (cosine * width + sine * height) / 2;
  let halfBoundsHeight = (sine * width + cosine * height) / 2;
  const fitScale = Math.min(
    1,
    imageWidth / (halfBoundsWidth * 2),
    imageHeight / (halfBoundsHeight * 2)
  );
  if (fitScale < 1) {
    width = Math.max(1, width * fitScale);
    height = Math.max(1, height * fitScale);
    halfBoundsWidth = (cosine * width + sine * height) / 2;
    halfBoundsHeight = (sine * width + cosine * height) / 2;
  }
  const requestedCenterX = finiteNumber(region.x) + finiteNumber(region.width, 1) / 2;
  const requestedCenterY = finiteNumber(region.y) + finiteNumber(region.height, 1) / 2;
  const centerX = clamp(
    requestedCenterX,
    halfBoundsWidth,
    imageWidth - halfBoundsWidth
  );
  const centerY = clamp(
    requestedCenterY,
    halfBoundsHeight,
    imageHeight - halfBoundsHeight
  );
  return {
    ...region,
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
    rotation
  };
}

function imageRegionCenter(region) {
  return {
    x: finiteNumber(region.x) + finiteNumber(region.width) / 2,
    y: finiteNumber(region.y) + finiteNumber(region.height) / 2
  };
}

function imageRegionCorners(region) {
  const center = imageRegionCenter(region);
  const radians = (normalizeImageRotation(region.rotation) * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const halfWidth = finiteNumber(region.width) / 2;
  const halfHeight = finiteNumber(region.height) / 2;
  return [
    [-halfWidth, -halfHeight],
    [halfWidth, -halfHeight],
    [halfWidth, halfHeight],
    [-halfWidth, halfHeight]
  ].map(([x, y]) => ({
    x: center.x + cosine * x - sine * y,
    y: center.y + sine * x + cosine * y
  }));
}

function imagePointInRegionCoordinates(point, region) {
  if (!point || !region) return null;
  const center = imageRegionCenter(region);
  const radians = (normalizeImageRotation(region.rotation) * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const deltaX = finiteNumber(point.x) - center.x;
  const deltaY = finiteNumber(point.y) - center.y;
  return {
    x: cleanGeometryNumber(
      cosine * deltaX + sine * deltaY + finiteNumber(region.width) / 2
    ),
    y: cleanGeometryNumber(
      -sine * deltaX + cosine * deltaY + finiteNumber(region.height) / 2
    )
  };
}

function imagePointOutsideRegion(point, region) {
  const local = imagePointInRegionCoordinates(point, region);
  if (!local) return false;
  return (
    local.x < 0 ||
    local.x > finiteNumber(region.width) ||
    local.y < 0 ||
    local.y > finiteNumber(region.height)
  );
}

function pointerAngle(region, point) {
  const center = imageRegionCenter(region);
  return (
    Math.atan2(
      finiteNumber(point.y) - center.y,
      finiteNumber(point.x) - center.x
    ) *
    180) /
    Math.PI;
}

function imageRegionRotationFromPoint(
  region,
  point,
  step = 1,
  startPoint = null
) {
  const normalizedStep = step === 0 ? 0 : Math.max(0.001, Math.abs(finiteNumber(step, 1)));
  let angle;
  if (startPoint) {
    const startAngle = pointerAngle(region, startPoint);
    const currentAngle = pointerAngle(region, point);
    const delta = ((currentAngle - startAngle + 540) % 360) - 180;
    const rotation = normalizeImageRotation(region.rotation);
    if (!normalizedStep) return normalizeImageRotation(rotation + delta);
    if (normalizedStep !== 45) {
      return normalizeImageRotation(
        rotation + Math.round(delta / normalizedStep) * normalizedStep
      );
    }
    angle = rotation + delta;
  } else {
    angle = pointerAngle(region, point) + 90;
  }
  if (!normalizedStep) return normalizeImageRotation(angle);
  return normalizeImageRotation(
    Math.round(angle / normalizedStep) * normalizedStep
  );
}

function imageCropViewport(imageSize, crop) {
  if (!imageSize || !crop) return null;
  const imageWidth = finiteNumber(imageSize.width);
  const imageHeight = finiteNumber(imageSize.height);
  const width = finiteNumber(crop.width);
  const height = finiteNumber(crop.height);
  if (!imageWidth || !imageHeight || !width || !height) return null;
  const centerX = finiteNumber(crop.x) + width / 2;
  const centerY = finiteNumber(crop.y) + height / 2;
  const rotation = normalizeImageRotation(crop.rotation);
  return {
    aspectRatio: width / height,
    sourceWidth: (imageWidth / width) * 100,
    sourceLeft: 50 - (centerX / width) * 100,
    sourceTop: 50 - (centerY / height) * 100,
    sourceOriginX: (centerX / imageWidth) * 100,
    sourceOriginY: (centerY / imageHeight) * 100,
    sourceRotation: rotation ? -rotation : 0
  };
}

// Common presets for locking a region's width:height ratio.
const IMAGE_REGION_RATIOS = [
  "1:1",
  "4:3",
  "3:2",
  "16:9",
  "5:2",
  "3:4",
  "2:3",
  "9:16"
];

// Parses a stored ratio ("16:9", "1.5" or 1.5) to width / height, or null.
function parseImageRegionRatio(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  const pair = /^(\d+(?:\.\d+)?)\s*[:/x×]\s*(\d+(?:\.\d+)?)$/i.exec(text);
  if (pair) {
    const width = Number(pair[1]);
    const height = Number(pair[2]);
    return width > 0 && height > 0 ? width / height : null;
  }
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const ratio = Number(text);
  return ratio > 0 ? ratio : null;
}

// The canonical stored form of a ratio entered by an editor: "W:H" for pairs,
// a plain decimal string otherwise, or "" when it cannot be parsed.
function normalizeImageRegionRatio(value) {
  if (parseImageRegionRatio(value) === null) return "";
  if (typeof value === "number") return String(cleanGeometryNumber(value));
  const pair = /^(\d+(?:\.\d+)?)\s*[:/x×]\s*(\d+(?:\.\d+)?)$/i.exec(value.trim());
  return pair ? `${Number(pair[1])}:${Number(pair[2])}` : String(Number(value.trim()));
}

// Reshapes a region to `ratio` (width / height) around its centre. `keep`
// names the side that stays as entered ("width" or "height"); the region is
// then fitted into the image, which scales both sides alike.
function imageRegionWithRatio(region, ratio, imageSize, keep = "width") {
  if (!ratio) return boundedImageRegion(region, imageSize);
  const center = imageRegionCenter(boundedImageRegion(region, imageSize));
  let width = Math.max(1, finiteNumber(region.width, 1));
  let height = Math.max(1, finiteNumber(region.height, 1));
  if (keep === "height") width = height * ratio;
  else height = width / ratio;
  if (imageSize) {
    const scale = Math.min(1, imageSize.width / width, imageSize.height / height);
    width *= scale;
    height *= scale;
  }
  return boundedImageRegion(
    {
      ...region,
      x: Math.round(center.x - width / 2),
      y: Math.round(center.y - height / 2),
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height))
    },
    imageSize
  );
}

// `ratio` (width / height) keeps the region's shape while resizing: corner
// handles follow the larger change and stay anchored at the opposite corner,
// edge handles drive the other side symmetrically around the centre line.
function resizedImageRegion(
  region,
  handle,
  deltaX,
  deltaY,
  imageSize,
  minimumSize = 8,
  ratio = null
) {
  const bounded = boundedImageRegion(region, imageSize);
  const radians = (bounded.rotation * Math.PI) / 180;
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const localDeltaX = cosine * deltaX + sine * deltaY;
  const localDeltaY = -sine * deltaX + cosine * deltaY;
  const minimumWidth = Math.min(minimumSize, imageSize.width);
  const minimumHeight = Math.min(minimumSize, imageSize.height);
  let left = -bounded.width / 2;
  let top = -bounded.height / 2;
  let right = bounded.width / 2;
  let bottom = bounded.height / 2;

  if (handle.includes("w")) {
    left = clamp(left + localDeltaX, right - imageSize.width, right - minimumWidth);
  }
  if (handle.includes("e")) {
    right = clamp(right + localDeltaX, left + minimumWidth, left + imageSize.width);
  }
  if (handle.includes("n")) {
    top = clamp(top + localDeltaY, bottom - imageSize.height, bottom - minimumHeight);
  }
  if (handle.includes("s")) {
    bottom = clamp(bottom + localDeltaY, top + minimumHeight, top + imageSize.height);
  }

  const center = imageRegionCenter(bounded);
  // Maps a box in the region's local (rotated, centre-origin) frame back to an
  // image-space region.
  const regionFromLocalBox = (boxLeft, boxRight, boxTop, boxBottom) => {
    const localCenterX = (boxLeft + boxRight) / 2;
    const localCenterY = (boxTop + boxBottom) / 2;
    const width = boxRight - boxLeft;
    const height = boxBottom - boxTop;
    return {
      ...bounded,
      x: center.x + cosine * localCenterX - sine * localCenterY - width / 2,
      y: center.y + sine * localCenterX + cosine * localCenterY - height / 2,
      width,
      height
    };
  };

  if (ratio) {
    const horizontal = handle.includes("e") || handle.includes("w");
    const vertical = handle.includes("n") || handle.includes("s");
    let width = right - left;
    let height = bottom - top;
    if (horizontal && vertical) {
      if (width / ratio >= height) height = width / ratio;
      else width = height * ratio;
    } else if (horizontal) {
      height = width / ratio;
    } else {
      width = height * ratio;
    }
    const minimumScale = Math.max(1, minimumWidth / width, minimumHeight / height);
    width *= minimumScale;
    height *= minimumScale;

    // The point that stays put: the opposite corner, or the middle of the
    // opposite edge for edge handles.
    const anchorX = horizontal
      ? (handle.includes("w") ? right : left)
      : (left + right) / 2;
    const anchorY = vertical
      ? (handle.includes("n") ? bottom : top)
      : (top + bottom) / 2;
    const anchoredBox = (scale) => {
      const boxWidth = width * scale;
      const boxHeight = height * scale;
      const boxLeft = horizontal
        ? (handle.includes("w") ? anchorX - boxWidth : anchorX)
        : anchorX - boxWidth / 2;
      const boxTop = vertical
        ? (handle.includes("n") ? anchorY - boxHeight : anchorY)
        : anchorY - boxHeight / 2;
      return [boxLeft, boxLeft + boxWidth, boxTop, boxTop + boxHeight];
    };
    const fitsImage = (scale) =>
      imageRegionCorners(regionFromLocalBox(...anchoredBox(scale))).every(
        (corner) =>
          corner.x >= -1e-6 &&
          corner.y >= -1e-6 &&
          corner.x <= imageSize.width + 1e-6 &&
          corner.y <= imageSize.height + 1e-6
      );

    // Past an image edge the region stops growing instead of being clamped
    // per side, so the locked ratio and the anchor both hold.
    let scale = 1;
    if (!fitsImage(1)) {
      let low = Math.min(1, Math.max(minimumWidth / width, minimumHeight / height));
      let high = 1;
      if (fitsImage(low)) {
        for (let step = 0; step < 24; step += 1) {
          const middle = (low + high) / 2;
          if (fitsImage(middle)) low = middle;
          else high = middle;
        }
      }
      scale = low;
    }
    const fitted = regionFromLocalBox(...anchoredBox(scale));
    // A region shrunk to fit must not round past the image edge it touches.
    const roundSide = scale < 1 ? Math.floor : Math.round;
    const roundedWidth = Math.max(1, roundSide(fitted.width + 0.01));
    const roundedHeight = Math.max(
      1,
      Math.min(Math.round(roundedWidth / ratio), roundSide(fitted.height + 0.01))
    );
    const fittedCenter = imageRegionCenter(fitted);
    return boundedImageRegion(
      {
        ...fitted,
        x: Math.round(fittedCenter.x - roundedWidth / 2),
        y: Math.round(fittedCenter.y - roundedHeight / 2),
        width: roundedWidth,
        height: roundedHeight
      },
      imageSize
    );
  }

  const resized = regionFromLocalBox(left, right, top, bottom);
  return boundedImageRegion(
    {
      ...resized,
      x: Math.round(resized.x),
      y: Math.round(resized.y),
      width: Math.round(resized.width),
      height: Math.round(resized.height)
    },
    imageSize
  );
}

export {
  IMAGE_REGION_RATIOS,
  boundedImageRegion,
  imageCropViewport,
  imagePointInRegionCoordinates,
  imagePointOutsideRegion,
  imageRegionCenter,
  imageRegionCorners,
  imageRegionRotationFromPoint,
  imageRegionWithRatio,
  imageRotationStep,
  normalizeImageRegionRatio,
  normalizeImageRotation,
  parseImageRegionRatio,
  resizedImageRegion,
  steppedImageRotation
};
