// Selection, anchor and focus rules for the content structure tree.
//
// All visible rows form one continuous list (`visible`, in display order),
// whatever their nesting. Parent and child selection are independent.
// State: { selectedIds: Set, anchorId: string, focusId: string,
//          rangeBase: Set | null }. `rangeBase` is the selection that preceded
// a Command–Shift range operation; the caller keeps it only while the
// selection it produced is still current.

function emptyTreeSelection() {
  return { selectedIds: new Set(), anchorId: "", focusId: "", rangeBase: null };
}

function visibleRange(visible, fromId, toId) {
  const from = visible.indexOf(fromId);
  const to = visible.indexOf(toId);
  if (from === -1 || to === -1) return [toId];
  return visible.slice(Math.min(from, to), Math.max(from, to) + 1);
}

// Applies a click (`kind: "click"`) or a keyboard move (`kind: "navigate"`)
// on `targetId` with Command/Shift modifiers.
// - none: select only the target; it becomes anchor and focus.
// - Command: a click toggles the target and makes it anchor and focus (even
//   when deselected); a move only moves focus.
// - Shift: select anchor..target, replacing the selection; anchor stays.
// - Command–Shift: like Shift, keeping the selection that preceded the range.
// Without an anchor, the range starts at the focus, else at the target.
function treeSelectionTo(state, targetId, visible, modifiers = {}, kind = "click") {
  const command = Boolean(modifiers.command);
  const shift = Boolean(modifiers.shift);
  if (shift) {
    const anchorId = visible.includes(state.anchorId)
      ? state.anchorId
      : visible.includes(state.focusId)
        ? state.focusId
        : targetId;
    const range = visibleRange(visible, anchorId, targetId);
    if (command) {
      const rangeBase = state.rangeBase ?? new Set(state.selectedIds);
      return {
        selectedIds: new Set([...rangeBase, ...range]),
        anchorId,
        focusId: targetId,
        rangeBase
      };
    }
    return { selectedIds: new Set(range), anchorId, focusId: targetId, rangeBase: null };
  }
  if (command) {
    if (kind === "navigate") {
      return { ...state, focusId: targetId, rangeBase: null };
    }
    const selectedIds = new Set(state.selectedIds);
    if (selectedIds.has(targetId)) selectedIds.delete(targetId);
    else selectedIds.add(targetId);
    return { selectedIds, anchorId: targetId, focusId: targetId, rangeBase: null };
  }
  return {
    selectedIds: new Set([targetId]),
    anchorId: targetId,
    focusId: targetId,
    rangeBase: null
  };
}

// Up/Down target (Option: first/last visible row). Without focus Up starts
// at the last row and Down at the first. Returns null at a boundary: the
// list never wraps.
function treeVerticalTarget(visible, focusId, key, toEdge = false) {
  if (!visible.length) return null;
  const index = visible.indexOf(focusId);
  let target = null;
  if (key === "ArrowUp") {
    target = toEdge ? visible[0] : index === -1 ? visible.at(-1) : visible[index - 1];
  } else if (key === "ArrowDown") {
    target = toEdge ? visible.at(-1) : index === -1 ? visible[0] : visible[index + 1];
  }
  return target && target !== focusId ? target : null;
}

// Collapsing `rootId` hides `hiddenIds`: they are deselected, and an anchor or
// focus among them moves to the collapsing parent.
function treeSelectionAfterCollapse(state, rootId, hiddenIds) {
  const selectedIds = new Set(
    [...state.selectedIds].filter((id) => !hiddenIds.has(id))
  );
  return {
    selectedIds,
    anchorId: hiddenIds.has(state.anchorId) ? rootId : state.anchorId,
    focusId: hiddenIds.has(state.focusId) ? rootId : state.focusId,
    rangeBase: null
  };
}

// Command–Space: toggle the focused row and make it the anchor.
function treeToggleFocused(state) {
  if (!state.focusId) return state;
  const selectedIds = new Set(state.selectedIds);
  if (selectedIds.has(state.focusId)) selectedIds.delete(state.focusId);
  else selectedIds.add(state.focusId);
  return { ...state, selectedIds, anchorId: state.focusId, rangeBase: null };
}

// Command–A: select every visible row; anchor and focus stay.
function treeSelectAll(state, visible) {
  return { ...state, selectedIds: new Set(visible), rangeBase: null };
}

// The inspector follows the focused row while it is selected, otherwise the
// only selected row; several selected rows without a selected focus show none.
function treeActiveId(state) {
  if (state.selectedIds.has(state.focusId)) return state.focusId;
  if (state.selectedIds.size === 1) return [...state.selectedIds][0];
  return "";
}

export {
  emptyTreeSelection,
  treeActiveId,
  treeSelectAll,
  treeSelectionAfterCollapse,
  treeSelectionTo,
  treeToggleFocused,
  treeVerticalTarget,
  visibleRange
};
