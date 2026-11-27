function focusPropsForNode(
  nodeId,
  { selectedId, selectedIds = null, onSelectNode, onBoundary = null }
) {
  const id = typeof nodeId === "string" ? nodeId : "";
  if (!id) return {};
  // Every node of a multi-selection is outlined, not only the active one.
  const selected = id === selectedId || Boolean(selectedIds?.has?.(id));
  return {
    ref: onBoundary ? (element) => onBoundary(id, element) : undefined,
    tabIndex: 0,
    role: "button",
    "aria-label": `Select content node ${id}`,
    "aria-pressed": selected,
    "data-minicms-node-id": id,
    "data-minicms-selected": selected ? "true" : undefined,
    onClick(event) {
      event.stopPropagation();
      if (
        event.target?.closest?.(
          "a[href], button[type='submit'], input[type='submit'], [formaction]"
        )
      ) {
        event.preventDefault();
      }
      event.currentTarget?.focus?.({ preventScroll: true });
      onSelectNode(id);
    },
    onKeyDown(event) {
      if (
        !["Enter", " "].includes(event.key) ||
        event.repeat ||
        event.target !== event.currentTarget
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onSelectNode(id);
    }
  };
}

// Where a revealed node lands: the record root and any node taller than the
// preview viewport align their top with the viewport top (so their start is
// visible); everything else is centred.
function previewRevealBlock({ isRoot = false, elementHeight = 0, viewportHeight = 0 } = {}) {
  if (isRoot) return "start";
  return viewportHeight > 0 && elementHeight > viewportHeight ? "start" : "center";
}

export { focusPropsForNode, previewRevealBlock };
