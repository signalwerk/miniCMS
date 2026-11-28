import assert from "node:assert/strict";
import test from "node:test";
import {
  canCreateRecord,
  creatableTypeNames,
  isCreationDisabled
} from "./creation.js";
import { collectionInsertionModes, contentInsertionModes } from "./editor.js";
import { referenceRecordCreationConfig } from "./reference.js";
import { createTagRecord } from "./tags.js";

const nodeTypes = {
  page: { kind: "document", fields: { title: { widget: "string" } } },
  legacy: { kind: "document", disabled: true, fields: { title: { widget: "string" } } },
  box: {
    kind: "content",
    fields: {},
    slots: { content: { label: "Content", allowed_types: ["text", "quote"] } }
  },
  text: { kind: "content", fields: { text: { widget: "markdown" } } },
  quote: { kind: "content", disabled: true, fields: { text: { widget: "text" } } }
};

const choiceTypes = (modes) =>
  Object.fromEntries(
    modes.map((mode) => [mode.id, mode.choices.map((choice) => choice.typeName)])
  );

test("only an explicit disabled: true withdraws creation", () => {
  assert.equal(isCreationDisabled({ disabled: true }), true);
  assert.equal(isCreationDisabled({ disabled: false }), false);
  assert.equal(isCreationDisabled({}), false);
  assert.equal(isCreationDisabled(undefined), false);
  assert.deepEqual(creatableTypeNames(["page", "legacy", "missing"], nodeTypes), [
    "page",
    "missing"
  ]);
  assert.equal(canCreateRecord({ name: "pages" }, nodeTypes, "page"), true);
  assert.equal(canCreateRecord({ name: "pages" }, nodeTypes, "legacy"), false);
  assert.equal(canCreateRecord({ name: "pages", disabled: true }, nodeTypes, "page"), false);
});

test("collection insertion leaves out disabled types and disabled collections", () => {
  const collection = {
    name: "pages",
    node_type: "page",
    allowed_types: ["page", "legacy"],
    hierarchy: { enabled: true, allowed_child_types: ["legacy"] }
  };
  const items = [{ id: "page000000000001", type: "legacy", parent: null, order: 0 }];
  const selected = choiceTypes(
    collectionInsertionModes(collection, items, { id: "page000000000001" }, nodeTypes)
  );
  assert.deepEqual(selected, { before: ["page"], inside: [], after: ["page"] });
  const root = choiceTypes(collectionInsertionModes(collection, items, null, nodeTypes));
  assert.deepEqual(root.inside, ["page"]);

  const disabled = collectionInsertionModes(
    { ...collection, disabled: true },
    items,
    { id: "page000000000001" },
    nodeTypes
  );
  assert.ok(disabled.every((mode) => mode.choices.length === 0));
});

test("content insertion leaves out disabled types but keeps existing nodes", () => {
  const record = {
    id: "page000000000001",
    type: "page",
    properties: {},
    slots: {
      content: [
        {
          id: "box0000000000001",
          type: "box",
          properties: {},
          slots: {
            content: [
              { id: "quote00000000001", type: "quote", properties: {}, slots: {} }
            ]
          }
        }
      ]
    }
  };
  const pageTypes = {
    ...nodeTypes,
    page: { ...nodeTypes.page, slots: { content: { allowed_types: ["box", "quote"] } } }
  };
  const insideBox = choiceTypes(
    contentInsertionModes(record, "box0000000000001", pageTypes, null)
  );
  assert.deepEqual(insideBox, { before: ["box"], inside: ["text"], after: ["box"] });
  const besideQuote = choiceTypes(
    contentInsertionModes(record, "quote00000000001", pageTypes, null)
  );
  assert.deepEqual(besideQuote, { before: ["text"], inside: [], after: ["text"] });
});

test("reference fields and tags do not create into a disabled target", () => {
  const people = { name: "people", node_type: "page" };
  assert.equal(referenceRecordCreationConfig(people, nodeTypes)?.typeName, "page");
  assert.equal(referenceRecordCreationConfig({ ...people, disabled: true }, nodeTypes), null);
  assert.equal(
    referenceRecordCreationConfig({ name: "old", node_type: "legacy" }, nodeTypes),
    null
  );

  const tagTypes = { tag: { kind: "document", fields: { name: { widget: "string" } } } };
  assert.throws(
    () =>
      createTagRecord({
        label: "Research",
        collection: {
          name: "tags",
          node_type: "tag",
          disabled: true,
          views: { reference: { title: "name" } }
        },
        nodeTypes: tagTypes
      }),
    /Creating new tags is disabled/
  );
});
