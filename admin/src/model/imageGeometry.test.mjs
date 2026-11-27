import assert from "node:assert/strict";
import test from "node:test";
import {
  boundedImageRegion,
  imageRegionWithRatio,
  normalizeImageRegionRatio,
  parseImageRegionRatio,
  imageCropViewport,
  imagePointInRegionCoordinates,
  imagePointOutsideRegion,
  imageRegionCorners,
  imageRegionRotationFromPoint,
  imageRotationStep,
  normalizeImageRotation,
  resizedImageRegion,
  steppedImageRotation
} from "./imageGeometry.js";

const region = {
  id: "region-one",
  x: 40,
  y: 40,
  width: 20,
  height: 10,
  rotation: 90
};
const imageSize = { width: 200, height: 100 };

test("normalizes image-region rotations without discarding fractional degrees", () => {
  assert.equal(normalizeImageRotation(361.25), 1.25);
  assert.equal(normalizeImageRotation(12.300000000000002), 12.3);
  assert.equal(normalizeImageRotation(-180), 180);
  assert.equal(normalizeImageRotation("not-an-angle"), 0);
});

test("selects ordinary, precise, and snapped rotation steps", () => {
  assert.equal(imageRotationStep({}), 1);
  assert.equal(imageRotationStep({ altKey: true }), 0.1);
  assert.equal(imageRotationStep({ shiftKey: true }), 45);
  assert.equal(imageRotationStep({ altKey: true, shiftKey: true }), 45);

  assert.equal(steppedImageRotation(12.3, 1, 0.1), 12.4);
  assert.equal(steppedImageRotation(12.3, -1, 0.1), 12.2);
  assert.equal(steppedImageRotation(12.3, 1, 45), 45);
  assert.equal(steppedImageRotation(12.3, -1, 45), 0);
});

test("maps source points into a rotated region", () => {
  assert.deepEqual(imagePointInRegionCoordinates({ x: 50, y: 35 }, region), {
    x: 0,
    y: 5
  });
  assert.equal(imagePointOutsideRegion({ x: 50, y: 35 }, region), false);
  assert.equal(imagePointOutsideRegion({ x: 40, y: 45 }, region), true);
});

test("keeps every rotated region corner inside the source image", () => {
  const bounded = {
    x: -10,
    y: -20,
    width: 180,
    height: 90,
    rotation: 45
  };
  const fitted = resizedImageRegion(
    bounded,
    "e",
    0,
    0,
    imageSize
  );
  for (const corner of imageRegionCorners(fitted)) {
    assert.ok(corner.x >= -1e-9 && corner.x <= imageSize.width + 1e-9);
    assert.ok(corner.y >= -1e-9 && corner.y <= imageSize.height + 1e-9);
  }
});

test("can restore original dimensions after a bounded rotation frame", () => {
  const original = {
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    rotation: 0
  };
  const rotated = boundedImageRegion(
    { ...original, rotation: 45 },
    imageSize
  );
  assert.ok(rotated.width < original.width);
  assert.deepEqual(boundedImageRegion(original, imageSize), original);
});

test("preserves valid rotated geometry whose local rectangle crosses an edge", () => {
  const edge = {
    x: -80,
    y: 90,
    width: 180,
    height: 20,
    rotation: 90
  };
  assert.deepEqual(
    boundedImageRegion(edge, { width: 200, height: 200 }),
    edge
  );
});

test("derives ordinary, precise, and snapped rotation from the pointer", () => {
  const top = { x: 50, y: 20 };
  const diagonal = { x: 80, y: 15 };
  assert.equal(imageRegionRotationFromPoint(region, top), 0);
  assert.equal(imageRegionRotationFromPoint(region, diagonal, 45), 45);

  const center = { x: 50, y: 45 };
  const pointerAngle = -77.66;
  const precise = {
    x: center.x + Math.cos((pointerAngle * Math.PI) / 180) * 30,
    y: center.y + Math.sin((pointerAngle * Math.PI) / 180) * 30
  };
  assert.equal(imageRegionRotationFromPoint(region, precise), 12);
  assert.equal(imageRegionRotationFromPoint(region, precise, 0.1), 12.3);
  assert.equal(imageRegionRotationFromPoint(region, precise, 0), 12.34);
});

test("anchors ordinary and precise pointer steps to a fractional drag start", () => {
  const fractional = { ...region, rotation: 12.3 };
  const center = { x: 50, y: 45 };
  const pointAt = (degrees) => ({
    x: center.x + Math.cos((degrees * Math.PI) / 180) * 30,
    y: center.y + Math.sin((degrees * Math.PI) / 180) * 30
  });
  const start = pointAt(-80);

  assert.equal(
    imageRegionRotationFromPoint(fractional, pointAt(-79.876543), 0, start),
    12.423457
  );

  assert.equal(
    imageRegionRotationFromPoint(fractional, pointAt(-79.88), 1, start),
    12.3
  );
  assert.equal(
    imageRegionRotationFromPoint(fractional, pointAt(-79.88), 0.1, start),
    12.4
  );
  assert.equal(
    imageRegionRotationFromPoint(fractional, pointAt(-78.8), 1, start),
    13.3
  );
  assert.equal(
    imageRegionRotationFromPoint(fractional, pointAt(-79.88), 45, start),
    0
  );
});

test("continues rotation across the signed-angle boundary without jumping", () => {
  const center = { x: 50, y: 45 };
  const pointAt = (degrees) => ({
    x: center.x + Math.cos((degrees * Math.PI) / 180) * 20,
    y: center.y + Math.sin((degrees * Math.PI) / 180) * 20
  });
  assert.equal(
    imageRegionRotationFromPoint(
      { ...region, rotation: 0 },
      pointAt(-179),
      1,
      pointAt(179)
    ),
    2
  );
});

test("maps a rotated crop into an inverse-rotated viewport", () => {
  assert.deepEqual(imageCropViewport(imageSize, region), {
    aspectRatio: 2,
    sourceWidth: 1000,
    sourceLeft: -200,
    sourceTop: -400,
    sourceOriginX: 25,
    sourceOriginY: 45,
    sourceRotation: -90
  });
});

test("projects resize movement onto the rotated region axes", () => {
  assert.deepEqual(resizedImageRegion(region, "e", 0, 20, imageSize), {
    id: "region-one",
    x: 30,
    y: 50,
    width: 40,
    height: 10,
    rotation: 90
  });
});

test("parses and normalizes region lock ratios", () => {
  assert.equal(parseImageRegionRatio("16:9"), 16 / 9);
  assert.equal(parseImageRegionRatio(" 5 / 2 "), 2.5);
  assert.equal(parseImageRegionRatio("1.5"), 1.5);
  assert.equal(parseImageRegionRatio(2), 2);
  for (const invalid of ["", "free", "0:1", "4:0", "-1", null, undefined, {}]) {
    assert.equal(parseImageRegionRatio(invalid), null, String(invalid));
  }
  assert.equal(normalizeImageRegionRatio("21 x 9"), "21:9");
  assert.equal(normalizeImageRegionRatio("1.50"), "1.5");
  assert.equal(normalizeImageRegionRatio("nope"), "");
});

test("reshapes a region to a ratio around its centre", () => {
  const imageSize = { width: 1000, height: 1000 };
  assert.deepEqual(
    imageRegionWithRatio({ x: 100, y: 100, width: 400, height: 400 }, 2, imageSize),
    { x: 100, y: 200, width: 400, height: 200, rotation: 0 }
  );
  assert.deepEqual(
    imageRegionWithRatio({ x: 100, y: 100, width: 400, height: 400 }, 2, imageSize, "height"),
    { x: 0, y: 100, width: 800, height: 400, rotation: 0 }
  );
  // Too large for the image: both sides shrink alike.
  const fitted = imageRegionWithRatio({ x: 0, y: 0, width: 1000, height: 100 }, 0.5, imageSize);
  assert.equal(fitted.width / fitted.height, 0.5);
  assert.ok(fitted.height <= 1000);
});

test("keeps a locked ratio while resizing from corners and edges", () => {
  const imageSize = { width: 1000, height: 1000 };
  const region = { x: 100, y: 100, width: 200, height: 100 };

  const corner = resizedImageRegion(region, "se", 100, 10, imageSize, 8, 2);
  assert.deepEqual(corner, { x: 100, y: 100, width: 300, height: 150, rotation: 0 });

  // The opposite (bottom-right) corner stays put.
  const fromTopLeft = resizedImageRegion(
    { x: 500, y: 500, width: 200, height: 100 },
    "nw",
    -10,
    -100,
    imageSize,
    8,
    2
  );
  assert.deepEqual(fromTopLeft, { x: 300, y: 400, width: 400, height: 200, rotation: 0 });

  const edge = resizedImageRegion(region, "e", 100, 0, imageSize, 8, 2);
  assert.deepEqual(edge, { x: 100, y: 75, width: 300, height: 150, rotation: 0 });

  const top = resizedImageRegion(region, "n", 0, -50, imageSize, 8, 2);
  assert.deepEqual(top, { x: 50, y: 50, width: 300, height: 150, rotation: 0 });
});

test("a locked ratio holds past every image edge, anchored at the fixed side", () => {
  const imageSize = { width: 1440, height: 1920 };
  const region = { x: 400, y: 800, width: 640, height: 360 };
  const ratio = 16 / 9;
  const cases = [
    ["se", 2000, 0], ["se", 0, 2000], ["e", 2000, 0], ["s", 0, 3000],
    ["nw", -2000, -100], ["w", -2000, 0], ["n", 0, -3000], ["ne", 2000, -2000]
  ];
  for (const [handle, deltaX, deltaY] of cases) {
    const result = resizedImageRegion(region, handle, deltaX, deltaY, imageSize, 8, ratio);
    assert.ok(Math.abs(result.width / result.height - ratio) < 0.005, `${handle} ratio`);
    assert.ok(result.x >= 0 && result.y >= 0, `${handle} inside`);
    assert.ok(result.x + result.width <= 1440 && result.y + result.height <= 1920, `${handle} inside`);
    if (handle.includes("e")) assert.equal(result.x, 400, `${handle} keeps left`);
    if (handle.includes("w")) assert.equal(result.x + result.width, 1040, `${handle} keeps right`);
    if (handle.includes("s")) assert.equal(result.y, 800, `${handle} keeps top`);
    if (handle.includes("n")) assert.equal(result.y + result.height, 1160, `${handle} keeps bottom`);
  }

  // Rotated regions stay inside the image and keep the ratio too.
  const rotated = resizedImageRegion({ ...region, rotation: 30 }, "se", 3000, 3000, imageSize, 8, ratio);
  assert.ok(Math.abs(rotated.width / rotated.height - ratio) < 0.005);
});
