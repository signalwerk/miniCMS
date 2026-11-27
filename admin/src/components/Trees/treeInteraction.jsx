import { ChevronDown, ChevronRight } from "lucide-react";
import { useEffect, useRef } from "react";
import { cx } from "../../model/editor.js";
import {
  treeSelectAll,
  treeSelectionAfterCollapse,
  treeSelectionTo,
  treeToggleFocused,
  treeVerticalTarget
} from "../../model/treeNavigation.js";

// Shared pointer and keyboard behaviour for every selectable tree (the
// collection/page tree and the content structure). The selection rules live
// in `model/treeNavigation.js`; this hook maps clicks and keys onto them and
// manages focus. A tree supplies its visible rows and hierarchy:
// - orderedIds: visible row ids in display order (one continuous list)
// - parentOf: Map of row id -> parent row id
// - childIdsOf(id): direct child row ids (for the first-child move)
// - descendantIdsOf(id): Set of every descendant id (hidden on collapse)
// - isExpandable(id) / isExpanded(id)
// - expansionLocked: expansion is fixed (e.g. while searching), so Right/Left
//   only move between parent and child
// and receives { selectedIds, anchorId, focusId } through onSelectionChange.
function useTreeNavigation({
  orderedIds,
  parentOf,
  childIdsOf,
  descendantIdsOf,
  isExpandable,
  isExpanded,
  expansionLocked = false,
  selectedIds,
  anchorId = "",
  focusId = "",
  disabled = false,
  onSelectionChange,
  onExpansionChange,
  onDeleteSelection = null
}) {
  const treeRef = useRef(null);
  const visibleFocusId = orderedIds.includes(focusId) ? focusId : "";
  // The selection a Command–Shift range started from, kept only while the
  // selection it produced is still the current one.
  const rangeRef = useRef({ base: null, key: "" });
  // A collapse can unmount the row holding DOM focus; the tree then hands
  // DOM focus to the new focused row after the update.
  const reclaimFocusRef = useRef(false);
  useEffect(() => {
    if (!reclaimFocusRef.current) return;
    reclaimFocusRef.current = false;
    const tree = treeRef.current;
    if (tree && !tree.contains(document.activeElement)) {
      tree.querySelector(".tree-row--focused")?.focus({ preventScroll: true });
    }
  });

  const selectionKey = (ids) => [...ids].sort().join("\n");

  function currentSelection() {
    const range = rangeRef.current;
    return {
      selectedIds,
      anchorId: anchorId || "",
      focusId: visibleFocusId,
      rangeBase: range.key === selectionKey(selectedIds) ? range.base : null
    };
  }

  function emitSelection(next) {
    rangeRef.current = { base: next.rangeBase, key: selectionKey(next.selectedIds) };
    onSelectionChange({
      selectedIds: next.selectedIds,
      anchorId: next.anchorId,
      focusId: next.focusId
    });
  }

  function expandableWithin(id) {
    return [id, ...descendantIdsOf(id)].filter(isExpandable);
  }

  // Collapsing hides every descendant of `rootId`: hidden rows are
  // deselected and a hidden anchor or focus moves to `rootId`.
  function collapse(rootId, ids) {
    if (treeRef.current?.contains(document.activeElement)) {
      reclaimFocusRef.current = true;
    }
    const current = currentSelection();
    const next = treeSelectionAfterCollapse(current, rootId, descendantIdsOf(rootId));
    if (
      selectionKey(next.selectedIds) !== selectionKey(current.selectedIds) ||
      next.anchorId !== current.anchorId ||
      next.focusId !== current.focusId
    ) {
      emitSelection(next);
    }
    onExpansionChange(ids, false);
  }

  // Disclosure triangle: expand/collapse without touching the selection,
  // except what collapsing requires.
  function toggleNode(id) {
    if (expansionLocked) return;
    if (isExpanded(id)) collapse(id, [id]);
    else onExpansionChange([id], true);
  }

  function selectItem(id, event) {
    emitSelection(
      treeSelectionTo(currentSelection(), id, orderedIds, {
        command: event.metaKey || event.ctrlKey,
        shift: event.shiftKey
      })
    );
  }

  function navigateTo(id, event) {
    if (!id) return;
    emitSelection(
      treeSelectionTo(
        currentSelection(),
        id,
        orderedIds,
        { command: event.metaKey || event.ctrlKey, shift: event.shiftKey },
        "navigate"
      )
    );
  }

  function clearSelection() {
    emitSelection({ selectedIds: new Set(), anchorId: "", focusId: "", rangeBase: null });
  }

  // Up/Down (Option: first/last) with the selection modifiers, Right/Left
  // expand/collapse or move to child/parent (Option: recursively),
  // Command–Space toggles the focus, Command–A selects every visible row,
  // Escape clears, Backspace/Delete ask to delete. A keyboard drag
  // (`disabled`) keeps every key.
  function handleKeyDown(event) {
    if (disabled || event.defaultPrevented) return;
    if (event.target.closest?.("input, textarea, select, [contenteditable='true']")) return;
    const command = event.metaKey || event.ctrlKey;
    const { key } = event;
    const plain = !command && !event.altKey && !event.shiftKey;
    const focused = visibleFocusId;
    let handled = true;

    if ((key === "Backspace" || key === "Delete") && plain && onDeleteSelection) {
      if (!event.repeat && selectedIds.size) onDeleteSelection();
    } else if (key === "Escape" && plain) {
      clearSelection();
    } else if (key === "ArrowUp" || key === "ArrowDown") {
      navigateTo(treeVerticalTarget(orderedIds, focused, key, event.altKey), event);
    } else if (key === "ArrowRight" && focused) {
      const firstChild = isExpanded(focused) ? childIdsOf(focused)[0] : null;
      if (event.altKey && !expansionLocked) {
        onExpansionChange(expandableWithin(focused), true);
      } else if (isExpandable(focused) && !isExpanded(focused) && !expansionLocked) {
        onExpansionChange([focused], true);
      } else if (firstChild && orderedIds.includes(firstChild)) {
        navigateTo(firstChild, event);
      }
    } else if (key === "ArrowLeft" && focused) {
      if (event.altKey && !expansionLocked) {
        const ids = expandableWithin(focused);
        if (ids.length) collapse(focused, ids);
      } else if (isExpandable(focused) && isExpanded(focused) && !expansionLocked) {
        collapse(focused, [focused]);
      } else {
        navigateTo(parentOf.get(focused), event);
      }
    } else if (event.code === "Space" && command && !event.altKey && !event.shiftKey) {
      if (focused) emitSelection(treeToggleFocused(currentSelection()));
    } else if (key.toLowerCase() === "a" && command && !event.altKey && !event.shiftKey) {
      emitSelection(treeSelectAll(currentSelection(), orderedIds));
    } else {
      handled = false;
    }
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return { treeRef, visibleFocusId, selectItem, toggleNode, handleKeyDown, clearSelection };
}

// The shared row button: selection and focus state, one tab stop, focus that
// follows the tree's focus (scrolled into view, DOM focus while the tree has
// it), and dnd-kit wiring where modified keys never start a keyboard drag.
function TreeRowButton({
  id,
  className,
  depth,
  selected,
  focused,
  tabbable,
  dragRef,
  dragAttributes,
  dragListeners,
  onSelect,
  children
}) {
  const rowRef = useRef(null);
  useEffect(() => {
    const row = rowRef.current;
    if (!focused || !row) return;
    row.scrollIntoView?.({ block: "nearest" });
    const tree = row.closest(".tree");
    if (tree?.contains(document.activeElement) && document.activeElement !== row) {
      row.focus({ preventScroll: true });
    }
  }, [focused]);
  return (
    <button
      ref={(element) => {
        rowRef.current = element;
        dragRef?.(element);
      }}
      type="button"
      className={cx(
        "tree-row",
        className,
        selected && "tree-row--selected",
        focused && "tree-row--focused"
      )}
      style={{ "--depth": depth }}
      data-tree-id={id}
      onClick={(event) => {
        event.stopPropagation();
        // Safari does not focus buttons on click; the keys need focus.
        event.currentTarget.focus({ preventScroll: true });
        onSelect(id, event);
      }}
      {...dragAttributes}
      {...dragListeners}
      tabIndex={tabbable ? 0 : -1}
      aria-pressed={selected}
      onKeyDown={(event) => {
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
        dragListeners?.onKeyDown?.(event);
      }}
    >
      {children}
    </button>
  );
}

// The disclosure triangle: toggles without taking focus or selecting.
function TreeDisclosure({ id, expandable, expanded, onToggle }) {
  return (
    <span
      className={cx("tree-row__toggle", !expandable && "is-empty")}
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => {
        event.stopPropagation();
        if (expandable) onToggle(id);
      }}
    >
      {expandable &&
        (expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
    </span>
  );
}

export { TreeDisclosure, TreeRowButton, useTreeNavigation };
