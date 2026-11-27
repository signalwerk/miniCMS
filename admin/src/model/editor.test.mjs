import assert from "node:assert/strict";
import test from "node:test";
import { ID_PATTERN, createId } from "../../../core/id.js";
import {
  ICON_NAMES,
  cloneContentNode,
  collectNodeIds,
  combinableContentSelection,
  assignDuplicateSlugWidgetValues,
  combineContentNodes,
  contentDragNodes,
  contentDropHint,
  contentInsertionModes,
  contentPasteTarget,
  contentTreeSlotPresentation,
  defaultFieldValue,
  isInspectorFocusShortcut,
  instantiateNode,
  isSaveShortcut,
  inspectorRecordFromSummary,
  isDiscardShortcut,
  nextListSelection,
  planContentMove,
  referenceItemsForField,
  refreshGeneratedIdFields,
  selectionIdForRecord,
  selectionRouteFromHash,
  selectionRouteForState,
  selectionRouteHash,
  selectedContentSlotTarget,
  slotMaximumViolationAfterDuplicating,
  slotMinimumViolationAfterRemoving
} from "./editor.js";

const multiSlotRecord = {
  id: "page",
  type: "page",
  properties: {},
  slots: {
    content: [
      {
        id: "accordion",
        type: "accordion",
        properties: {},
        slots: {
          summary: [
            { id: "summary", type: "title", properties: {}, slots: {} }
          ],
          details: []
        }
      }
    ]
  }
};
const multiSlotTypes = {
  page: { slots: { content: { allowed_types: ["accordion"] } } },
  accordion: {
    slots: {
      summary: {
        label: "Summary",
        allowed_types: ["title"],
        max: 1
      },
      details: {
        label: "Details",
        allowed_types: ["text", "image"]
      }
    }
  },
  title: {},
  text: {},
  image: {}
};

test("resolves only real configured content-slot selections", () => {
  assert.equal(
    selectedContentSlotTarget(multiSlotRecord, multiSlotTypes, {
      parentId: "missing",
      slotName: "details"
    }),
    null
  );
  assert.equal(
    selectedContentSlotTarget(multiSlotRecord, multiSlotTypes, {
      parentId: "accordion",
      slotName: "missing"
    }),
    null
  );
  assert.equal(
    selectedContentSlotTarget(multiSlotRecord, multiSlotTypes, {
      parentId: "accordion",
      slotName: "details"
    })?.children.length,
    0
  );
});

test("scopes inside insertion to the selected slot without fallback", () => {
  const details = contentInsertionModes(
    multiSlotRecord,
    "",
    multiSlotTypes,
    { parentId: "accordion", slotName: "details" }
  );
  assert.deepEqual(details.map((mode) => mode.choices.length), [0, 2, 0]);
  assert.deepEqual(
    details[1].choices.map((choice) => [choice.typeName, choice.slotName]),
    [
      ["text", "details"],
      ["image", "details"]
    ]
  );

  const summary = contentInsertionModes(
    multiSlotRecord,
    "",
    multiSlotTypes,
    { parentId: "accordion", slotName: "summary" }
  );
  assert.deepEqual(summary.map((mode) => mode.choices.length), [0, 0, 0]);

  const missing = contentInsertionModes(
    multiSlotRecord,
    "accordion",
    multiSlotTypes,
    { parentId: "accordion", slotName: "missing" }
  );
  assert.deepEqual(missing.map((mode) => mode.choices.length), [0, 0, 0]);
});

test("pastes only into the selected slot when every copied node fits", () => {
  const selectedDetails = { parentId: "accordion", slotName: "details" };
  assert.deepEqual(
    contentPasteTarget(
      multiSlotRecord,
      "",
      [{ id: "copy", type: "text", slots: {} }],
      multiSlotTypes,
      selectedDetails
    ),
    { parentId: "accordion", slotName: "details", index: 0 }
  );
  assert.equal(
    contentPasteTarget(
      multiSlotRecord,
      "",
      [{ id: "copy", type: "title", slots: {} }],
      multiSlotTypes,
      selectedDetails
    ),
    null
  );
  assert.equal(
    contentPasteTarget(
      multiSlotRecord,
      "",
      [{ id: "copy", type: "title", slots: {} }],
      multiSlotTypes,
      { parentId: "accordion", slotName: "summary" }
    ),
    null
  );
});

test("keeps every declared multi-slot destination visible in the content tree", () => {
  const title = { id: "summary", type: "title", slots: {} };
  const accordion = {
    id: "accordion",
    type: "accordion",
    slots: { summary: [title], details: [] }
  };
  const type = {
    slots: {
      summary: { label: "Summary" },
      details: { label: "Details" }
    }
  };

  assert.deepEqual(contentTreeSlotPresentation(accordion, type), {
    entries: [
      ["summary", [title]],
      ["details", []]
    ],
    expandable: true,
    showLabels: true
  });
});

test("labels an empty single slot so it stays a visible destination", () => {
  assert.deepEqual(
    contentTreeSlotPresentation(
      { id: "box", type: "box", slots: { content: [] } },
      { slots: { content: { label: "Content" } } }
    ),
    { entries: [["content", []]], expandable: true, showLabels: true }
  );
});

test("labels a populated single slot", () => {
  const child = { id: "text", type: "text", slots: {} };
  assert.deepEqual(
    contentTreeSlotPresentation(
      { id: "box", type: "box", slots: { content: [child] } },
      { slots: { content: { label: "Content" } } }
    ),
    {
      entries: [["content", [child]]],
      expandable: true,
      showLabels: true
    }
  );
});

test("keeps slotless content nodes compact", () => {
  assert.deepEqual(
    contentTreeSlotPresentation({ id: "text", type: "text", slots: {} }, {}),
    { entries: [], expandable: false, showLabels: false }
  );
});

test("shows declared multi-slot destinations missing from stored slot mappings", () => {
  assert.deepEqual(
    contentTreeSlotPresentation(
      { id: "accordion", type: "accordion", slots: { summary: [] } },
      { slots: { summary: {}, details: {} } }
    ),
    {
      entries: [
        ["summary", []],
        ["details", []]
      ],
      expandable: true,
      showLabels: true
    }
  );
});

test("generates collision-resistant 15-character lowercase alphanumeric IDs", () => {
  const ids = new Set();
  for (let index = 0; index < 1_000; index += 1) {
    const id = createId(ids);
    assert.match(id, ID_PATTERN);
  }
  assert.equal(ids.size, 1_000);
});

test("uses the generated ID contract for fields, inserted nodes, and copies", () => {
  assert.match(defaultFieldValue({ widget: "id" }, true), ID_PATTERN);
  assert.match(defaultFieldValue({ widget: "uuid" }, true), ID_PATTERN);

  const usedIds = new Set(["existing"]);
  const inserted = instantiateNode("text", { text: { fields: {} } }, {
    usedIds
  });
  assert.match(inserted.id, ID_PATTERN);
  assert.equal(usedIds.has(inserted.id), true);

  const source = {
    id: "source",
    type: "grid",
    slots: {
      content: [{ id: "child", type: "text", slots: {} }]
    }
  };
  const sourceIds = collectNodeIds(source);
  const copied = cloneContentNode(source, sourceIds);
  assert.match(copied.id, ID_PATTERN);
  assert.match(copied.slots.content[0].id, ID_PATTERN);
  assert.notEqual(copied.id, copied.slots.content[0].id);
  assert.notEqual(copied.id, source.id);
  assert.notEqual(copied.slots.content[0].id, source.slots.content[0].id);
});

test("detects deletion and cross-slot moves that would violate slot minimums", () => {
  const record = {
    id: "page",
    type: "page",
    slots: {
      content: [
        {
          id: "accordion",
          type: "accordion",
          slots: {
            summary: [{ id: "summary", type: "title", slots: {} }],
            details: [{ id: "details", type: "text", slots: {} }]
          }
        },
        { id: "spare", type: "text", slots: {} }
      ]
    }
  };
  const nodeTypes = {
    page: { slots: { content: { allowed_types: ["accordion", "text"] } } },
    accordion: {
      slots: {
        summary: { allowed_types: ["title"], min: 1 },
        details: { allowed_types: ["text"] }
      }
    },
    title: {},
    text: {}
  };

  assert.deepEqual(
    slotMinimumViolationAfterRemoving(
      record,
      new Set(["summary"]),
      nodeTypes
    ),
    {
      parentId: "accordion",
      parentType: "accordion",
      slotName: "summary",
      minimum: 1,
      remaining: 0
    }
  );
  assert.equal(
    slotMinimumViolationAfterRemoving(
      record,
      new Set(["details"]),
      nodeTypes
    ),
    null
  );
  assert.equal(
    slotMinimumViolationAfterRemoving(
      record,
      new Set(["accordion", "summary"]),
      nodeTypes
    ),
    null
  );
});

test("detects atomic multi-duplication that would exceed slot maximums", () => {
  const first = { id: "first", type: "title", slots: {} };
  const second = { id: "second", type: "title", slots: {} };
  const record = {
    id: "accordion",
    type: "accordion",
    slots: { summary: [first], details: [second] }
  };
  const nodeTypes = {
    accordion: {
      slots: {
        summary: { allowed_types: ["title"], max: 1 },
        details: { allowed_types: ["title"], max: 3 }
      }
    },
    title: {}
  };

  assert.deepEqual(
    slotMaximumViolationAfterDuplicating(record, [first], nodeTypes),
    {
      parentId: "accordion",
      parentType: "accordion",
      slotName: "summary",
      count: 1,
      current: 1,
      maximum: 1
    }
  );
  assert.equal(
    slotMaximumViolationAfterDuplicating(record, [second], nodeTypes),
    null
  );
});

test("regenerates field and annotation IDs across a copied subtree", () => {
  const node = {
    id: "storage-key",
    type: "media_image",
    properties: {
      content_id: "cff576784113260",
      file: {
        src: "/media/example.jpg",
        regions: [{ id: "3887a356428e7f4" }],
        points: [{ id: "adbd1e73b1c54cc" }]
      }
    },
    slots: {}
  };
  refreshGeneratedIdFields(node, {
    media_image: {
      fields: {
        content_id: { widget: "id" },
        file: { widget: "image", media_folder: "content/media" }
      }
    }
  });

  assert.match(node.properties.content_id, ID_PATTERN);
  assert.match(node.properties.file.regions[0].id, ID_PATTERN);
  assert.match(node.properties.file.points[0].id, ID_PATTERN);
  assert.notEqual(node.properties.content_id, "cff576784113260");
  assert.notEqual(node.properties.file.regions[0].id, "3887a356428e7f4");
  assert.notEqual(node.properties.file.points[0].id, "adbd1e73b1c54cc");
});

test("includes the file symlink icon in configurable icon choices", () => {
  assert.equal(ICON_NAMES.includes("file-symlink"), true);
});

test("keeps selects optional by default until an option is chosen", () => {
  const options = [
    { label: "Column 1", value: "1" },
    { label: "Column 2", value: "2" }
  ];

  assert.equal(
    defaultFieldValue({ widget: "select", options }),
    ""
  );
  assert.equal(
    defaultFieldValue({ widget: "select", required: true, options }),
    "1"
  );
  assert.equal(
    defaultFieldValue({
      widget: "select",
      default: "2",
      options
    }),
    "2"
  );
});

test("gives every array-valued relation field a fresh empty default", () => {
  const first = defaultFieldValue({ widget: "tags" });
  const second = defaultFieldValue({ widget: "tags" });
  assert.deepEqual(first, []);
  assert.deepEqual(second, []);
  assert.notEqual(first, second);

  const multipleFirst = defaultFieldValue({
    widget: "reference",
    multiple: true
  });
  const multipleSecond = defaultFieldValue({
    widget: "reference",
    multiple: true,
    default: ["ignored"]
  });
  assert.deepEqual(multipleFirst, []);
  assert.deepEqual(multipleSecond, []);
  assert.notEqual(multipleFirst, multipleSecond);
});

test("filters reference choices by configured record types", () => {
  const items = [
    { id: "home", type: "page" },
    { id: "news", type: "shortcut" }
  ];

  assert.deepEqual(referenceItemsForField(items, {}), items);
  assert.deepEqual(
    referenceItemsForField(items, { allowed_types: ["page"] }),
    [{ id: "home", type: "page" }]
  );
});

test("recognizes the platform save shortcuts without stealing Save As", () => {
  assert.equal(isSaveShortcut({ key: "s", metaKey: true }), true);
  assert.equal(isSaveShortcut({ key: "S", ctrlKey: true }), true);
  assert.equal(
    isSaveShortcut({ key: "s", metaKey: true, shiftKey: true }),
    false
  );
  assert.equal(isSaveShortcut({ key: "s" }), false);
});

test("recognizes only the full Inspector focus shortcut", () => {
  const shortcut = {
    key: "f",
    metaKey: true,
    ctrlKey: true,
    altKey: true,
    shiftKey: true
  };
  assert.equal(isInspectorFocusShortcut(shortcut), true);
  assert.equal(isInspectorFocusShortcut({ ...shortcut, key: "F" }), true);
  assert.equal(
    isInspectorFocusShortcut({ ...shortcut, key: "ƒ", code: "KeyF" }),
    true
  );
  for (const modifier of ["metaKey", "ctrlKey", "altKey", "shiftKey"]) {
    assert.equal(
      isInspectorFocusShortcut({ ...shortcut, [modifier]: false }),
      false
    );
  }
  assert.equal(isInspectorFocusShortcut({ ...shortcut, key: "g" }), false);
});

const routeConfig = {
  collections: {
    pages: {},
    "press releases": {},
    "résumé / notes": {}
  }
};

test("reads legacy collection-only and deep selection hashes", () => {
  assert.deepEqual(selectionRouteFromHash(routeConfig, "#pages"), {
    collectionName: "pages",
    recordId: null,
    contentId: null
  });
  assert.deepEqual(
    selectionRouteFromHash(
      routeConfig,
      "#press%20releases/release%2F2026/hero%20copy"
    ),
    {
      collectionName: "press releases",
      recordId: "release/2026",
      contentId: "hero copy"
    }
  );
});

test("writes compact encoded selection hashes", () => {
  assert.equal(
    selectionRouteHash({ collectionName: "pages" }),
    "#pages"
  );
  assert.equal(
    selectionRouteHash({
      collectionName: "press releases",
      recordId: "release/2026",
      contentId: "hero copy"
    }),
    "#press%20releases/release%2F2026/hero%20copy"
  );
  assert.equal(
    selectionRouteHash({
      collectionName: "pages",
      contentId: "orphan"
    }),
    "#pages"
  );
});

test("derives a compact route from the active editor selection", () => {
  assert.deepEqual(
    selectionRouteForState("pages", null, null, "collection"),
    {
      collectionName: "pages",
      recordId: null,
      contentId: null
    }
  );
  assert.deepEqual(
    selectionRouteForState("pages", "home", "hero", "collection"),
    {
      collectionName: "pages",
      recordId: "home",
      contentId: null
    }
  );
  assert.deepEqual(
    selectionRouteForState("pages", "home", "home", "content"),
    {
      collectionName: "pages",
      recordId: "home",
      contentId: "home"
    }
  );
  assert.deepEqual(
    selectionRouteForState("pages", "home", "hero", "content"),
    {
      collectionName: "pages",
      recordId: "home",
      contentId: "hero"
    }
  );
  assert.deepEqual(
    selectionRouteForState("pages", "home", "", "content"),
    {
      collectionName: "pages",
      recordId: "home",
      contentId: null
    }
  );
});

test("restores a valid content selection and falls back to its document", () => {
  const record = {
    id: "home",
    slots: {
      content: [
        {
          id: "hero",
          slots: {
            content: [{ id: "heading", slots: {} }]
          }
        }
      ]
    }
  };

  assert.equal(selectionIdForRecord(record, "heading"), "heading");
  assert.equal(selectionIdForRecord(record, "home"), "home");
  assert.equal(selectionIdForRecord(record, "missing"), "home");
  assert.equal(selectionIdForRecord(record, null), "home");
  assert.equal(selectionIdForRecord(null, "heading"), "");
});

test("round-trips reserved characters without double decoding", () => {
  const selection = {
    collectionName: "résumé / notes",
    recordId: "record/?#&=+ %",
    contentId: "node/日本語?#%"
  };
  assert.deepEqual(
    selectionRouteFromHash(routeConfig, selectionRouteHash(selection)),
    selection
  );
});

test("rejects unknown hashes and retains valid malformed parent levels", () => {
  assert.equal(selectionRouteFromHash(routeConfig, ""), null);
  assert.equal(selectionRouteFromHash(routeConfig, "#missing/home"), null);
  assert.deepEqual(selectionRouteFromHash(routeConfig, "#pages//hero"), {
    collectionName: "pages",
    recordId: null,
    contentId: null
  });
  assert.deepEqual(
    selectionRouteFromHash(routeConfig, "#pages/home/hero/extra"),
    { collectionName: "pages", recordId: "home", contentId: null }
  );
  assert.deepEqual(
    selectionRouteFromHash(routeConfig, "#pages/%E0%A4%A"),
    { collectionName: "pages", recordId: null, contentId: null }
  );
  assert.deepEqual(
    selectionRouteFromHash(routeConfig, "#pages/home/%E0%A4%A"),
    { collectionName: "pages", recordId: "home", contentId: null }
  );
});

test("list navigation follows visible order, starts at either end, and stops at boundaries", () => {
  const items = [{ id: "c" }, { id: "a" }, { id: "b" }];
  assert.equal(nextListSelection(items, "", 1), "c");
  assert.equal(nextListSelection(items, "", -1), "b");
  assert.equal(nextListSelection(items, "filtered-out", 1), "c");
  assert.equal(nextListSelection(items, "c", 1), "a");
  assert.equal(nextListSelection(items, "b", -1), "a");
  assert.equal(nextListSelection(items, "c", -1), null);
  assert.equal(nextListSelection(items, "b", 1), null);
  assert.equal(nextListSelection([], "", 1), null);
});

test("discard shortcut requires Command or Control with D and no extra modifiers", () => {
  assert.equal(isDiscardShortcut({ key: "d", metaKey: true }), true);
  assert.equal(isDiscardShortcut({ key: "D", ctrlKey: true }), true);
  assert.equal(isDiscardShortcut({ key: "d" }), false);
  assert.equal(isDiscardShortcut({ key: "d", metaKey: true, shiftKey: true }), false);
  assert.equal(isDiscardShortcut({ key: "d", ctrlKey: true, altKey: true }), false);
});

test("inspector summary previews retain root properties without pretending to be full records", () => {
  const summary = {
    id: "image0000000001", type: "image", title: "List title",
    filename: "poster-image0000000001", hierarchy_id: "alias",
    updated_at: "2026-10-09T00:00:00Z", hidden: true,
    properties: { title: "Poster", image: { hash: "abc", filename: "poster.tif" }, crops: [{ x: 3 }] }
  };
  const preview = inspectorRecordFromSummary(summary);
  assert.deepEqual(preview, {
    id: summary.id, type: summary.type, properties: summary.properties, slots: {}
  });
  preview.properties.crops[0].x = 10;
  assert.equal(summary.properties.crops[0].x, 3);
  assert.equal(inspectorRecordFromSummary(null), null);
  assert.deepEqual(inspectorRecordFromSummary({ id: "empty", type: "page" }).properties, {});
});

const moveTypes = {
  page: { slots: { content: { label: "Content", allowed_types: ["text", "grid"] } } },
  text: {},
  grid: {
    slots: { columns: { label: "Columns", allowed_types: ["column"], min: 1, max: 2 } }
  },
  column: {
    slots: { content: { label: "Column content", allowed_types: ["text"] } }
  }
};

const moveRecord = {
  id: "page",
  type: "page",
  slots: {
    content: [
      { id: "a", type: "text", properties: {}, slots: {} },
      { id: "b", type: "text", properties: {}, slots: {} },
      {
        id: "g",
        type: "grid",
        properties: {},
        slots: {
          columns: [
            { id: "c1", type: "column", properties: {}, slots: { content: [] } }
          ]
        }
      },
      { id: "d", type: "text", properties: {}, slots: {} }
    ]
  }
};

function slotIds(record, parentId, slotName) {
  const walk = (node) => {
    if (node.id === parentId) return node.slots[slotName].map((child) => child.id);
    for (const children of Object.values(node.slots ?? {})) {
      for (const child of children) {
        const found = walk(child);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(record);
}

test("tree drags move the whole multi-selection in document order", () => {
  const selected = new Set(["d", "a"]);
  assert.deepEqual(
    contentDragNodes(moveRecord, selected, "d").map((node) => node.id),
    ["a", "d"]
  );
  assert.deepEqual(
    contentDragNodes(moveRecord, selected, "b").map((node) => node.id),
    ["b"],
    "dragging an unselected node moves only that node"
  );

  const plan = planContentMove(moveRecord, moveTypes, contentDragNodes(moveRecord, selected, "d"), {
    kind: "content-drop",
    parentId: "c1",
    slotName: "content",
    targetId: "c1",
    position: "inside"
  });
  assert.deepEqual(slotIds(plan.record, "c1", "content"), ["a", "d"]);
  assert.deepEqual(slotIds(plan.record, "page", "content"), ["b", "g"]);
  assert.deepEqual(slotIds(moveRecord, "page", "content"), ["a", "b", "g", "d"], "input is untouched");
});

test("tree move plans keep indexes stable around moving siblings", () => {
  const nodes = contentDragNodes(moveRecord, new Set(["a", "b"]), "a");
  const after = planContentMove(moveRecord, moveTypes, nodes, {
    kind: "content-drop",
    parentId: "page",
    slotName: "content",
    targetId: "d",
    position: "after"
  });
  assert.deepEqual(slotIds(after.record, "page", "content"), ["g", "d", "a", "b"]);

  assert.equal(
    planContentMove(moveRecord, moveTypes, nodes, {
      kind: "content-drop",
      parentId: "page",
      slotName: "content",
      targetId: "b",
      position: "before"
    }),
    null,
    "a drop that changes nothing is not offered"
  );
});

test("tree move plans enforce slot rules for every moving node", () => {
  const texts = contentDragNodes(moveRecord, new Set(["a", "d"]), "a");
  assert.match(
    planContentMove(moveRecord, moveTypes, texts, {
      kind: "content-drop",
      parentId: "g",
      slotName: "columns",
      targetId: "g",
      position: "inside"
    }).error,
    /Columns does not accept text/
  );

  const columns = {
    ...moveTypes,
    text: { slots: {} },
    page: { slots: { content: { label: "Content", allowed_types: ["text", "grid", "column"] } } }
  };
  const extraColumns = {
    ...moveRecord,
    slots: {
      content: [
        ...moveRecord.slots.content,
        { id: "c2", type: "column", properties: {}, slots: { content: [] } },
        { id: "c3", type: "column", properties: {}, slots: { content: [] } }
      ]
    }
  };
  assert.match(
    planContentMove(
      extraColumns,
      columns,
      contentDragNodes(extraColumns, new Set(["c2", "c3"]), "c2"),
      { kind: "content-drop", parentId: "g", slotName: "columns", targetId: "g", position: "inside" }
    ).error,
    /Columns allows at most 2 items/,
    "the slot maximum counts every moving node"
  );

  assert.equal(
    planContentMove(moveRecord, moveTypes, [moveRecord.slots.content[2]], {
      kind: "content-drop",
      parentId: "c1",
      slotName: "content",
      targetId: "c1",
      position: "inside"
    }),
    null,
    "a node cannot move into itself"
  );

  const column = moveRecord.slots.content[2].slots.columns[0];
  const withPage = {
    ...moveTypes,
    page: { slots: { content: { label: "Content", allowed_types: ["text", "grid", "column"] } } }
  };
  assert.match(
    planContentMove(moveRecord, withPage, [column], {
      kind: "content-drop",
      parentId: "page",
      slotName: "content",
      targetId: "page",
      position: "inside"
    }).error,
    /Columns requires at least 1 item/
  );
});

const combineTypes = {
  page: { slots: { content: { allowed_types: ["text", "title", "box"] } } },
  text: {
    label: "Text",
    fields: { text: { widget: "markdown" }, hidden: { widget: "boolean" } }
  },
  title: { label: "Title", fields: { title: { widget: "text" } } },
  box: {
    label: "Box",
    fields: { note: { widget: "markdown" } },
    slots: { content: { allowed_types: ["text"] } }
  }
};

const textNode = (id, text, extra = {}) => ({
  id,
  type: "text",
  properties: { text, hidden: false, ...extra },
  slots: {}
});

const combineRecord = {
  id: "page",
  type: "page",
  slots: {
    content: [
      textNode("t1", "First paragraph.\n"),
      textNode("t2", "  Second **bold**.  ", { hidden: true }),
      textNode("t3", ""),
      { id: "h", type: "title", properties: { title: "Heading" }, slots: {} },
      textNode("t4", "After the heading.")
    ]
  }
};

test("only consecutive same-type markdown siblings are combinable", () => {
  const ids = (...values) => new Set(values);
  assert.equal(combinableContentSelection(combineRecord, ids("t1"), combineTypes), null);
  assert.equal(
    combinableContentSelection(combineRecord, ids("t1", "t3"), combineTypes),
    null,
    "a gap breaks the run"
  );
  assert.equal(
    combinableContentSelection(combineRecord, ids("t3", "h"), combineTypes),
    null,
    "mixed types are not combinable"
  );
  assert.equal(
    combinableContentSelection(combineRecord, ids("t3", "h", "t4"), combineTypes),
    null
  );
  assert.equal(
    combinableContentSelection(combineRecord, ids("page", "t1"), combineTypes),
    null
  );

  const selection = combinableContentSelection(combineRecord, ids("t3", "t1", "t2"), combineTypes);
  assert.deepEqual(selection.nodes.map((node) => node.id), ["t1", "t2", "t3"]);
  assert.deepEqual(selection.markdownFields, ["text"]);
  assert.equal(selection.label, "Text");

  const boxes = {
    ...combineRecord,
    slots: {
      content: [
        { id: "b1", type: "box", properties: { note: "a" }, slots: { content: [] } },
        { id: "b2", type: "box", properties: { note: "b" }, slots: { content: [] } }
      ]
    }
  };
  assert.equal(
    combinableContentSelection(boxes, ids("b1", "b2"), combineTypes),
    null,
    "types with slots are never combined"
  );
});

test("combining joins markdown into the first node and removes the rest", () => {
  const selection = combinableContentSelection(
    combineRecord,
    new Set(["t1", "t2", "t3"]),
    combineTypes
  );
  const result = combineContentNodes(combineRecord, selection);
  assert.deepEqual(
    result.slots.content.map((node) => node.id),
    ["t1", "h", "t4"]
  );
  assert.deepEqual(result.slots.content[0].properties, {
    text: "First paragraph.\n\nSecond **bold**.",
    hidden: false
  });
  assert.equal(combineRecord.slots.content.length, 5, "input is untouched");
});

test("moving a grid's only column refills the source grid with its default column", () => {
  const nodeTypes = {
    page: { slots: { content: { label: "Content", allowed_types: ["grid"] } } },
    grid: {
      label: "Grid",
      slots: {
        columns: { label: "Columns", allowed_types: ["column"], min: 1, max: 4, default: [{ type: "column" }] }
      }
    },
    column: { label: "Column", fields: {}, slots: { content: { label: "Column content", allowed_types: [] } } }
  };
  const column = (id) => ({ id, type: "column", properties: {}, slots: { content: [] } });
  const record = {
    id: "page",
    type: "page",
    properties: {},
    slots: {
      content: [
        { id: "g1", type: "grid", properties: {}, slots: { columns: [column("c1")] } },
        { id: "g2", type: "grid", properties: {}, slots: { columns: [column("c2")] } }
      ]
    }
  };
  const plan = planContentMove(record, nodeTypes, [record.slots.content[0].slots.columns[0]], {
    kind: "content-drop",
    parentId: "g2",
    slotName: "columns",
    targetId: "g2",
    position: "inside"
  });
  assert.ok(plan?.record, plan?.error);
  const [g1, g2] = plan.record.slots.content;
  assert.deepEqual(g2.slots.columns.map((node) => node.id), ["c2", "c1"]);
  assert.equal(g1.slots.columns.length, 1);
  assert.equal(g1.slots.columns[0].type, "column");
  assert.notEqual(g1.slots.columns[0].id, "c1");
  assert.deepEqual(plan.refilled, [{ parentId: "g1", slotName: "columns", labels: ["Column"] }]);

  // Without a configured default the minimum still blocks the move.
  const strictTypes = structuredClone(nodeTypes);
  delete strictTypes.grid.slots.columns.default;
  const blocked = planContentMove(record, strictTypes, [record.slots.content[0].slots.columns[0]], {
    kind: "content-drop",
    parentId: "g2",
    slotName: "columns",
    targetId: "g2",
    position: "inside"
  });
  assert.match(blocked.error, /requires at least 1/);
});

test("explains why a hovered row offers no drop position", () => {
  const nodeTypes = {
    page: { slots: { content: { label: "Page content", allowed_types: ["grid", "text"] } } },
    grid: { label: "Grid", slots: { columns: { label: "Columns", allowed_types: ["column"], min: 1, max: 2 } } },
    column: { label: "Column", slots: { content: { label: "Column content", allowed_types: ["text"] } } },
    text: { label: "Text" }
  };
  const column = (id) => ({ id, type: "column", properties: {}, slots: { content: [] } });
  const record = {
    id: "page",
    type: "page",
    properties: {},
    slots: {
      content: [
        { id: "g1", type: "grid", properties: {}, slots: { columns: [column("a"), column("b")] } },
        { id: "g2", type: "grid", properties: {}, slots: { columns: [column("c"), column("d")] } },
        { id: "t", type: "text", properties: {}, slots: {} }
      ]
    }
  };
  const moving = [record.slots.content[0].slots.columns[0]];
  // Over the full grid, its row, one of its columns and its slot label row.
  assert.equal(contentDropHint(record, nodeTypes, moving, { nodeId: "g2" }), "Columns allows at most 2 items.");
  assert.equal(contentDropHint(record, nodeTypes, moving, { nodeId: "c" }), "Columns allows at most 2 items.");
  assert.equal(contentDropHint(record, nodeTypes, moving, { parentId: "g2", slotName: "columns" }), "Columns allows at most 2 items.");
  // A row that offers a position needs no hint.
  assert.equal(contentDropHint(record, nodeTypes, moving, { nodeId: "b" }), null);
  // Only type mismatches: that reason is shown.
  assert.equal(contentDropHint(record, nodeTypes, moving, { nodeId: "t" }), "Page content does not accept Column.");
});

test("duplicates derive slug-widget values again and keep them unique", () => {
  const type = {
    fields: {
      title: { widget: "string" },
      slug: { widget: "slug", template: "{{title}}" }
    }
  };
  const used = new Map([["slug", new Set(["wohnung", "studio"])]]);

  const duplicate = assignDuplicateSlugWidgetValues(
    { properties: { title: "Wohnung duplicate", slug: "wohnung" } },
    type,
    used
  );
  assert.equal(duplicate.properties.slug, "wohnung-duplicate");

  // A paste keeps the title, so the derived value is numbered.
  const pasted = assignDuplicateSlugWidgetValues(
    { properties: { title: "Wohnung", slug: "wohnung" } },
    type,
    used
  );
  assert.equal(pasted.properties.slug, "wohnung-2");
  const again = assignDuplicateSlugWidgetValues(
    { properties: { title: "Wohnung", slug: "wohnung" } },
    type,
    used
  );
  assert.equal(again.properties.slug, "wohnung-3");
});
