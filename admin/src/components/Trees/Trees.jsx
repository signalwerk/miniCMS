import { t } from "../../i18n/messages.js";
import {
  FileText,
  Layers3,
  X
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import "./Trees.scss";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors
} from "@dnd-kit/core";
import {
  DRAG_OVERLAY_MODIFIERS,
  TREE_AUTO_SCROLL,
  buildHierarchy,
  contentDragNodes,
  contentDropHint,
  contentTreeSlotPresentation,
  cx,
  descendantIds,
  iconFor,
  planContentMove
} from "../../model/editor.js";
import {
  TreeDisclosure,
  TreeRowButton,
  useTreeNavigation
} from "./treeInteraction.jsx";
import { EmptyState } from "../Common/Common.jsx";

function HiddenBadge({ label = t("Hidden") }) {
  return (
    <span className="tree-row__hidden-badge" role="img" aria-label={label}>
      <X size={9} strokeWidth={2.4} aria-hidden="true" />
    </span>
  );
}

function TreeDropLine({ id, data, enabled, visible, depth }) {
  const { isOver, setNodeRef } = useDroppable({
    id,
    data,
    disabled: !enabled
  });
  return (
    <div
      className={cx(
        "tree-drop-anchor",
        visible && "is-visible",
        isOver && enabled && "is-over"
      )}
      style={{ "--depth": depth }}
      aria-hidden="true"
    >
      <div ref={setNodeRef} className="tree-drop-target">
        <span />
      </div>
    </div>
  );
}

function DragPreview({ drag, hint = "" }) {
  if (!drag) return null;
  const Icon = iconFor(drag.icon, drag.kind === "collection" ? FileText : Layers3);
  return (
    <div className={cx("tree-drag-preview", hint && "tree-drag-preview--blocked")}>
      <span className={cx("node-icon", `node-icon--${drag.nodeKind || "content"}`)}>
        <Icon size={14} />
      </span>
      <span>
        <small>{t("Moving")}</small>
        <strong>{drag.label}</strong>
        {hint && <em role="status">{hint}</em>}
      </span>
    </div>
  );
}

function CollectionTreeRow({
  item,
  type,
  depth,
  childrenCount,
  isExpanded,
  selected,
  focused,
  tabbable,
  dragEnabled,
  insideDrop,
  onSelect,
  onToggle
}) {
  const Icon = iconFor(type?.icon, FileText);
  const {
    attributes,
    isDragging,
    listeners,
    setNodeRef: setDraggableNodeRef
  } = useDraggable({
    id: `collection-node:${item.id}`,
    data: {
      kind: "collection",
      item,
      label: item.title,
      icon: type?.icon,
      nodeKind: type?.kind || "document"
    },
    disabled: !dragEnabled
  });
  const { isOver: isInsideDropOver, setNodeRef: setInsideDropRef } = useDroppable({
    id: `collection-inside:${item.id}`,
    data: insideDrop ?? {},
    disabled: !insideDrop
  });
  return (
    <TreeRowButton
      id={item.id}
      className={cx(
        item.hidden && "tree-row--hidden",
        dragEnabled && "tree-row--draggable",
        insideDrop && "tree-row--drop-available",
        insideDrop && isInsideDropOver && "tree-row--drop-inside",
        isDragging && "tree-row--dragging"
      )}
      depth={depth}
      selected={selected}
      focused={focused}
      tabbable={tabbable}
      dragRef={setDraggableNodeRef}
      dragAttributes={attributes}
      dragListeners={listeners}
      onSelect={onSelect}
    >
      <span ref={setInsideDropRef} className="tree-row__inside-drop-target" />
      <TreeDisclosure
        id={item.id}
        expandable={Boolean(childrenCount)}
        expanded={isExpanded}
        onToggle={onToggle}
      />
      <span className="tree-row__type-icon">
        <Icon size={15} strokeWidth={1.7} />
        {item.hidden && (
          <HiddenBadge label={t("{0} hidden", [type?.label || t("Item")])} />
        )}
      </span>
      <span className="tree-row__label">{item.title}</span>
    </TreeRowButton>
  );
}

function CollectionTree({
  items,
  collection,
  nodeTypes = {},
  selectedIds,
  selectionAnchor,
  focusId = "",
  onSelectionChange,
  expanded,
  onExpansionChange,
  onDeleteSelection = null,
  onMove,
  dragEnabled,
  search
}) {
  const hierarchy = useMemo(() => buildHierarchy(items), [items]);
  const [activeDrag, setActiveDrag] = useState(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );
  const normalizedSearch = search.trim().toLowerCase();

  const visibleIds = useMemo(() => {
    if (!normalizedSearch) return null;
    const itemsByHierarchyId = new Map(
      items.map((item) => [item.hierarchy_id || item.id, item])
    );
    const matching = new Set(
      items
        .filter(
          (item) =>
            item.title.toLowerCase().includes(normalizedSearch) ||
            item.id.toLowerCase().includes(normalizedSearch)
        )
        .map((item) => item.id)
    );
    let changed = true;
    while (changed) {
      changed = false;
      for (const item of items) {
        const parentItem = item.parent ? itemsByHierarchyId.get(item.parent) : null;
        if (matching.has(item.id) && parentItem && !matching.has(parentItem.id)) {
          matching.add(parentItem.id);
          changed = true;
        }
      }
    }
    return matching;
  }, [items, normalizedSearch]);

  const orderedIds = useMemo(() => {
    const result = [];
    const walk = (parent = null) => {
      const branch = (hierarchy.get(parent) ?? []).filter(
        (item) => !visibleIds || visibleIds.has(item.id)
      );
      for (const item of branch) {
        result.push(item.id);
        if (normalizedSearch || expanded.has(item.id)) {
          walk(item.hierarchy_id || item.id);
        }
      }
    };
    walk();
    return result;
  }, [expanded, hierarchy, normalizedSearch, visibleIds]);

  // Hierarchy lookups for the shared tree navigation: rows are item ids,
  // children come from the (search-filtered) hierarchy.
  const { itemById, parentOf } = useMemo(() => {
    const byId = new Map(items.map((item) => [item.id, item]));
    const byHierarchyId = new Map(
      items.map((item) => [item.hierarchy_id || item.id, item])
    );
    const parents = new Map();
    for (const item of items) {
      const parentItem = item.parent ? byHierarchyId.get(item.parent) : null;
      if (parentItem) parents.set(item.id, parentItem.id);
    }
    return { itemById: byId, parentOf: parents };
  }, [items]);
  const childIdsOf = (id) => {
    const item = itemById.get(id);
    if (!item) return [];
    return (hierarchy.get(item.hierarchy_id || item.id) ?? [])
      .filter((child) => !visibleIds || visibleIds.has(child.id))
      .map((child) => child.id);
  };
  const descendantIdsOf = (id) => {
    const result = new Set();
    const visit = (itemId) => {
      const item = itemById.get(itemId);
      for (const child of hierarchy.get(item?.hierarchy_id || itemId) ?? []) {
        if (result.has(child.id)) continue;
        result.add(child.id);
        visit(child.id);
      }
    };
    visit(id);
    return result;
  };
  const {
    treeRef,
    visibleFocusId,
    selectItem,
    toggleNode,
    handleKeyDown
  } = useTreeNavigation({
    orderedIds,
    parentOf,
    childIdsOf,
    descendantIdsOf,
    isExpandable: (id) => childIdsOf(id).length > 0,
    isExpanded: (id) => Boolean(normalizedSearch) || expanded.has(id),
    // While searching every match is shown expanded; Right/Left only move.
    expansionLocked: Boolean(normalizedSearch),
    selectedIds,
    anchorId: selectionAnchor,
    focusId,
    disabled: Boolean(activeDrag),
    onSelectionChange,
    onExpansionChange: (ids, expand) => onExpansionChange?.(ids, expand),
    onDeleteSelection
  });

  function canDropAt(parent, targetId, position) {
    const draggedItem = activeDrag?.item;
    if (!draggedItem) return false;
    const rootTypes = collection.allowed_types ?? [collection.node_type];
    const childTypes = collection.hierarchy?.allowed_child_types ?? rootTypes;
    if (parent === null) {
      if (!rootTypes.includes(draggedItem.type)) return false;
    } else {
      if (!collection.hierarchy?.enabled || !childTypes.includes(draggedItem.type)) {
        return false;
      }
    }

    const draggedHierarchyId = draggedItem.hierarchy_id || draggedItem.id;
    let ancestor = parent;
    while (ancestor) {
      if (ancestor === draggedHierarchyId) return false;
      ancestor =
        items.find((item) => (item.hierarchy_id || item.id) === ancestor)?.parent ?? null;
    }
    if (targetId === draggedItem.id) return false;
    if (position === "inside") {
      const children = hierarchy.get(parent) ?? [];
      const isAlreadyLast =
        (draggedItem.parent ?? null) === parent &&
        children.at(-1)?.id === draggedItem.id;
      return !isAlreadyLast;
    }
    if ((draggedItem.parent ?? null) === (parent ?? null)) {
      const siblings = (hierarchy.get(parent) ?? []).filter(
        (item) => !visibleIds || visibleIds.has(item.id)
      );
      const sourceIndex = siblings.findIndex((item) => item.id === draggedItem.id);
      let targetIndex = siblings.findIndex((item) => item.id === targetId);
      if (position === "after") targetIndex += 1;
      if (sourceIndex !== -1 && sourceIndex < targetIndex) targetIndex -= 1;
      if (sourceIndex === targetIndex) return false;
    }
    return true;
  }

  function renderBranch(parent = null, depth = 0) {
    const branch = (hierarchy.get(parent) ?? []).filter(
      (item) => !visibleIds || visibleIds.has(item.id)
    );
    return branch.map((item, index) => {
      const children = hierarchy.get(item.hierarchy_id || item.id) ?? [];
      const isExpanded = normalizedSearch || expanded.has(item.id);
      const dropBase = `${parent || "root"}:${item.id}`;
      const insideParent = item.hierarchy_id || item.id;
      const insideDropEnabled = canDropAt(insideParent, item.id, "inside");
      return (
        <div key={item.id} className="tree-dnd-branch">
          <TreeDropLine
            id={`collection-drop:${dropBase}:before`}
            data={{ kind: "collection-drop", parent, targetId: item.id, position: "before" }}
            enabled={canDropAt(parent, item.id, "before")}
            visible={Boolean(activeDrag) && canDropAt(parent, item.id, "before")}
            depth={depth}
          />
          <CollectionTreeRow
            item={item}
            type={nodeTypes[item.type] ?? nodeTypes[collection.node_type]}
            depth={depth}
            childrenCount={children.length}
            isExpanded={isExpanded}
            selected={selectedIds.has(item.id)}
            focused={visibleFocusId === item.id}
            tabbable={
              visibleFocusId ? visibleFocusId === item.id : orderedIds[0] === item.id
            }
            dragEnabled={dragEnabled}
            insideDrop={
              insideDropEnabled
                ? {
                    kind: "collection-drop",
                    parent: insideParent,
                    targetId: item.id,
                    position: "inside"
                  }
                : null
            }
            onSelect={selectItem}
            onToggle={toggleNode}
          />
          {children.length > 0 &&
            isExpanded &&
            renderBranch(item.hierarchy_id || item.id, depth + 1)}
          {index === branch.length - 1 && (
            <TreeDropLine
              id={`collection-drop:${dropBase}:after`}
              data={{ kind: "collection-drop", parent, targetId: item.id, position: "after" }}
              enabled={canDropAt(parent, item.id, "after")}
              visible={Boolean(activeDrag) && canDropAt(parent, item.id, "after")}
              depth={depth}
            />
          )}
        </div>
      );
    });
  }

  if (!items.length) {
    return <EmptyState title={t("No content yet")}>{t("Create the first item in this collection.")}</EmptyState>;
  }

  return (
    <DndContext
      sensors={sensors}
      autoScroll={TREE_AUTO_SCROLL}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setActiveDrag(active.data.current)}
      onDragCancel={() => setActiveDrag(null)}
      onDragEnd={({ active, over }) => {
        const drag = active.data.current;
        const drop = over?.data.current;
        setActiveDrag(null);
        if (drag && drop) onMove(drag, drop);
      }}
    >
      <div ref={treeRef} className="tree collection-tree" onKeyDown={handleKeyDown}>
        {renderBranch()}
      </div>
      <DragOverlay dropAnimation={null} modifiers={DRAG_OVERLAY_MODIFIERS}>
        <DragPreview drag={activeDrag} />
      </DragOverlay>
    </DndContext>
  );
}

function ContentNodeRow({
  node,
  type,
  label,
  depth,
  isRoot,
  hasChildren,
  isExpanded,
  selected,
  focused,
  tabbable,
  source,
  dragEnabled,
  insideDrop,
  onSelect,
  onToggle
}) {
  const Icon = iconFor(type.icon, isRoot ? FileText : Layers3);
  const {
    attributes,
    isDragging,
    listeners,
    setNodeRef: setDraggableNodeRef
  } = useDraggable({
    id: `content-node:${node.id}`,
    data: {
      kind: "content",
      nodeId: node.id,
      type: node.type,
      label,
      icon: type.icon,
      nodeKind: type.kind,
      source,
      descendantIds: [...descendantIds(node)]
    },
    disabled: isRoot || !dragEnabled
  });
  const { isOver: isInsideDropOver, setNodeRef: setInsideDropRef } = useDroppable({
    id: `content-inside:${node.id}`,
    data: insideDrop ?? {},
    disabled: !insideDrop
  });
  return (
    <TreeRowButton
      id={node.id}
      className={cx(
        "tree-row--content",
        node.properties?.hidden && "tree-row--hidden",
        !isRoot && dragEnabled && "tree-row--draggable",
        insideDrop && "tree-row--drop-available",
        insideDrop && isInsideDropOver && "tree-row--drop-inside",
        isDragging && "tree-row--dragging"
      )}
      depth={depth}
      selected={selected}
      focused={focused}
      tabbable={tabbable}
      dragRef={setDraggableNodeRef}
      dragAttributes={attributes}
      dragListeners={listeners}
      onSelect={onSelect}
    >
      <span ref={setInsideDropRef} className="tree-row__inside-drop-target" />
      <TreeDisclosure
        id={node.id}
        expandable={hasChildren}
        expanded={isExpanded}
        onToggle={onToggle}
      />
      <span className={cx("node-icon", `node-icon--${type.kind || "content"}`)}>
        <Icon size={14} strokeWidth={1.8} />
        {node.properties?.hidden && <HiddenBadge />}
      </span>
      <span className="tree-row__label">{label}</span>
    </TreeRowButton>
  );
}

function ContentSlotRow({
  parentId,
  parentLabel,
  slotName,
  slotLabel,
  depth,
  selected,
  dropEnabled,
  onSelect
}) {
  const drop = {
    kind: "content-drop",
    parentId,
    slotName,
    targetId: parentId,
    position: "inside"
  };
  const { isOver, setNodeRef } = useDroppable({
    id: `content-slot:${parentId}:${slotName}`,
    data: drop,
    disabled: !dropEnabled
  });

  return (
    <button
      ref={setNodeRef}
      type="button"
      className={cx(
        "slot-label",
        selected && "slot-label--selected",
        dropEnabled && "slot-label--drop-available",
        dropEnabled && isOver && "slot-label--drop-inside"
      )}
      style={{ "--depth": depth }}
      data-tree-slot-parent={parentId}
      data-tree-slot-name={slotName}
      aria-label={t("{0} slot in {1}", [slotLabel, parentLabel])}
      aria-pressed={selected}
      onClick={(event) => {
        event.stopPropagation();
        onSelect({ parentId, slotName });
      }}
    >
      {slotLabel}
    </button>
  );
}

function ContentTree({
  record,
  nodeTypes,
  selectedIds,
  selectedSlot,
  selectionAnchor,
  focusId = "",
  onSelectionChange,
  onSlotSelectionChange,
  expanded,
  onExpansionChange,
  onDeleteSelection,
  onMove,
  dragEnabled
}) {
  const [activeDrag, setActiveDrag] = useState(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );
  // Every visible row, in display order, as one continuous list; plus each
  // node's parent for Left/Right navigation.
  const { orderedIds, parentOf, nodeById } = useMemo(() => {
    const result = [];
    const parents = new Map();
    const nodes = new Map();
    const index = (node, parentId) => {
      nodes.set(node.id, node);
      if (parentId) parents.set(node.id, parentId);
      for (const children of Object.values(node.slots ?? {})) {
        children.forEach((child) => index(child, node.id));
      }
    };
    const walk = (node) => {
      result.push(node.id);
      if (!expanded.has(node.id)) return;
      for (const children of Object.values(node.slots ?? {})) {
        children.forEach(walk);
      }
    };
    if (record) {
      index(record, "");
      walk(record);
    }
    return { orderedIds: result, parentOf: parents, nodeById: nodes };
  }, [expanded, record]);
  const isContentExpandable = (id) => {
    const node = nodeById.get(id);
    return Boolean(node) &&
      contentTreeSlotPresentation(node, nodeTypes[node.type] ?? {}).expandable;
  };
  const {
    treeRef,
    visibleFocusId,
    selectItem,
    toggleNode,
    handleKeyDown: handleTreeKeyDown
  } = useTreeNavigation({
    orderedIds,
    parentOf,
    childIdsOf: (id) =>
      Object.values(nodeById.get(id)?.slots ?? {}).flat().map((child) => child.id),
    descendantIdsOf: (id) => {
      const node = nodeById.get(id);
      return node ? descendantIds(node) : new Set();
    },
    isExpandable: isContentExpandable,
    isExpanded: (id) => expanded.has(id),
    selectedIds,
    anchorId: selectionAnchor,
    focusId,
    disabled: Boolean(activeDrag),
    onSelectionChange,
    onExpansionChange: (ids, expand) => onExpansionChange?.(ids, expand),
    onDeleteSelection
  });

  // A multi-selection drag moves every selected top-level node, so a drop
  // position is only offered when the whole set fits there.
  const dragNodes = useMemo(
    () => (activeDrag ? contentDragNodes(record, selectedIds, activeDrag.nodeId) : []),
    [activeDrag, record, selectedIds]
  );

  // While a pointer drag hovers a row that offers no drop position, the drag
  // preview says why (e.g. "Columns allows at most 4 items").
  const [dragHint, setDragHint] = useState("");
  const hoveredKeyRef = useRef("");
  function updateDragHint({ activatorEvent, delta }) {
    if (!activatorEvent || typeof activatorEvent.clientX !== "number") return;
    const element = document
      .elementFromPoint(activatorEvent.clientX + delta.x, activatorEvent.clientY + delta.y)
      ?.closest?.("[data-tree-id], [data-tree-slot-parent]");
    const hovered = element?.dataset.treeSlotParent
      ? { parentId: element.dataset.treeSlotParent, slotName: element.dataset.treeSlotName }
      : element?.dataset.treeId
        ? { nodeId: element.dataset.treeId }
        : null;
    const key = hovered ? `${hovered.nodeId ?? ""}|${hovered.parentId ?? ""}|${hovered.slotName ?? ""}` : "";
    if (key === hoveredKeyRef.current) return;
    hoveredKeyRef.current = key;
    setDragHint(hovered ? contentDropHint(record, nodeTypes, dragNodes, hovered) ?? "" : "");
  }
  function endDragHint() {
    hoveredKeyRef.current = "";
    setDragHint("");
  }

  function canDropAt(parentId, slotName, targetId, position) {
    if (!activeDrag) return false;
    return Boolean(
      planContentMove(record, nodeTypes, dragNodes, {
        kind: "content-drop",
        parentId,
        slotName,
        targetId,
        position
      })?.record
    );
  }

  function renderNode(node, depth = 0, isRoot = false, source = null, isLast = false) {
    const type = nodeTypes[node.type] ?? {};
    const {
      entries: childEntries,
      expandable: hasChildren,
      showLabels: showSlot
    } = contentTreeSlotPresentation(node, type);
    const isExpanded = expanded.has(node.id);
    const label =
      node.properties?.title ||
      node.properties?.heading ||
      node.properties?.alt ||
      type.label ||
      node.type;
    const dropBase = source
      ? `${source.parentId}:${source.slotName}:${node.id}`
      : null;
    const insideDrops = Object.keys(type.slots ?? {}).flatMap((slotName) =>
      canDropAt(node.id, slotName, node.id, "inside")
        ? [{
          kind: "content-drop",
          parentId: node.id,
          slotName,
          targetId: node.id,
          position: "inside"
        }]
        : []
    );
    const insideDrop = insideDrops.length === 1 ? insideDrops[0] : null;

    return (
      <div key={node.id} className={cx("content-branch", isLast && "is-last")}>
        {source && (
          <TreeDropLine
            id={`content-drop:${dropBase}:before`}
            data={{
              kind: "content-drop",
              parentId: source.parentId,
              slotName: source.slotName,
              targetId: node.id,
              position: "before"
            }}
            enabled={canDropAt(source.parentId, source.slotName, node.id, "before")}
            visible={
              Boolean(activeDrag) &&
              canDropAt(source.parentId, source.slotName, node.id, "before")
            }
            depth={depth}
          />
        )}
        <ContentNodeRow
          node={node}
          type={type}
          label={label}
          depth={depth}
          isRoot={isRoot}
          hasChildren={hasChildren}
          isExpanded={isExpanded}
          selected={selectedIds.has(node.id)}
          focused={visibleFocusId === node.id}
          tabbable={visibleFocusId ? visibleFocusId === node.id : isRoot}
          source={source}
          dragEnabled={dragEnabled}
          insideDrop={insideDrop}
          onSelect={selectItem}
          onToggle={toggleNode}
        />
        {hasChildren &&
          isExpanded &&
          childEntries.map(([slotName, children]) => {
            return (
              <div key={slotName}>
                {showSlot && (
                  <ContentSlotRow
                    parentId={node.id}
                    parentLabel={label}
                    slotName={slotName}
                    slotLabel={type.slots?.[slotName]?.label || slotName}
                    depth={depth + 1}
                    selected={
                      selectedSlot?.parentId === node.id &&
                      selectedSlot?.slotName === slotName
                    }
                    dropEnabled={canDropAt(
                      node.id,
                      slotName,
                      node.id,
                      "inside"
                    )}
                    onSelect={onSlotSelectionChange}
                  />
                )}
                {children.map((child, index) =>
                  renderNode(
                    child,
                    depth + 1 + (showSlot ? 1 : 0),
                    false,
                    { parentId: node.id, slotName, index },
                    index === children.length - 1
                  )
                )}
              </div>
            );
          })}
        {source && isLast && (
          <TreeDropLine
            id={`content-drop:${dropBase}:after`}
            data={{
              kind: "content-drop",
              parentId: source.parentId,
              slotName: source.slotName,
              targetId: node.id,
              position: "after"
            }}
            enabled={canDropAt(source.parentId, source.slotName, node.id, "after")}
            visible={
              Boolean(activeDrag) &&
              canDropAt(source.parentId, source.slotName, node.id, "after")
            }
            depth={depth}
          />
        )}
      </div>
    );
  }

  if (!record) return null;
  return (
    <DndContext
      sensors={sensors}
      autoScroll={TREE_AUTO_SCROLL}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setActiveDrag(active.data.current)}
      onDragMove={updateDragHint}
      onDragCancel={() => {
        setActiveDrag(null);
        endDragHint();
      }}
      onDragEnd={({ active, over }) => {
        const drag = active.data.current;
        const drop = over?.data.current;
        setActiveDrag(null);
        endDragHint();
        if (drag && drop) onMove(drag, drop);
      }}
    >
      <div ref={treeRef} className="tree content-tree" onKeyDown={handleTreeKeyDown}>
        {renderNode(record, 0, true, null, true)}
      </div>
      <DragOverlay dropAnimation={null} modifiers={DRAG_OVERLAY_MODIFIERS}>
        <DragPreview
          drag={
            activeDrag && dragNodes.length > 1
              ? { ...activeDrag, label: t("{0} items", [dragNodes.length]) }
              : activeDrag
          }
          hint={dragHint}
        />
      </DragOverlay>
    </DndContext>
  );
}


export { CollectionTree, ContentTree };
