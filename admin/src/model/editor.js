import {
  AlignLeft,
  Columns3,
  FileSymlink,
  FileText,
  Files,
  Image,
  Layers3,
  LayoutTemplate,
  Link2,
  Menu,
  Newspaper,
  PanelLeft,
  PanelTop,
  PanelBottom,
  Search,
  Settings2
} from "lucide-react";
import { createId, isGeneratedIdWidget } from "../../../core/id.js";
import {
  renderSlugWidgetTemplate,
  sanitizeFilenameStem
} from "../../../core/slug.js";
import { creatableTypeNames, isCreationDisabled } from "./creation.js";
import { refreshImageAnnotationIds } from "./image.js";
import {
  defaultFieldValue,
  defaultProperties,
  instantiateNode
} from "./nodeFactory.js";

const ICONS = {
  "align-left": AlignLeft,
  "columns-3": Columns3,
  "file-symlink": FileSymlink,
  "file-text": FileText,
  files: Files,
  image: Image,
  "layout-template": LayoutTemplate,
  link: Link2,
  layers: Layers3,
  menu: Menu,
  newspaper: Newspaper,
  "panel-left": PanelLeft,
  "panel-top": PanelTop,
  "panel-bottom": PanelBottom,
  search: Search,
  settings: Settings2
};
const ICON_NAMES = Object.keys(ICONS);

function iconFor(name, fallback = FileText) {
  return ICONS[name] || fallback;
}

function cx(...values) {
  return values.filter(Boolean).join(" ");
}

function collectionEntries(config) {
  return Object.entries(config?.collections ?? {}).map(([name, collection]) => ({
    ...collection,
    name
  }));
}

function typeFields(type) {
  return Object.entries(type?.fields ?? {}).map(([name, field]) => ({
    ...field,
    name
  }));
}

function typeField(type, name) {
  const field = type?.fields?.[name];
  return field ? { ...field, name } : null;
}

function placeDragOverlayRightOfCursor({
  activatorEvent,
  activeNodeRect,
  transform
}) {
  if (
    !activatorEvent ||
    !activeNodeRect ||
    !("clientX" in activatorEvent)
  ) {
    return { ...transform, x: transform.x + 18 };
  }
  const pointerOffset = activatorEvent.clientX - activeNodeRect.left;
  return { ...transform, x: transform.x + pointerOffset + 16 };
}

const DRAG_OVERLAY_MODIFIERS = [placeDragOverlayRightOfCursor];
const TREE_AUTO_SCROLL = {
  acceleration: 4,
  threshold: { x: 0.05, y: 0.05 }
};
const LAYOUT_STORAGE_KEY = "minicms:layout:v1";
const RESIZE_HANDLE_SIZE = 6;
const MIN_TREE_WIDTH = 240;
const MAX_TREE_WIDTH = 520;
const MIN_INSPECTOR_WIDTH = 260;
const MAX_INSPECTOR_WIDTH = 560;
const MIN_PREVIEW_WIDTH = 400;
const MIN_TABLE_WIDTH = 560;
const MIN_COLLECTION_TREE_HEIGHT = 160;
const MIN_CONTENT_TREE_HEIGHT = 180;
const DEFAULT_LAYOUT_PREFERENCES = {
  treeLeftWidth: 300,
  treeRightWidth: 320,
  tableRightWidth: 320,
  treeSplit: 0.42
};

function clampNumber(value, minimum, maximum) {
  return Math.min(Math.max(value, minimum), maximum);
}

function readLayoutPreferences() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(LAYOUT_STORAGE_KEY));
    return Object.fromEntries(
      Object.entries(DEFAULT_LAYOUT_PREFERENCES).map(([name, fallback]) => [
        name,
        Number.isFinite(saved?.[name]) ? saved[name] : fallback
      ])
    );
  } catch {
    return { ...DEFAULT_LAYOUT_PREFERENCES };
  }
}

function selectionRouteFromHash(config, hash = window.location.hash) {
  const hashValue = String(hash ?? "").replace(/^#/, "");
  if (!hashValue) return null;

  const segments = hashValue.split("/");
  let collectionName;
  try {
    collectionName = decodeURIComponent(segments[0]);
  } catch {
    return null;
  }
  if (
    !collectionName ||
    !Object.hasOwn(config.collections ?? {}, collectionName)
  ) {
    return null;
  }

  const collectionRoute = {
    collectionName,
    recordId: null,
    contentId: null
  };
  if (!segments[1]) return collectionRoute;

  let recordId;
  try {
    recordId = decodeURIComponent(segments[1]);
  } catch {
    return collectionRoute;
  }
  if (!recordId) return collectionRoute;

  const recordRoute = { ...collectionRoute, recordId };
  if (!segments[2] || segments.length > 3) return recordRoute;

  try {
    return {
      ...recordRoute,
      contentId: decodeURIComponent(segments[2]) || null
    };
  } catch {
    return recordRoute;
  }
}

function selectionRouteHash({ collectionName, recordId, contentId }) {
  if (!collectionName) return "";
  const segments = [collectionName];
  if (recordId) segments.push(recordId);
  if (recordId && contentId) segments.push(contentId);
  return `#${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

function selectionRouteForState(
  collectionName,
  recordId,
  selectedId,
  activeTreeSelection
) {
  return {
    collectionName,
    recordId: recordId || null,
    contentId:
      recordId && activeTreeSelection === "content" && selectedId
        ? selectedId
        : null
  };
}

function selectionIdForRecord(record, preferredContentId) {
  if (!record) return "";
  return preferredContentId && getNode(record, preferredContentId)
    ? preferredContentId
    : record.id;
}

function replaceSelectionHash(route) {
  const hash = selectionRouteHash(route);
  if (window.location.hash === hash) return;
  window.history.replaceState(
    window.history.state,
    "",
    `${window.location.pathname}${window.location.search}${hash}`
  );
}

function collectionNameFromHash(config) {
  return selectionRouteFromHash(config)?.collectionName ?? null;
}

function replaceCollectionHash(name) {
  replaceSelectionHash({ collectionName: name });
}

function fitLayoutPreferences(preferences, viewportWidth) {
  const availableTreeWidth = Math.max(
    MIN_TREE_WIDTH + MIN_INSPECTOR_WIDTH,
    viewportWidth - MIN_PREVIEW_WIDTH - RESIZE_HANDLE_SIZE * 2
  );
  let treeLeftWidth = clampNumber(
    preferences.treeLeftWidth,
    MIN_TREE_WIDTH,
    MAX_TREE_WIDTH
  );
  let treeRightWidth = clampNumber(
    preferences.treeRightWidth,
    MIN_INSPECTOR_WIDTH,
    MAX_INSPECTOR_WIDTH
  );
  if (treeLeftWidth + treeRightWidth > availableTreeWidth) {
    const adjustableWidth =
      treeLeftWidth -
      MIN_TREE_WIDTH +
      treeRightWidth -
      MIN_INSPECTOR_WIDTH;
    const fittedAdjustableWidth = Math.max(
      0,
      availableTreeWidth - MIN_TREE_WIDTH - MIN_INSPECTOR_WIDTH
    );
    const scale = adjustableWidth
      ? fittedAdjustableWidth / adjustableWidth
      : 0;
    treeLeftWidth =
      MIN_TREE_WIDTH + (treeLeftWidth - MIN_TREE_WIDTH) * scale;
    treeRightWidth =
      MIN_INSPECTOR_WIDTH +
      (treeRightWidth - MIN_INSPECTOR_WIDTH) * scale;
  }
  const tableRightWidth = clampNumber(
    preferences.tableRightWidth,
    MIN_INSPECTOR_WIDTH,
    Math.min(
      MAX_INSPECTOR_WIDTH,
      Math.max(
        MIN_INSPECTOR_WIDTH,
        viewportWidth - MIN_TABLE_WIDTH - RESIZE_HANDLE_SIZE
      )
    )
  );
  return {
    treeLeftWidth: Math.round(treeLeftWidth),
    treeRightWidth: Math.round(treeRightWidth),
    tableRightWidth: Math.round(tableRightWidth),
    treeSplit: clampNumber(preferences.treeSplit, 0.2, 0.8)
  };
}

function slugifyId(value) {
  return sanitizeFilenameStem(value, "");
}

function getNode(record, id) {
  if (!record) return null;
  if (record.id === id) return record;
  for (const children of Object.values(record.slots ?? {})) {
    for (const child of children) {
      const result = getNode(child, id);
      if (result) return result;
    }
  }
  return null;
}

function getNodePath(node, id, path = []) {
  if (!node) return [];
  const nextPath = [...path, node];
  if (node.id === id) return nextPath;
  for (const children of Object.values(node.slots ?? {})) {
    for (const child of children) {
      const result = getNodePath(child, id, nextPath);
      if (result.length) return result;
    }
  }
  return [];
}

function descendantIds(node, ids = new Set()) {
  for (const children of Object.values(node?.slots ?? {})) {
    for (const child of children) {
      ids.add(child.id);
      descendantIds(child, ids);
    }
  }
  return ids;
}

function updateNode(node, id, update) {
  if (node.id === id) return update(node);
  let changed = false;
  const slots = {};
  for (const [slotName, children] of Object.entries(node.slots ?? {})) {
    slots[slotName] = children.map((child) => {
      const next = updateNode(child, id, update);
      if (next !== child) changed = true;
      return next;
    });
  }
  return changed ? { ...node, slots } : node;
}

function collectNodeIds(node, ids = new Set()) {
  if (!node) return ids;
  ids.add(node.id);
  for (const children of Object.values(node.slots ?? {})) {
    children.forEach((child) => collectNodeIds(child, ids));
  }
  return ids;
}

function cloneContentNode(node, usedIds) {
  const clone = structuredClone(node);
  const replaceIds = (current) => {
    current.id = createId(usedIds);
    for (const children of Object.values(current.slots ?? {})) {
      children.forEach(replaceIds);
    }
  };
  replaceIds(clone);
  return clone;
}

function findLocation(node, id) {
  for (const [slotName, children] of Object.entries(node.slots ?? {})) {
    const index = children.findIndex((child) => child.id === id);
    if (index !== -1) return { parentId: node.id, slotName, index, children };
    for (const child of children) {
      const result = findLocation(child, id);
      if (result) return result;
    }
  }
  return null;
}

function selectedTopLevelContentNodes(record, selectedIds, includeRoot = false) {
  const result = [];
  const walk = (node, hasSelectedAncestor = false) => {
    const isSelected = selectedIds.has(node.id);
    const isTopLevelSelection = (includeRoot || node.id !== record.id) && isSelected;
    if (isTopLevelSelection && !hasSelectedAncestor) {
      result.push(node);
    }
    for (const children of Object.values(node.slots ?? {})) {
      children.forEach((child) =>
        walk(child, hasSelectedAncestor || isTopLevelSelection)
      );
    }
  };
  if (record) walk(record);
  return result;
}

function slotMinimumViolationAfterRemoving(record, removedIds, nodeTypes) {
  const removed = removedIds instanceof Set ? removedIds : new Set(removedIds);

  function visit(node) {
    if (!node || removed.has(node.id)) return null;
    for (const [slotName, slot] of Object.entries(
      nodeTypes[node.type]?.slots ?? {}
    )) {
      const children = (node.slots?.[slotName] ?? []).filter(
        (child) => !removed.has(child.id)
      );
      if (slot.min && children.length < slot.min) {
        return {
          parentId: node.id,
          parentType: node.type,
          slotName,
          minimum: slot.min,
          remaining: children.length
        };
      }
      for (const child of children) {
        const nested = visit(child);
        if (nested) return nested;
      }
    }
    return null;
  }

  return visit(record);
}

/**
 * The nodes a tree drag moves: the whole top-level selection when the dragged
 * node is part of a multi-selection, otherwise just the dragged node.
 */
function contentDragNodes(record, selectedIds, nodeId) {
  if (!record || !nodeId || nodeId === record.id) return [];
  if (selectedIds?.has(nodeId) && selectedIds.size > 1) {
    const nodes = selectedTopLevelContentNodes(record, selectedIds);
    if (nodes.some((node) => node.id === nodeId)) return nodes;
  }
  const node = getNode(record, nodeId);
  return node ? [node] : [];
}

function contentTreeSignature(node) {
  const slots = Object.entries(node.slots ?? {})
    .map(([name, children]) => `${name}[${children.map(contentTreeSignature).join(",")}]`)
    .join("");
  return `${node.id}{${slots}}`;
}

function contentSlotLabel(nodeTypes, parentType, slotName) {
  return nodeTypes[parentType]?.slots?.[slotName]?.label || slotName;
}

/**
 * Plans moving `nodes` (in document order) to a tree drop position. Returns
 * `{ record }` with the moved result, `{ error }` when the move would break a
 * slot rule, or null when the drop is impossible or changes nothing.
 */
function planContentMove(record, nodeTypes, nodes, drop) {
  if (!record || !nodes?.length || drop?.kind !== "content-drop") return null;
  const movingIds = new Set(nodes.map((node) => node.id));
  if (movingIds.has(record.id)) return null;
  const targetParent = getNode(record, drop.parentId);
  if (!targetParent) return null;
  for (const node of nodes) {
    if (node.id === drop.parentId || descendantIds(node).has(drop.parentId)) {
      return null;
    }
  }

  const slot = nodeTypes[targetParent.type]?.slots?.[drop.slotName];
  if (!slot) return null;
  const slotLabel = slot.label || drop.slotName;
  const rejected = nodes.find((node) => !slot.allowed_types?.includes(node.type));
  if (rejected) {
    return {
      error: `${slotLabel} does not accept ${nodeTypes[rejected.type]?.label || rejected.type}.`
    };
  }

  const children = targetParent.slots?.[drop.slotName] ?? [];
  let index =
    drop.position === "inside"
      ? children.length
      : children.findIndex((child) => child.id === drop.targetId);
  if (index === -1) return null;
  if (drop.position === "after") index += 1;
  index -= children.slice(0, index).filter((child) => movingIds.has(child.id)).length;

  const remaining = children.filter((child) => !movingIds.has(child.id));
  if (slot.max && remaining.length + nodes.length > slot.max) {
    return {
      error: `${slotLabel} allows at most ${slot.max} ${slot.max === 1 ? "item" : "items"}.`
    };
  }

  const withoutMoving = (node) =>
    node.slots
      ? {
          ...node,
          slots: Object.fromEntries(
            Object.entries(node.slots).map(([name, list]) => [
              name,
              list.filter((child) => !movingIds.has(child.id)).map(withoutMoving)
            ])
          )
        }
      : node;
  let next = updateNode(withoutMoving(record), drop.parentId, (parent) => {
    const list = [...(parent.slots?.[drop.slotName] ?? [])];
    list.splice(index, 0, ...nodes);
    return { ...parent, slots: { ...(parent.slots ?? {}), [drop.slotName]: list } };
  });
  if (contentTreeSignature(next) === contentTreeSignature(record)) return null;

  // A slot the move empties below its minimum (e.g. a grid losing its only
  // column) is refilled with its configured default children, as a freshly
  // inserted parent would get them, so the move is still possible.
  const refilled = [];
  const sourceSlots = new Map();
  for (const node of nodes) {
    const location = findLocation(record, node.id);
    if (location) sourceSlots.set(`${location.parentId}\n${location.slotName}`, location);
  }
  for (const { parentId, slotName } of sourceSlots.values()) {
    const sourceParent = getNode(next, parentId);
    const sourceSlot = nodeTypes[sourceParent?.type]?.slots?.[slotName];
    const remainingChildren = sourceParent?.slots?.[slotName] ?? [];
    if (
      !sourceSlot?.min ||
      remainingChildren.length >= sourceSlot.min ||
      !Array.isArray(sourceSlot.default) ||
      !sourceSlot.default.length
    ) {
      continue;
    }
    const usedIds = collectNodeIds(next);
    const defaults = sourceSlot.default.map((template) =>
      instantiateNode(template.type, nodeTypes, {
        properties: template.properties,
        usedIds
      })
    );
    next = updateNode(next, parentId, (parent) => ({
      ...parent,
      slots: {
        ...(parent.slots ?? {}),
        [slotName]: [...(parent.slots?.[slotName] ?? []), ...defaults]
      }
    }));
    refilled.push({
      parentId,
      slotName,
      labels: defaults.map((node) => nodeTypes[node.type]?.label || node.type)
    });
  }

  const violation = slotMinimumViolationAfterRemoving(next, new Set(), nodeTypes);
  if (violation) {
    const before = slotMinimumViolationAfterRemoving(record, new Set(), nodeTypes);
    if (
      before?.parentId !== violation.parentId ||
      before?.slotName !== violation.slotName
    ) {
      return {
        error: `${contentSlotLabel(nodeTypes, violation.parentType, violation.slotName)} requires at least ${violation.minimum} ${violation.minimum === 1 ? "item" : "items"}.`
      };
    }
  }
  return refilled.length ? { record: next, refilled } : { record: next };
}

/**
 * Why the row under the pointer offers no drop position for `nodes`, or null
 * when it offers one (or has nothing to explain). `hovered` is a node row
 * `{ nodeId }` (inside each of its slots, or before/after it) or a slot label
 * row `{ parentId, slotName }`. Reasons from slots that accept the dragged
 * types (e.g. "Columns allows at most 4 items") win over type mismatches.
 */
function contentDropHint(record, nodeTypes, nodes, hovered) {
  if (!record || !nodes?.length || !hovered) return null;
  const candidates = [];
  if (hovered.slotName) {
    candidates.push({ parentId: hovered.parentId, slotName: hovered.slotName, targetId: hovered.parentId, position: "inside" });
  } else if (hovered.nodeId) {
    const node = getNode(record, hovered.nodeId);
    if (!node) return null;
    for (const slotName of Object.keys(nodeTypes[node.type]?.slots ?? {})) {
      candidates.push({ parentId: node.id, slotName, targetId: node.id, position: "inside" });
    }
    const location = findLocation(record, node.id);
    if (location) {
      for (const position of ["before", "after"]) {
        candidates.push({ parentId: location.parentId, slotName: location.slotName, targetId: node.id, position });
      }
    }
  }
  const errors = [];
  for (const candidate of candidates) {
    const plan = planContentMove(record, nodeTypes, nodes, { kind: "content-drop", ...candidate });
    if (plan?.record) return null;
    if (!plan?.error) continue;
    const parent = getNode(record, candidate.parentId);
    const allowed = nodeTypes[parent?.type]?.slots?.[candidate.slotName]?.allowed_types ?? [];
    errors.push({ message: plan.error, accepts: nodes.every((node) => allowed.includes(node.type)) });
  }
  return (errors.find((error) => error.accepts) ?? errors[0])?.message ?? null;
}

/**
 * The selection a "combine" action can merge, or null. Combining needs at
 * least two selected nodes of one slotless type with a markdown field that are
 * consecutive siblings in the same slot.
 */
function combinableContentSelection(record, selectedIds, nodeTypes) {
  if (!record || !selectedIds || selectedIds.size < 2 || selectedIds.has(record.id)) {
    return null;
  }
  const [firstId] = selectedIds;
  const location = findLocation(record, firstId);
  if (!location) return null;
  const indexes = [];
  for (const id of selectedIds) {
    const index = location.children.findIndex((child) => child.id === id);
    if (index === -1) return null;
    indexes.push(index);
  }
  indexes.sort((a, b) => a - b);
  if (indexes.some((index, position) => position && index !== indexes[position - 1] + 1)) {
    return null;
  }

  const nodes = indexes.map((index) => location.children[index]);
  const typeName = nodes[0].type;
  if (nodes.some((node) => node.type !== typeName)) return null;
  const type = nodeTypes[typeName];
  if (!type || Object.keys(type.slots ?? {}).length) return null;
  if (nodes.some((node) => Object.values(node.slots ?? {}).some((list) => list?.length))) {
    return null;
  }
  const markdownFields = typeFields(type)
    .filter((field) => field.widget === "markdown")
    .map((field) => field.name);
  if (!markdownFields.length) return null;

  return {
    parentId: location.parentId,
    slotName: location.slotName,
    nodes,
    markdownFields,
    label: type.label || typeName
  };
}

/**
 * Merges a combinable selection into its first node: markdown fields are
 * joined with a blank line, every other property keeps the first node's value,
 * and the remaining nodes are removed.
 */
function combineContentNodes(record, selection) {
  if (!record || !selection?.nodes?.length) return record;
  const [first, ...rest] = selection.nodes;
  const removed = new Set(rest.map((node) => node.id));
  const properties = { ...first.properties };
  for (const field of selection.markdownFields) {
    properties[field] = selection.nodes
      .map((node) => node.properties?.[field])
      .filter((value) => typeof value === "string" && value.trim())
      .map((value) => value.trim())
      .join("\n\n");
  }
  return updateNode(record, selection.parentId, (parent) => ({
    ...parent,
    slots: {
      ...parent.slots,
      [selection.slotName]: parent.slots[selection.slotName]
        .filter((child) => !removed.has(child.id))
        .map((child) => (child.id === first.id ? { ...child, properties } : child))
    }
  }));
}

function slotMaximumViolationAfterDuplicating(record, nodes, nodeTypes) {
  const additions = new Map();
  for (const node of nodes ?? []) {
    const location = findLocation(record, node.id);
    if (!location) continue;
    const key = `${location.parentId}\u0000${location.slotName}`;
    const entry = additions.get(key) ?? {
      parentId: location.parentId,
      slotName: location.slotName,
      count: 0,
      current: location.children.length
    };
    entry.count += 1;
    additions.set(key, entry);
  }
  for (const entry of additions.values()) {
    const parent = getNode(record, entry.parentId);
    const slot = nodeTypes[parent?.type]?.slots?.[entry.slotName];
    if (slot?.max && entry.current + entry.count > slot.max) {
      return {
        ...entry,
        parentType: parent.type,
        maximum: slot.max
      };
    }
  }
  return null;
}

function selectedContentSlotTarget(record, nodeTypes, selectedSlot) {
  if (
    !selectedSlot ||
    typeof selectedSlot.parentId !== "string" ||
    typeof selectedSlot.slotName !== "string"
  ) {
    return null;
  }
  const parent = getNode(record, selectedSlot.parentId);
  const configuredSlots = nodeTypes?.[parent?.type]?.slots ?? {};
  if (!parent || !Object.hasOwn(configuredSlots, selectedSlot.slotName)) {
    return null;
  }
  const slot = configuredSlots[selectedSlot.slotName];
  return {
    parent,
    slot,
    parentId: parent.id,
    slotName: selectedSlot.slotName,
    children: Array.isArray(parent.slots?.[selectedSlot.slotName])
      ? parent.slots[selectedSlot.slotName]
      : []
  };
}

function contentPasteTarget(record, selectedId, nodes, nodeTypes, selectedSlot) {
  if (!nodes?.length) return null;
  const explicitSlot = selectedContentSlotTarget(
    record,
    nodeTypes,
    selectedSlot
  );
  const types = nodes.map((node) => node.type);
  const fits = (slot, childCount) =>
    types.every((type) => slot?.allowed_types?.includes(type)) &&
    (!slot.max || childCount + nodes.length <= slot.max);
  if (selectedSlot) {
    if (!explicitSlot || !fits(explicitSlot.slot, explicitSlot.children.length)) {
      return null;
    }
    return {
      parentId: explicitSlot.parentId,
      slotName: explicitSlot.slotName,
      index: explicitSlot.children.length
    };
  }

  const selected = getNode(record, selectedId);
  if (!selected || !nodes.length) return null;
  const location =
    selected.id === record.id ? null : findLocation(record, selected.id);

  if (location) {
    const parent = getNode(record, location.parentId);
    const slot = nodeTypes[parent?.type]?.slots?.[location.slotName];
    if (fits(slot, location.children.length)) {
      return {
        parentId: location.parentId,
        slotName: location.slotName,
        index: location.index + 1
      };
    }
  }

  for (const [slotName, slot] of Object.entries(
    nodeTypes[selected.type]?.slots ?? {}
  )) {
    const children = selected.slots?.[slotName] ?? [];
    if (fits(slot, children.length)) {
      return { parentId: selected.id, slotName, index: children.length };
    }
  }
  return null;
}

function collectionHierarchyValue(record, collection, fieldName, fallback) {
  const configuredField = collection.hierarchy?.[fieldName];
  if (!configuredField) return fallback;
  return record.properties?.[configuredField] ?? record[configuredField] ?? fallback;
}

function uniqueCopyName(sourceName, usedNames, suffix = "copy") {
  const baseId = `${sourceName}-${suffix}`;
  let candidate = baseId;
  let counter = 2;
  while (usedNames.has(candidate)) {
    candidate = `${baseId}-${counter}`;
    counter += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

// A duplicated or pasted record is a new record: each `slug` widget field is
// derived again from its template (e.g. "Wohnung duplicate" ->
// "wohnung-duplicate") and numbered when that value is already used in the
// collection (`usedByField` maps field name -> Set and grows as values are
// assigned, so one batch never repeats a value).
function assignDuplicateSlugWidgetValues(record, type, usedByField) {
  for (const [fieldName, field] of Object.entries(type?.fields ?? {})) {
    if (field?.widget !== "slug") continue;
    const used = usedByField.get(fieldName) ?? new Set();
    usedByField.set(fieldName, used);
    const current = String(record.properties?.[fieldName] ?? "");
    const base =
      renderSlugWidgetTemplate(field.template, record.properties ?? {}) || current;
    if (!base) continue;
    let candidate = base;
    for (let counter = 2; used.has(candidate); counter += 1) {
      candidate = `${base}-${counter}`;
    }
    used.add(candidate);
    record.properties = { ...(record.properties ?? {}), [fieldName]: candidate };
  }
  return record;
}

function collectionCopyContext(records, collection, items, focusedId) {
  if (!records?.length || !collection) return null;
  const copiedHierarchyIds = new Set(
    records.map((copiedRecord) =>
      collectionHierarchyValue(
        copiedRecord,
        collection,
        "id_field",
        copiedRecord.id
      )
    )
  );
  const rootRecords = records.filter((copiedRecord) => {
    const parent = collectionHierarchyValue(
      copiedRecord,
      collection,
      "parent_field",
      copiedRecord.parent ?? null
    );
    return !copiedHierarchyIds.has(parent);
  });
  const focusedItem = items.find((item) => item.id === focusedId);
  const parent = focusedItem?.parent ?? null;
  const rootTypes =
    parent === null
      ? collection.allowed_types ?? [collection.node_type]
      : collection.hierarchy?.allowed_child_types ?? [];
  const nestedTypes = collection.hierarchy?.allowed_child_types ?? [];
  const nestedRecords = records.filter(
    (copiedRecord) => !rootRecords.includes(copiedRecord)
  );
  if (
    !rootRecords.length ||
    !rootRecords.every((copiedRecord) => rootTypes.includes(copiedRecord.type)) ||
    (nestedRecords.length &&
      (!collection.hierarchy?.enabled ||
        !nestedRecords.every((copiedRecord) =>
          nestedTypes.includes(copiedRecord.type)
        )))
  ) {
    return null;
  }
  return { parent, focusedItem, rootRecords };
}

function optionValue(option) {
  return typeof option === "object" ? option.value : option;
}

function isSaveShortcut(event) {
  return (
    String(event?.key).toLocaleLowerCase() === "s" &&
    Boolean(event?.metaKey || event?.ctrlKey) &&
    !event?.altKey &&
    !event?.shiftKey
  );
}

function isDiscardShortcut(event) {
  return (
    String(event?.key).toLocaleLowerCase() === "d" &&
    Boolean(event?.metaKey || event?.ctrlKey) &&
    !event?.altKey && !event?.shiftKey
  );
}

// Inspector-only preview: summaries are not complete, saveable records.
function inspectorRecordFromSummary(summary) {
  if (!summary) return null;
  return {
    id: summary.id,
    type: summary.type,
    properties: structuredClone(summary.properties ?? {}),
    slots: {}
  };
}

function nextListSelection(items, selectedId, direction) {
  if (!items.length) return null;
  const index = items.findIndex((item) => item.id === selectedId);
  if (index < 0) return (direction < 0 ? items.at(-1) : items[0]).id;
  const next = items[index + direction];
  return next?.id ?? null;
}

function isInspectorFocusShortcut(event) {
  return (
    (
      event?.code === "KeyF" ||
      String(event?.key).toLocaleLowerCase() === "f"
    ) &&
    Boolean(event?.metaKey) &&
    Boolean(event?.ctrlKey) &&
    Boolean(event?.altKey) &&
    Boolean(event?.shiftKey)
  );
}

function referenceItemsForField(items, field) {
  const allowedTypes = field?.allowed_types;
  if (!allowedTypes?.length) return items;
  return items.filter((item) => allowedTypes.includes(item.type));
}

function refreshGeneratedIdFields(node, nodeTypes) {
  const type = nodeTypes[node.type];
  for (const field of typeFields(type)) {
    if (isGeneratedIdWidget(field.widget)) {
      node.properties = { ...(node.properties ?? {}), [field.name]: createId() };
    } else if (
      field.widget === "image" &&
      Object.hasOwn(node.properties ?? {}, field.name)
    ) {
      node.properties = {
        ...(node.properties ?? {}),
        [field.name]: refreshImageAnnotationIds(node.properties?.[field.name])
      };
    }
  }
  for (const children of Object.values(node.slots ?? {})) {
    children.forEach((child) => refreshGeneratedIdFields(child, nodeTypes));
  }
}

function buildHierarchy(items) {
  const hierarchyIds = new Set(items.map((item) => item.hierarchy_id || item.id));
  const children = new Map();
  for (const item of items) {
    const parent = item.parent && hierarchyIds.has(item.parent) ? item.parent : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(item);
  }
  for (const list of children.values()) {
    list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
  }
  return children;
}

function collectionInsertionModes(collection, items, record, nodeTypes = {}) {
  const selectedItem = items.find((item) => item.id === record?.id);
  // A disabled collection offers nothing; disabled types are left out.
  const offered = (types) =>
    isCreationDisabled(collection) ? [] : creatableTypeNames(types, nodeTypes);
  const rootTypes = offered(collection.allowed_types ?? [collection.node_type]);
  const childTypes = offered(
    collection.hierarchy?.allowed_child_types ??
      collection.allowed_types ?? [collection.node_type]
  );
  const siblingParent = selectedItem?.parent ?? null;
  const siblingOrder = selectedItem?.order ?? 0;
  const siblings = selectedItem
    ? items
        .filter((item) => (item.parent ?? null) === siblingParent)
        .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title))
    : [];
  const siblingIndex = siblings.findIndex((item) => item.id === selectedItem?.id);
  const previousSibling = siblingIndex > 0 ? siblings[siblingIndex - 1] : null;
  const nextSibling =
    siblingIndex !== -1 && siblingIndex < siblings.length - 1
      ? siblings[siblingIndex + 1]
      : null;
  const beforeOrder = previousSibling
    ? ((previousSibling.order ?? 0) + siblingOrder) / 2
    : siblingOrder - 1;
  const afterOrder = nextSibling
    ? (siblingOrder + (nextSibling.order ?? siblingOrder + 1)) / 2
    : siblingOrder + 1;
  const rootOrder = items.reduce((maximum, item) => Math.max(maximum, item.order ?? 0), -1) + 1;
  const children = selectedItem
    ? items.filter((item) => item.parent === (selectedItem.hierarchy_id || selectedItem.id))
    : [];
  const childOrder =
    children.reduce((maximum, item) => Math.max(maximum, item.order ?? 0), -1) + 1;

  const choices = (types, target) =>
    types.map((typeName) => ({
      key: `${target.mode}:${typeName}`,
      typeName,
      ...target
    }));

  return [
    {
      id: "before",
      label: "Before",
      choices: selectedItem
        ? choices(rootTypes, {
            mode: "before",
            parent: siblingParent,
            order: beforeOrder
          })
        : []
    },
    {
      id: "inside",
      label: "Inside",
      choices:
        selectedItem && collection.hierarchy?.enabled
          ? choices(childTypes, {
              mode: "inside",
              parent: selectedItem.hierarchy_id || selectedItem.id,
              order: childOrder
            })
          : !selectedItem
            ? choices(rootTypes, { mode: "inside", parent: null, order: rootOrder })
            : []
    },
    {
      id: "after",
      label: "After",
      choices: selectedItem
        ? choices(rootTypes, {
            mode: "after",
            parent: siblingParent,
            order: afterOrder
          })
        : []
    }
  ];
}

function contentInsertionModes(record, selectedId, nodeTypes, selectedSlot) {
  const explicitSlot = selectedContentSlotTarget(
    record,
    nodeTypes,
    selectedSlot
  );
  if (selectedSlot) {
    const insideChoices =
      explicitSlot &&
      (!explicitSlot.slot.max ||
        explicitSlot.children.length < explicitSlot.slot.max)
        ? creatableTypeNames(explicitSlot.slot.allowed_types, nodeTypes).map((typeName) => ({
            key: `inside:${explicitSlot.parentId}:${explicitSlot.slotName}:${typeName}`,
            typeName,
            mode: "inside",
            parentId: explicitSlot.parentId,
            slotName: explicitSlot.slotName,
            slotLabel: explicitSlot.slot.label || explicitSlot.slotName,
            index: explicitSlot.children.length
          }))
        : [];
    return [
      { id: "before", label: "Before", choices: [] },
      { id: "inside", label: "Inside", choices: insideChoices },
      { id: "after", label: "After", choices: [] }
    ];
  }

  const selected = getNode(record, selectedId);
  if (!selected) {
    return ["before", "inside", "after"].map((id) => ({
      id,
      label: id[0].toUpperCase() + id.slice(1),
      choices: []
    }));
  }

  const selectedType = nodeTypes[selected.type];
  const location = selected.id === record.id ? null : findLocation(record, selected.id);
  const parent = location ? getNode(record, location.parentId) : null;
  const parentSlot = parent ? nodeTypes[parent.type]?.slots?.[location.slotName] : null;
  const siblingCapacity =
    location && parentSlot && (!parentSlot.max || location.children.length < parentSlot.max);

  const siblingChoices = (mode, index) =>
    siblingCapacity
      ? creatableTypeNames(parentSlot.allowed_types, nodeTypes).map((typeName) => ({
          key: `${mode}:${location.parentId}:${location.slotName}:${typeName}`,
          typeName,
          mode,
          parentId: location.parentId,
          slotName: location.slotName,
          slotLabel: parentSlot.label || location.slotName,
          index
        }))
      : [];

  const insideChoices = Object.entries(selectedType?.slots ?? {}).flatMap(
    ([slotName, slot]) => {
      const children = selected.slots?.[slotName] ?? [];
      if (slot.max && children.length >= slot.max) return [];
      return creatableTypeNames(slot.allowed_types, nodeTypes).map((typeName) => ({
        key: `inside:${selected.id}:${slotName}:${typeName}`,
        typeName,
        mode: "inside",
        parentId: selected.id,
        slotName,
        slotLabel: slot.label || slotName,
        index: children.length
      }));
    }
  );

  return [
    {
      id: "before",
      label: "Before",
      choices: location ? siblingChoices("before", location.index) : []
    },
    { id: "inside", label: "Inside", choices: insideChoices },
    {
      id: "after",
      label: "After",
      choices: location ? siblingChoices("after", location.index + 1) : []
    }
  ];
}

function contentTreeSlotPresentation(node, type) {
  const slotNames = [
    ...new Set([
      ...Object.keys(type?.slots ?? {}),
      ...Object.keys(node?.slots ?? {})
    ])
  ];
  const entries = slotNames.map((slotName) => [
    slotName,
    Array.isArray(node?.slots?.[slotName]) ? node.slots[slotName] : []
  ]);
  // Every declared slot shows its label, even when a node has only one, so
  // editors always see where children live and can target empty slots.
  const showLabels = entries.length > 0;

  return {
    entries,
    expandable: entries.length > 0,
    showLabels
  };
}

export {
  DRAG_OVERLAY_MODIFIERS,
  ICON_NAMES,
  TREE_AUTO_SCROLL,
  LAYOUT_STORAGE_KEY,
  RESIZE_HANDLE_SIZE,
  MIN_TREE_WIDTH,
  MAX_TREE_WIDTH,
  MIN_INSPECTOR_WIDTH,
  MAX_INSPECTOR_WIDTH,
  MIN_PREVIEW_WIDTH,
  MIN_TABLE_WIDTH,
  MIN_COLLECTION_TREE_HEIGHT,
  MIN_CONTENT_TREE_HEIGHT,
  DEFAULT_LAYOUT_PREFERENCES,
  buildHierarchy,
  clampNumber,
  cloneContentNode,
  collectNodeIds,
  assignDuplicateSlugWidgetValues,
  collectionCopyContext,
  collectionEntries,
  collectionHierarchyValue,
  collectionInsertionModes,
  collectionNameFromHash,
  combinableContentSelection,
  combineContentNodes,
  contentDragNodes,
  contentDropHint,
  contentInsertionModes,
  contentPasteTarget,
  contentTreeSlotPresentation,
  cx,
  defaultFieldValue,
  defaultProperties,
  descendantIds,
  findLocation,
  fitLayoutPreferences,
  getNode,
  getNodePath,
  iconFor,
  isInspectorFocusShortcut,
  isSaveShortcut,
  isDiscardShortcut,
  nextListSelection,
  inspectorRecordFromSummary,
  instantiateNode,
  planContentMove,
  optionValue,
  readLayoutPreferences,
  referenceItemsForField,
  refreshGeneratedIdFields,
  replaceCollectionHash,
  replaceSelectionHash,
  selectionIdForRecord,
  selectionRouteFromHash,
  selectionRouteForState,
  slotMinimumViolationAfterRemoving,
  slotMaximumViolationAfterDuplicating,
  selectionRouteHash,
  selectedContentSlotTarget,
  selectedTopLevelContentNodes,
  slugifyId,
  typeField,
  typeFields,
  uniqueCopyName,
  updateNode
};
