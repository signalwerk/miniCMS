import assert from "node:assert/strict";
import test from "node:test";
import {
  emptyTreeSelection,
  treeActiveId,
  treeSelectAll,
  treeSelectionAfterCollapse,
  treeSelectionTo,
  treeToggleFocused,
  treeVerticalTarget
} from "./treeNavigation.js";

const visible = ["a", "b", "c", "d", "e"];
const ids = (state) => [...state.selectedIds].sort();
const state = (selected, anchorId = "", focusId = "", rangeBase = null) => ({
  selectedIds: new Set(selected),
  anchorId,
  focusId,
  rangeBase
});

test("a plain click or move selects only the target and sets anchor and focus", () => {
  const next = treeSelectionTo(state(["a", "c"], "a", "c"), "d", visible);
  assert.deepEqual(ids(next), ["d"]);
  assert.equal(next.anchorId, "d");
  assert.equal(next.focusId, "d");
});

test("command-click toggles and moves anchor and focus even when deselecting", () => {
  const added = treeSelectionTo(state(["a"], "a", "a"), "c", visible, { command: true });
  assert.deepEqual(ids(added), ["a", "c"]);
  assert.equal(added.anchorId, "c");
  const removed = treeSelectionTo(added, "c", visible, { command: true });
  assert.deepEqual(ids(removed), ["a"]);
  assert.equal(removed.anchorId, "c");
  assert.equal(removed.focusId, "c");
});

test("command navigation moves focus only", () => {
  const next = treeSelectionTo(state(["a"], "a", "a"), "b", visible, { command: true }, "navigate");
  assert.deepEqual(ids(next), ["a"]);
  assert.equal(next.anchorId, "a");
  assert.equal(next.focusId, "b");
});

test("shift ranges replace the selection, shrink on reversal and cross the anchor", () => {
  let current = state(["e"], "c", "c");
  current = treeSelectionTo(current, "e", visible, { shift: true }, "navigate");
  assert.deepEqual(ids(current), ["c", "d", "e"]);
  current = treeSelectionTo(current, "d", visible, { shift: true }, "navigate");
  assert.deepEqual(ids(current), ["c", "d"]);
  current = treeSelectionTo(current, "a", visible, { shift: true }, "navigate");
  assert.deepEqual(ids(current), ["a", "b", "c"]);
  assert.equal(current.anchorId, "c");
  assert.equal(current.focusId, "a");
});

test("command-shift keeps the selection that preceded the range", () => {
  let current = state(["a"], "c", "c");
  current = treeSelectionTo(current, "e", visible, { command: true, shift: true });
  assert.deepEqual(ids(current), ["a", "c", "d", "e"]);
  current = treeSelectionTo(current, "d", visible, { command: true, shift: true });
  assert.deepEqual(ids(current), ["a", "c", "d"]);
});

test("a range without an anchor starts at the focus, else at the target", () => {
  assert.deepEqual(ids(treeSelectionTo(state([], "", "b"), "d", visible, { shift: true })), ["b", "c", "d"]);
  const fresh = treeSelectionTo(emptyTreeSelection(), "d", visible, { shift: true });
  assert.deepEqual(ids(fresh), ["d"]);
  assert.equal(fresh.anchorId, "d");
});

test("vertical moves stop at boundaries and start at an edge without focus", () => {
  assert.equal(treeVerticalTarget(visible, "", "ArrowDown"), "a");
  assert.equal(treeVerticalTarget(visible, "", "ArrowUp"), "e");
  assert.equal(treeVerticalTarget(visible, "c", "ArrowUp"), "b");
  assert.equal(treeVerticalTarget(visible, "a", "ArrowUp"), null);
  assert.equal(treeVerticalTarget(visible, "e", "ArrowDown"), null);
  assert.equal(treeVerticalTarget(visible, "c", "ArrowDown", true), "e");
  assert.equal(treeVerticalTarget(visible, "c", "ArrowUp", true), "a");
  assert.equal(treeVerticalTarget([], "", "ArrowDown"), null);
});

test("collapse deselects hidden rows and pulls anchor and focus to the parent", () => {
  const next = treeSelectionAfterCollapse(state(["a", "b", "c"], "c", "b"), "a", new Set(["b", "c"]));
  assert.deepEqual(ids(next), ["a"]);
  assert.equal(next.anchorId, "a");
  assert.equal(next.focusId, "a");
});

test("command-space toggles the focus and command-a selects all visible", () => {
  const toggled = treeToggleFocused(state(["a"], "a", "c"));
  assert.deepEqual(ids(toggled), ["a", "c"]);
  assert.equal(toggled.anchorId, "c");
  const all = treeSelectAll(state(["b"], "b", "d"), visible);
  assert.deepEqual(ids(all), visible);
  assert.equal(all.anchorId, "b");
  assert.equal(all.focusId, "d");
});

test("the active row follows a selected focus or the only selection", () => {
  assert.equal(treeActiveId(state(["a", "b"], "a", "b")), "b");
  assert.equal(treeActiveId(state(["a"], "a", "c")), "a");
  assert.equal(treeActiveId(state(["a", "b"], "a", "c")), "");
  assert.equal(treeActiveId(emptyTreeSelection()), "");
});
