import { t } from "../../i18n/messages.js";
import {
  Crosshair,
  Image,
  Maximize2,
  Plus,
  RotateCw,
  Trash2,
  Upload,
  X
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAdapter } from "../../adapters/AdapterContext.jsx";
import {
  compactImageValue,
  createImageAnnotationId,
  ensureImageAnnotationIds,
  imageAssetKey,
  imageAssetValue,
  imageCoordinateSize,
  imageFilename,
  imageInfoCoordinateSize,
  imageRenderingOptions,
  normalizeImageValue
} from "../../model/image.js";
import {
  IMAGE_REGION_RATIOS,
  boundedImageRegion,
  imageRegionWithRatio,
  normalizeImageRegionRatio,
  parseImageRegionRatio,
  imageRegionRotationFromPoint,
  imageRotationStep,
  normalizeImageRotation,
  resizedImageRegion,
  steppedImageRotation
} from "../../model/imageGeometry.js";
import { DEFAULT_IMAGE_ACCEPT } from "../../../../core/media.js";
import { cx } from "../../model/editor.js";
import { Spinner } from "../Common/Common.jsx";
import { useMediaUpload } from "./MediaUpload.jsx";
import "./AnnotatedImageField.scss";

const REGION_HANDLES = [
  ["nw", "top left"],
  ["n", "top"],
  ["ne", "top right"],
  ["e", "right"],
  ["se", "bottom right"],
  ["s", "bottom"],
  ["sw", "bottom left"],
  ["w", "left"]
];
const MIN_REGION_SIZE = 8;

function clamp(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function nextLabel(items, prefix) {
  const labels = new Set(items.map((item) => item.label));
  let index = items.length + 1;
  while (labels.has(`${prefix} ${index}`)) index += 1;
  return `${prefix} ${index}`;
}

function boundedPoint(point, imageSize) {
  if (!imageSize) return point;
  return {
    ...point,
    x: clamp(Math.round(point.x), 0, Math.max(0, imageSize.width - 1)),
    y: clamp(Math.round(point.y), 0, Math.max(0, imageSize.height - 1))
  };
}

function arrowDelta(event) {
  const step = event.shiftKey ? 10 : 1;
  if (event.key === "ArrowLeft") return { x: -step, y: 0 };
  if (event.key === "ArrowRight") return { x: step, y: 0 };
  if (event.key === "ArrowUp") return { x: 0, y: -step };
  if (event.key === "ArrowDown") return { x: 0, y: step };
  return null;
}

function RegionNumberInput({ label, value, min, max, step = 1, onCommit }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <input
      type="number"
      aria-label={label}
      value={draft}
      min={min}
      max={max}
      step={step}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => {
        const next = event.target.valueAsNumber;
        if (Number.isFinite(next)) onCommit(next);
        setDraft(String(value));
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.value = String(value);
          setDraft(String(value));
          event.currentTarget.blur();
        }
      }}
    />
  );
}

// Locks a region to a width:height ratio: Free, a common preset, or a custom
// value such as "21:9" or "1.85".
function RegionRatioControl({ label, value, onChange }) {
  const isPreset = IMAGE_REGION_RATIOS.includes(value);
  const [custom, setCustom] = useState(Boolean(value) && !isPreset);
  const [draft, setDraft] = useState(isPreset ? "" : value || "");
  const [invalid, setInvalid] = useState(false);
  const customInputRef = useRef(null);
  useEffect(() => {
    if (value && !IMAGE_REGION_RATIOS.includes(value)) {
      setCustom(true);
      setDraft(value);
    } else if (value) {
      setCustom(false);
    }
    setInvalid(false);
  }, [value]);

  function commitDraft() {
    const text = draft.trim();
    if (!text) {
      setInvalid(false);
      onChange("");
      return;
    }
    const normalized = normalizeImageRegionRatio(text);
    setInvalid(!normalized);
    if (normalized) onChange(normalized);
  }

  return (
    <div className="image-region-ratio">
      <label>
        <span>{t("Ratio")}</span>
        <select
          aria-label={t("{0} ratio lock", [label])}
          value={custom ? "custom" : value || ""}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "custom") {
              setCustom(true);
              setDraft(value || "");
              requestAnimationFrame(() => customInputRef.current?.focus());
              return;
            }
            setCustom(false);
            setInvalid(false);
            onChange(next);
          }}
        >
          <option value="">{t("Free")}</option>
          {IMAGE_REGION_RATIOS.map((ratio) => (
            <option key={ratio} value={ratio}>{ratio}</option>
          ))}
          <option value="custom">{t("Custom…")}</option>
        </select>
      </label>
      {custom && (
        <label>
          <span>{t("Custom ratio")}</span>
          <input
            ref={customInputRef}
            aria-label={t("{0} custom ratio", [label])}
            aria-invalid={invalid || undefined}
            placeholder="21:9"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitDraft}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setDraft(value || "");
                setInvalid(false);
                event.currentTarget.blur();
              }
            }}
          />
        </label>
      )}
    </div>
  );
}

// `editorOnly` renders just the Regions & points dialog, already open, for a
// caller that edits another record's image in place; closing it calls
// `onEditorClose`.
function AnnotatedImageField({
  id,
  field,
  value,
  collectionName,
  onChange,
  editorOnly = false,
  onEditorClose
}) {
  const api = useAdapter();
  const canvasRef = useRef(null);
  const closeButtonRef = useRef(null);
  const dialogRef = useRef(null);
  const editorTriggerRef = useRef(null);
  const interactionRef = useRef(null);
  const [image, setImage] = useState(() => normalizeImageValue(value));
  const imageRef = useRef(image);
  const [naturalImageSize, setNaturalImageSize] = useState(null);
  const [sourceInfo, setSourceInfo] = useState({
    source: "",
    status: "idle",
    value: null
  });
  const [selection, setSelection] = useState(null);
  const [editorOpen, setEditorOpen] = useState(editorOnly);
  useEffect(() => {
    // Editor-only mode has no trigger of its own: return focus to the opener.
    if (editorOnly && document.activeElement instanceof HTMLElement) {
      editorTriggerRef.current = document.activeElement;
    }
  }, []);
  const serializedValue = JSON.stringify(value ?? "");
  const asset = imageAssetValue(image);
  const assetKey = imageAssetKey(image);
  const defaultRegionIndex = image.extra.default_region ? image.regions.findIndex(region => region.id === image.extra.default_region) : -1;
  const rotationInstructionsId = `${id}-rotation-instructions`;
  const storedImageSize = imageCoordinateSize(image);
  const needsServiceInfo = Boolean(
    asset && !storedImageSize && typeof api.getImageInfo === "function"
  );
  const activeSourceInfo =
    sourceInfo.source === assetKey ? sourceInfo : null;
  const mayUseNaturalSize =
    !needsServiceInfo || activeSourceInfo?.status === "bypass";
  const imageSize = imageCoordinateSize(
    image,
    mayUseNaturalSize ? naturalImageSize?.width : null,
    mayUseNaturalSize ? naturalImageSize?.height : null,
    activeSourceInfo?.status === "ready" ? activeSourceInfo.value : null
  );
  const sourceInfoError =
    activeSourceInfo?.status === "error"
      ? "The original image dimensions could not be read."
      : "";
  const mediaUpload = useMediaUpload({
    accept: field.accept,
    defaultAccept: DEFAULT_IMAGE_ACCEPT,
    collectionName,
    mediaFolder: field.media_folder,
    widget: "image",
    onUploaded: (result) =>
      replaceValue({ hash: result.hash, filename: result.filename })
  });
  const displayedError = mediaUpload.error || sourceInfoError;

  useEffect(() => {
    const nextImage = normalizeImageValue(value);
    imageRef.current = nextImage;
    setImage(nextImage);
  }, [serializedValue]);

  useEffect(() => {
    setNaturalImageSize(null);
    setSelection(null);
    interactionRef.current = null;
  }, [assetKey, image.width, image.height]);

  useEffect(() => {
    let active = true;
    if (!needsServiceInfo) {
      setSourceInfo({ source: assetKey, status: "idle", value: null });
      return () => {
        active = false;
      };
    }

    setSourceInfo({ source: assetKey, status: "loading", value: null });
    api
      .getImageInfo(asset, { collection: collectionName })
      .then((information) => {
        if (!active) return;
        if (information === null) {
          setSourceInfo({
            source: assetKey,
            status: "bypass",
            value: null
          });
          return;
        }
        if (!imageInfoCoordinateSize(information)) {
          throw new Error(t("The image information contains no dimensions."));
        }
        setSourceInfo({
          source: assetKey,
          status: "ready",
          value: information
        });
      })
      .catch(() => {
        if (active) {
          setSourceInfo({
            source: assetKey,
            status: "error",
            value: null
          });
        }
      });
    return () => {
      active = false;
    };
  }, [api, assetKey, collectionName, needsServiceInfo]);

  useEffect(() => {
    if (!editorOpen) return undefined;
    closeButtonRef.current?.focus();
    function handleEscape(event) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeEditor();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll(
          "button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex='-1'])"
        ) ?? []
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("keydown", handleEscape);
      editorTriggerRef.current?.focus();
    };
  }, [editorOpen]);

  function closeEditor() {
    setEditorOpen(false);
    onEditorClose?.();
  }

  function commit(change) {
    const current = ensureImageAnnotationIds(imageRef.current);
    const next = {
      ...current,
      extra: { ...current.extra },
      regions: current.regions.map((region) => ({ ...region })),
      points: current.points.map((point) => ({ ...point }))
    };
    if (imageSize) {
      next.width = imageSize.width;
      next.height = imageSize.height;
    }
    change(next);
    imageRef.current = next;
    setImage(next);
    onChange(compactImageValue(next));
  }

  function replaceValue(nextValue) {
    const nextImage = normalizeImageValue(nextValue);
    imageRef.current = nextImage;
    setImage(nextImage);
    setSelection(null);
    interactionRef.current = null;
    onChange(nextValue);
  }

  function updateRegion(index, change) {
    commit((next) => {
      const current = next.regions[index];
      if (!current) return;
      next.regions[index] = boundedImageRegion(change(current), imageSize);
    });
  }

  // Setting a lock reshapes the region to it at once, keeping its width.
  function setRegionRatio(index, ratio) {
    updateRegion(index, (current) => {
      const next = { ...current };
      if (ratio) next.ratio = ratio;
      else delete next.ratio;
      const parsed = parseImageRegionRatio(ratio);
      return parsed ? imageRegionWithRatio(next, parsed, imageSize) : next;
    });
  }

  function updatePoint(index, change) {
    commit((next) => {
      const current = next.points[index];
      if (!current) return;
      const changed = change(current);
      next.points[index] = imageSize
        ? {
            ...changed,
            x: clamp(Math.round(changed.x), 0, Math.max(0, imageSize.width - 1)),
            y: clamp(Math.round(changed.y), 0, Math.max(0, imageSize.height - 1))
          }
        : changed;
    });
  }

  function addRegion() {
    if (!imageSize) return;
    const width = Math.min(
      imageSize.width,
      Math.max(MIN_REGION_SIZE, Math.round(imageSize.width * 0.5))
    );
    const height = Math.min(
      imageSize.height,
      Math.max(MIN_REGION_SIZE, Math.round(imageSize.height * 0.5))
    );
    const index = image.regions.length;
    commit((next) => {
      next.regions.push({
        id: createImageAnnotationId(),
        label: nextLabel(next.regions, "Region"),
        x: Math.round((imageSize.width - width) / 2),
        y: Math.round((imageSize.height - height) / 2),
        width,
        height
      });
    });
    setSelection({ kind: "region", index });
  }

  function addPoint() {
    if (!imageSize) return;
    const index = image.points.length;
    commit((next) => {
      next.points.push({
        id: createImageAnnotationId(),
        label: nextLabel(next.points, "Point"),
        x: Math.floor((imageSize.width - 1) / 2),
        y: Math.floor((imageSize.height - 1) / 2)
      });
    });
    setSelection({ kind: "point", index });
  }

  function removeAnnotation(kind, index) {
    commit((next) => {
      if (kind === "region" && next.regions[index]?.id === next.extra.default_region) delete next.extra.default_region;
      next[kind === "region" ? "regions" : "points"].splice(index, 1);
    });
    setSelection(null);
  }

  function pointerPosition(event, clampToImage = true) {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds || !imageSize || !bounds.width || !bounds.height) return null;
    const x = ((event.clientX - bounds.left) / bounds.width) * imageSize.width;
    const y = ((event.clientY - bounds.top) / bounds.height) * imageSize.height;
    return clampToImage
      ? {
          x: clamp(Math.round(x), 0, imageSize.width),
          y: clamp(Math.round(y), 0, imageSize.height)
        }
      : { x, y };
  }

  function beginInteraction(event, interaction) {
    const start = pointerPosition(event, !interaction.rotate);
    if (!start) return;
    event.preventDefault();
    event.stopPropagation();
    interactionRef.current = {
      ...interaction,
      pointerId: event.pointerId,
      start,
      captureTarget: event.currentTarget
    };
    setSelection({ kind: interaction.kind, index: interaction.index });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePointer(event) {
    const interaction = interactionRef.current;
    const position = pointerPosition(event, !interaction?.rotate);
    if (!interaction || !position || !imageSize) return;
    const deltaX = position.x - interaction.start.x;
    const deltaY = position.y - interaction.start.y;

    if (interaction.kind === "region" && interaction.rotate) {
      updateRegion(interaction.index, (current) => ({
        ...interaction.original,
        id: current.id,
        rotation: imageRegionRotationFromPoint(
          interaction.original,
          position,
          event.altKey && !event.shiftKey ? 0 : imageRotationStep(event),
          interaction.start
        )
      }));
    } else if (interaction.kind === "region" && interaction.handle) {
      updateRegion(interaction.index, (current) => ({
        ...resizedImageRegion(
          interaction.original,
          interaction.handle,
          deltaX,
          deltaY,
          imageSize,
          MIN_REGION_SIZE,
          parseImageRegionRatio(interaction.original.ratio)
        ),
        id: current.id
      }));
    } else if (interaction.kind === "region") {
      updateRegion(interaction.index, (current) => {
        const original = boundedImageRegion(interaction.original, imageSize);
        return {
          ...original,
          x: Math.round(original.x + deltaX),
          y: Math.round(original.y + deltaY),
          id: current.id
        };
      });
    } else {
      updatePoint(interaction.index, (original) => ({
        ...original,
        x: position.x,
        y: position.y
      }));
    }
  }

  function endPointer(event) {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interactionRef.current = null;
    if (interaction.captureTarget?.hasPointerCapture(event.pointerId)) {
      interaction.captureTarget.releasePointerCapture(event.pointerId);
    }
  }

  function moveRegionByKeyboard(event, index) {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeAnnotation("region", index);
      return;
    }
    const delta = arrowDelta(event);
    if (!delta || !imageSize) return;
    event.preventDefault();
    updateRegion(index, (region) => ({
      ...region,
      x: region.x + delta.x,
      y: region.y + delta.y
    }));
  }

  function resizeRegionByKeyboard(event, index, handle) {
    const delta = arrowDelta(event);
    if (!delta || !imageSize) return;
    event.preventDefault();
    updateRegion(index, (region) =>
      resizedImageRegion(
        region,
        handle,
        delta.x,
        delta.y,
        imageSize,
        MIN_REGION_SIZE,
        parseImageRegionRatio(region.ratio)
      )
    );
  }

  function rotateRegionByKeyboard(event, index) {
    const direction =
      event.key === "ArrowLeft" || event.key === "ArrowDown"
        ? -1
        : event.key === "ArrowRight" || event.key === "ArrowUp"
          ? 1
          : 0;
    if (!direction) return;
    event.preventDefault();
    updateRegion(index, (region) => ({
      ...region,
      rotation: steppedImageRotation(
        region.rotation,
        direction,
        imageRotationStep(event)
      )
    }));
  }

  function movePointByKeyboard(event, index) {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removeAnnotation("point", index);
      return;
    }
    const delta = arrowDelta(event);
    if (!delta || !imageSize) return;
    event.preventDefault();
    updatePoint(index, (point) => ({
      ...point,
      x: point.x + delta.x,
      y: point.y + delta.y
    }));
  }

  const annotationCanvas = (
    <div
      ref={canvasRef}
      className="image-field__canvas"
      onPointerMove={movePointer}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
    >
      <img
        src={api.resolveImageUrl(compactImageValue(image), {
          ...imageRenderingOptions(field),
          useDefaultRegion: false,
          width: 2048,
          height: 2048,
          fit: "inside",
          collection: collectionName,
          mediaFolder: field.media_folder
        })}
        alt=""
        draggable={false}
        onLoad={(event) => {
          mediaUpload.setError("");
          setNaturalImageSize({
            width: event.currentTarget.naturalWidth,
            height: event.currentTarget.naturalHeight
          });
        }}
        onError={() => {
          setNaturalImageSize(null);
          mediaUpload.setError("The image could not be loaded.");
        }}
      />
      {imageSize && image.regions.map((region, index) => {
        const bounded = boundedImageRegion(region, imageSize);
        const rotation = normalizeImageRotation(bounded.rotation);
        const selected =
          selection?.kind === "region" && selection.index === index;
        return (
          <div
            className={cx("image-region", selected && "is-selected")}
            key={region.id || `region-${index}`}
            style={{
              "--x": `${(bounded.x / imageSize.width) * 100}%`,
              "--y": `${(bounded.y / imageSize.height) * 100}%`,
              "--width": `${(bounded.width / imageSize.width) * 100}%`,
              "--height": `${(bounded.height / imageSize.height) * 100}%`,
              "--rotation": `${rotation}deg`
            }}
          >
            <button
              type="button"
              className="image-region__move"
              aria-label={t("Move {0}", [region.label])}
              title={region.label}
              onFocus={() => setSelection({ kind: "region", index })}
              onPointerDown={(event) =>
                beginInteraction(event, {
                  kind: "region",
                  index,
                  original: bounded
                })
              }
              onKeyDown={(event) => moveRegionByKeyboard(event, index)}
            />
            <span className="image-region__label">{region.label}</span>
            {selected && (
              <button
                type="button"
                className="image-region__rotate"
                aria-label={t("Rotate {0}, {1} degrees", [region.label, rotation])}
                aria-describedby={rotationInstructionsId}
                title={t("Rotate {0} ({1}°; Option/Alt: no snap while dragging, Shift: 45° snap)", [region.label, rotation])}
                onPointerDown={(event) =>
                  beginInteraction(event, {
                    kind: "region",
                    index,
                    rotate: true,
                    original: bounded
                  })
                }
                onKeyDown={(event) => rotateRegionByKeyboard(event, index)}
              >
                <RotateCw size={12} aria-hidden="true" />
              </button>
            )}
            {selected && REGION_HANDLES.map(([handle, handleLabel]) => (
              <button
                type="button"
                className={`image-region__handle image-region__handle--${handle}`}
                aria-label={t("Resize {0} from {1}", [region.label, handleLabel])}
                key={handle}
                onPointerDown={(event) =>
                  beginInteraction(event, {
                    kind: "region",
                    index,
                    handle,
                    original: bounded
                  })
                }
                onKeyDown={(event) =>
                  resizeRegionByKeyboard(event, index, handle)
                }
              />
            ))}
          </div>
        );
      })}
      {imageSize && image.points.map((point, index) => {
        const bounded = boundedPoint(point, imageSize);
        const selected =
          selection?.kind === "point" && selection.index === index;
        return (
          <button
            type="button"
            className={cx("image-point", selected && "is-selected")}
            key={point.id || `point-${index}`}
            style={{
              "--x": `${(bounded.x / imageSize.width) * 100}%`,
              "--y": `${(bounded.y / imageSize.height) * 100}%`
            }}
            aria-label={t("Move {0}", [point.label])}
            title={`${point.label}: ${bounded.x}, ${bounded.y}`}
            onFocus={() => setSelection({ kind: "point", index })}
            onPointerDown={(event) =>
              beginInteraction(event, {
                kind: "point",
                index,
                original: bounded
              })
            }
            onKeyDown={(event) => movePointByKeyboard(event, index)}
          >
            <Crosshair size={14} aria-hidden="true" />
            <span>{index + 1}</span>
          </button>
        );
      })}
    </div>
  );

  const annotationLists = (
    <div className="image-annotations">
      {image.regions.length > 0 && (
        <section>
          <div className="image-annotations__heading">
            <Maximize2 size={13} aria-hidden="true" />
            <strong>{t("Regions")}</strong>
            <span>{image.regions.length}</span>
          </div>
          {image.regions.map((region, index) => (
            <div
              className={cx(
                "image-annotation-row",
                "image-annotation-row--region",
                selection?.kind === "region" &&
                  selection.index === index &&
                  "is-selected"
              )}
              key={region.id || `region-row-${index}`}
              onPointerDown={() => setSelection({ kind: "region", index })}
              onFocus={() => setSelection({ kind: "region", index })}
            >
              <input
                value={region.label}
                aria-label={t("Region {0} label", [index + 1])}
                onChange={(event) =>
                  updateRegion(index, (current) => ({
                    ...current,
                    label: event.target.value
                  }))
                }
              />
              <button
                type="button"
                aria-label={t("Delete {0}", [region.label])}
                onClick={() => removeAnnotation("region", index)}
              >
                <Trash2 size={13} />
              </button>
              <div className="image-region-numbers">
                {[
                  ["x", "X"], ["y", "Y"], ["width", "Width"],
                  ["height", "Height"], ["rotation", "Rotation °"]
                ].map(([name, label]) => (
                  <label key={name}>
                    <span>{label}</span>
                    <RegionNumberInput
                      label={t("Region {0} {1}", [index + 1, name])}
                      value={name === "rotation" ? normalizeImageRotation(region.rotation) : region[name]}
                      min={name === "width" || name === "height" ? 1 : undefined}
                      step={name === "rotation" ? "any" : 1}
                      onCommit={(value) => updateRegion(index, (current) => {
                        const next = { ...current, [name]: value };
                        const ratio = parseImageRegionRatio(current.ratio);
                        // A locked ratio makes the other side follow width/height.
                        return ratio && (name === "width" || name === "height")
                          ? imageRegionWithRatio(next, ratio, imageSize, name)
                          : next;
                      })}
                    />
                  </label>
                ))}
              </div>
              <RegionRatioControl
                label={t("Region {0}", [index + 1])}
                value={region.ratio || ""}
                onChange={(ratio) => setRegionRatio(index, ratio)}
              />
            </div>
          ))}
        </section>
      )}
      {image.points.length > 0 && (
        <section>
          <div className="image-annotations__heading">
            <Crosshair size={13} aria-hidden="true" />
            <strong>{t("Points")}</strong>
            <span>{image.points.length}</span>
          </div>
          {image.points.map((point, index) => (
            <div
              className={cx(
                "image-annotation-row",
                selection?.kind === "point" &&
                  selection.index === index &&
                  "is-selected"
              )}
              key={point.id || `point-row-${index}`}
              onPointerDown={() => setSelection({ kind: "point", index })}
            >
              <input
                value={point.label}
                aria-label={t("Point {0} label", [index + 1])}
                onChange={(event) =>
                  updatePoint(index, (current) => ({
                    ...current,
                    label: event.target.value
                  }))
                }
              />
              <code>{point.x}, {point.y}</code>
              <button
                type="button"
                aria-label={t("Delete {0}", [point.label])}
                onClick={() => removeAnnotation("point", index)}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </section>
      )}
      {!image.regions.length && !image.points.length && (
        <div className="image-annotations__empty">
          <Crosshair size={18} aria-hidden="true" />
          <span>{t("No regions or points")}</span>
        </div>
      )}
    </div>
  );

  const annotationCount = image.regions.length + image.points.length;
  const dialogTitleId = `${id}-annotation-dialog-title`;

  const editorDialog = editorOpen && createPortal(
    <div
      className="dialog-backdrop image-editor-backdrop"
      role="presentation"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) closeEditor();
      }}
    >
      <div
        ref={dialogRef}
        className="dialog image-editor-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialogTitleId}
      >
        <p id={rotationInstructionsId} className="visually-hidden">
          {t("Region rotation uses one-degree steps. Hold Option or Alt while dragging to disable snapping, or Shift to snap to 45-degree steps. With arrow keys, Option or Alt adjusts rotation by 0.1 degrees.")}
        </p>
        <div className="dialog__top">
          <span className="dialog__icon">
            <Maximize2 size={18} aria-hidden="true" />
          </span>
          <div>
            <h2 id={dialogTitleId}>{t("Regions & points")}</h2>
            <p>{imageSize ? `${imageSize.width} × ${imageSize.height} px` : imageFilename(image)}</p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label={t("Close image annotations")}
            onClick={closeEditor}
          >
            <X size={18} />
          </button>
        </div>

        <div className="image-editor-dialog__toolbar">
          <button
            type="button"
            className="button button--secondary"
            disabled={!imageSize}
            onClick={addRegion}
          >
            <Maximize2 size={14} />
            {t("Add region")}
          </button>
          <button
            type="button"
            className="button button--secondary"
            disabled={!imageSize}
            onClick={addPoint}
          >
            <Plus size={14} />
            {t("Add point")}
          </button>
        </div>

        <div className="image-editor-dialog__body">
          <div className="image-editor-dialog__stage">
            {annotationCanvas}
          </div>
          <aside className="image-editor-dialog__annotations">
            {annotationLists}
          </aside>
        </div>

        <div className="dialog__footer">
          <button
            type="button"
            className="button"
            onClick={closeEditor}
          >
            {t("Done")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );

  if (editorOnly) return editorDialog || null;

  return (
    <div
      className={cx(
        "image-field",
        "media-upload-drop-target",
        mediaUpload.dragging && "is-dragging"
      )}
      aria-busy={mediaUpload.uploading}
      {...mediaUpload.dropProps}
    >
      {mediaUpload.dragging && (
        <span className="media-upload-drop-hint">{t("Drop image to upload")}</span>
      )}
      <div className="image-field__stage">
        {asset ? (
          <button
            type="button"
            className="image-field__preview-button"
            aria-label={t("Edit image regions and points")}
            onClick={() => setEditorOpen(true)}
          >
            <img
              className="image-field__preview"
              src={api.resolveImageUrl(compactImageValue(image), {
                ...imageRenderingOptions(field),
                width: 640,
                height: 480,
                fit: "inside",
                collection: collectionName,
                mediaFolder: field.media_folder
              })}
              alt=""
              onLoad={(event) => {
                mediaUpload.setError("");
                setNaturalImageSize({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight
                });
              }}
              onError={() => {
                setNaturalImageSize(null);
                mediaUpload.setError("The image could not be loaded.");
              }}
            />
            {annotationCount > 0 && (
              <span className="image-field__annotation-count">
                {annotationCount}
              </span>
            )}
          </button>
        ) : (
          <button
            type="button"
            className="image-field__empty"
            aria-label={t("Upload image")}
            disabled={mediaUpload.uploading}
            onClick={() => mediaUpload.inputRef.current?.click()}
          >
            <Image size={20} aria-hidden="true" />
            <span>{t("No image uploaded")}</span>
          </button>
        )}
      </div>

      {asset && image.regions.length > 0 && (
        <label className="image-field__default-region" htmlFor={`${id}-default-region`}>
          <span>{t("Default region")}</span>
          <select
            id={`${id}-default-region`}
            aria-label={t("Default region")}
            value={defaultRegionIndex < 0 ? "" : String(defaultRegionIndex)}
            onChange={event => {
              const index = event.target.value;
              commit(next => {
                if (index === "") delete next.extra.default_region;
                else next.extra.default_region = next.regions[Number(index)].id;
              });
            }}
          >
            <option value="">{t("Full image")}</option>
            {image.regions.map((region, index) => <option key={region.id || index} value={String(index)}>{region.label}</option>)}
          </select>
        </label>
      )}
      <div className="image-field__actions">
        <button
          type="button"
          className="button button--secondary"
          disabled={mediaUpload.uploading}
          onClick={() => mediaUpload.inputRef.current?.click()}
        >
          {mediaUpload.uploading ? <Spinner small /> : <Upload size={14} />}
          {asset ? t("Replace") : t("Upload image")}
        </button>
        {asset && (
          <button
            ref={editorTriggerRef}
            type="button"
            className="button button--secondary image-field__edit"
            onClick={() => setEditorOpen(true)}
          >
            <Maximize2 size={14} />
            {t("Regions & points")}
            {annotationCount > 0 && <span>{annotationCount}</span>}
          </button>
        )}
        {asset && (
          <button
            type="button"
            className="button button--secondary"
            disabled={mediaUpload.uploading}
            onClick={() => replaceValue("")}
          >
            {t("Clear")}
          </button>
        )}
      </div>

      {asset && (
        <code className="image-field__path">
          {asset.hash}/{imageFilename(image)}
        </code>
      )}
      <input
        ref={mediaUpload.inputRef}
        id={id}
        className="visually-hidden"
        type="file"
        {...mediaUpload.inputProps}
      />
      {displayedError && (
        <small className="field-error" role="alert">{t(displayedError)}</small>
      )}
      {mediaUpload.duplicateDialog}

      {editorDialog}
    </div>
  );
}

export { AnnotatedImageField };
