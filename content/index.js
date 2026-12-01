import {
  isSingletonCollection,
  validateCollectionCardinality
} from "../core/singleton.js";
import { inlineReferenceOccurrencesInMarkdown } from "../core/inline-reference.js";
import {
  inlineLinkOccurrencesInMarkdown,
  parseInlineLinkUrl
} from "../core/inline-link.js";
import { imageAsset, primaryImageAsset } from "../core/media.js";

function isMapping(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export {
  buildImageServiceMediaUrl,
  buildImageServiceUrl,
  prependImageServiceOperations
} from "../core/image-service.js";
export {
  INLINE_LINK_PREFIX,
  buildInlineLinkUrl,
  inlineLinkOccurrencesInMarkdown,
  isInlineLinkUrl,
  parseInlineLinkUrl
} from "../core/inline-link.js";
export {
  INLINE_REFERENCE_PREFIX,
  buildInlineReferenceUrl,
  inlineReferenceOccurrencesInMarkdown,
  isAllowedMarkdownLink,
  isInlineReferenceUrl,
  parseInlineReferenceUrl
} from "../core/inline-reference.js";

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (!isMapping(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, entry]) => [name, cloneValue(entry)])
  );
}

function freezeValue(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  for (const entry of Object.values(value)) freezeValue(entry);
  return Object.freeze(value);
}

function isReferenceScalar(value) {
  return ["string", "number", "boolean"].includes(typeof value);
}

function hasReferenceValue(value) {
  return isReferenceScalar(value) && value !== "";
}

function normalizedReference(value) {
  if (isReferenceScalar(value)) {
    return { ref: value, selections: {} };
  }
  if (!isMapping(value)) {
    return { ref: "", selections: {} };
  }
  return {
    ref: isReferenceScalar(value.ref) ? value.ref : "",
    selections: isMapping(value.selections)
      ? cloneValue(value.selections)
      : {}
  };
}

function recordResult(value) {
  if (isCompleteRecord(value)) return value;
  if (isMapping(value) && Object.hasOwn(value, "item")) {
    return isMapping(value.item) ? value.item : null;
  }
  if (isMapping(value) && Object.hasOwn(value, "record")) {
    return isMapping(value.record) ? value.record : null;
  }
  return isMapping(value) ? value : null;
}

function listedItems(value) {
  if (Array.isArray(value)) return value;
  return Array.isArray(value?.items) ? value.items : [];
}

function isCompleteRecord(value) {
  return (
    isMapping(value) &&
    typeof value.id === "string" &&
    typeof value.type === "string" &&
    isMapping(value.properties) &&
    isMapping(value.slots)
  );
}

function referenceItemValue(item, name, collection) {
  if (!name || name === "id" || name === "$id") return item?.id ?? "";
  const extension = String(collection?.extension || "yml").replace(/^\./, "");
  if (name === "$filename") return `${item?.id ?? ""}.${extension}`;
  if (name === "$storage_path") {
    return `${String(collection?.folder || "").replace(/\/$/, "")}/${item?.id ?? ""}.${extension}`;
  }
  if (name === "$created_at") {
    return item?.created_at ?? item?.$created_at ?? null;
  }
  if (name === "$updated_at") {
    return item?.updated_at ?? item?.$updated_at ?? null;
  }
  return item?.properties?.[name] ?? item?.[name] ?? "";
}

function scalarKey(value) {
  return isReferenceScalar(value) ? `${typeof value}:${String(value)}` : null;
}

function sameScalar(left, right) {
  const leftKey = scalarKey(left);
  return leftKey !== null && leftKey === scalarKey(right);
}

function nestedValue(value, path) {
  if (!path) return value;
  return String(path)
    .split(".")
    .filter(Boolean)
    .reduce((current, segment) => current?.[segment], value);
}

function sourceFunctions(options) {
  const source = isMapping(options.source) ? options.source : null;
  const listRaw = options.listRaw ?? source?.list;
  const getRaw = options.getRaw ?? source?.get ?? source?.record;
  const resolveMediaUrl =
    options.resolveMediaUrl ?? source?.resolveMediaUrl ?? ((value) => value);
  const resolveImageUrl =
    options.resolveImageUrl ?? source?.resolveImageUrl ?? resolveMediaUrl;

  return {
    listRaw:
      typeof listRaw === "function" ? listRaw.bind(source ?? options) : null,
    getRaw:
      typeof getRaw === "function" ? getRaw.bind(source ?? options) : null,
    resolveMediaUrl:
      typeof resolveMediaUrl === "function"
        ? resolveMediaUrl.bind(source ?? options)
        : null,
    resolveImageUrl:
      typeof resolveImageUrl === "function"
        ? resolveImageUrl.bind(source ?? options)
        : null
  };
}

/**
 * Wrap a raw, read-only content source with configuration-aware reference and
 * media resolution.
 */
function createContentAdapter({
  config,
  source,
  listRaw,
  getRaw,
  resolveMediaUrl,
  resolveImageUrl
} = {}) {
  if (!isMapping(config)) {
    throw new TypeError("createContentAdapter requires a configuration mapping.");
  }
  const sourceApi = sourceFunctions({
    source,
    listRaw,
    getRaw,
    resolveMediaUrl,
    resolveImageUrl
  });
  if (!sourceApi.listRaw || !sourceApi.getRaw) {
    throw new TypeError(
      "createContentAdapter requires a source, or listRaw and getRaw functions."
    );
  }
  if (!sourceApi.resolveMediaUrl) {
    throw new TypeError("resolveMediaUrl must be a function.");
  }
  if (!sourceApi.resolveImageUrl) {
    throw new TypeError("resolveImageUrl must be a function.");
  }

  const contentConfig = freezeValue(cloneValue(config));
  const collectionCache = new Map();
  const rawListCache = new Map();
  const rawRecordCache = new Map();
  const referenceIndexCache = new Map();
  const resolvedRecordCache = new Map();
  const resolvedListCache = new Map();
  const refreshedReferenceMisses = new Set();
  const activeReferenceRefreshes = new Map();

  function clearListCaches(collectionName) {
    rawListCache.delete(collectionName);
    resolvedListCache.delete(collectionName);
    for (const key of referenceIndexCache.keys()) {
      if (key.startsWith(`${collectionName}:`)) {
        referenceIndexCache.delete(key);
      }
    }
  }

  function collectionFor(name) {
    if (collectionCache.has(name)) return collectionCache.get(name);
    const definition = contentConfig.collections?.[name];
    if (!isMapping(definition)) {
      throw new Error(`Collection "${name}" does not exist.`);
    }
    const collection = freezeValue({ name, ...cloneValue(definition) });
    collectionCache.set(name, collection);
    return collection;
  }

  async function rawRecord(collectionName, id) {
    const key = `${collectionName}:${id}`;
    if (!rawRecordCache.has(key)) {
      const pending = Promise.resolve()
        .then(() => sourceApi.getRaw(collectionName, id))
        .then(recordResult)
        .catch((error) => {
          rawRecordCache.delete(key);
          if (error?.status === 404 || error?.code === "ENOENT") return null;
          throw error;
        });
      rawRecordCache.set(key, pending);
    }
    return rawRecordCache.get(key);
  }

  async function rawList(collectionName) {
    collectionFor(collectionName);
    if (!rawListCache.has(collectionName)) {
      const pending = Promise.resolve()
        .then(() => sourceApi.listRaw(collectionName))
        .then((result) => {
          const items = [...listedItems(result)];
          validateCollectionCardinality(collectionFor(collectionName), items.length);
          for (const item of items) {
            if (isCompleteRecord(item)) {
              rawRecordCache.set(
                `${collectionName}:${item.id}`,
                Promise.resolve(item)
              );
            }
          }

          return items;
        })
        .catch((error) => {
          rawListCache.delete(collectionName);
          throw error;
        });
      rawListCache.set(collectionName, pending);
    }
    return rawListCache.get(collectionName);
  }

  async function referenceIndex(collectionName, valueField, refresh = false) {
    const key = `${collectionName}:${valueField}`;
    if (refresh) clearListCaches(collectionName);
    if (!referenceIndexCache.has(key)) {
      const pending = rawList(collectionName)
        .then((items) => {
          const collection = collectionFor(collectionName);
          const byValue = new Map();
          for (const item of items) {
            if (typeof item?.id !== "string") continue;
            const valueKey = scalarKey(
              referenceItemValue(item, valueField, collection)
            );
            if (valueKey !== null && !byValue.has(valueKey)) {
              byValue.set(valueKey, item.id);
            }
          }
          return byValue;
        })
        .catch((error) => {
          referenceIndexCache.delete(key);
          throw error;
        });
      referenceIndexCache.set(key, pending);
    }
    return referenceIndexCache.get(key);
  }

  function refreshedReferenceIndex(collectionName, valueField) {
    const key = `${collectionName}:${valueField}`;
    if (!activeReferenceRefreshes.has(key)) {
      const pending = referenceIndex(collectionName, valueField, true).finally(
        () => {
          if (activeReferenceRefreshes.get(key) === pending) {
            activeReferenceRefreshes.delete(key);
          }
        }
      );
      activeReferenceRefreshes.set(key, pending);
    }
    return activeReferenceRefreshes.get(key);
  }

  async function referenceTarget(
    collectionName,
    ref,
    valueField,
    refreshOnMiss = false
  ) {
    if (!hasReferenceValue(ref)) return { id: null, record: null };
    const valueKey = scalarKey(ref);
    let index = await referenceIndex(collectionName, valueField);
    let id = index.get(valueKey) ?? null;
    const missKey = `${collectionName}:${valueField}:${valueKey}`;
    if (
      refreshOnMiss &&
      !id &&
      !refreshedReferenceMisses.has(missKey)
    ) {
      refreshedReferenceMisses.add(missKey);
      index = await refreshedReferenceIndex(collectionName, valueField);
      id = index.get(valueKey) ?? null;
    }
    if (!id) return { id: null, record: null };
    return { id, record: await rawRecord(collectionName, id) };
  }

  function selectedValues(rawTarget, targetCollection, rawSelections) {
    const published = targetCollection.views?.reference?.selections;
    const definitions = isMapping(published) ? published : {};
    const selectionNames = [
      ...Object.keys(definitions).filter((name) =>
        Object.prototype.hasOwnProperty.call(rawSelections, name)
      ),
      ...Object.keys(rawSelections).filter(
        (name) => !Object.prototype.hasOwnProperty.call(definitions, name)
      )
    ];

    return Object.fromEntries(
      selectionNames.map((name) => {
        const ref = cloneValue(rawSelections[name]);
        const options = definitions[name]?.options;
        let value = null;
        if (
          rawTarget &&
          isMapping(options) &&
          typeof options.field === "string"
        ) {
          const source = referenceItemValue(
            rawTarget,
            options.field,
            targetCollection
          );
          const candidates = nestedValue(primaryImageAsset(source), options.path);
          const valueField = options.value || "id";
          if (Array.isArray(candidates)) {
            value =
              candidates.find(
                (candidate) =>
                  isMapping(candidate) &&
                  sameScalar(candidate[valueField], rawSelections[name])
              ) ?? null;
          }
        }
        return [name, { ref, value: cloneValue(value) }];
      })
    );
  }

  async function resolvedReference(field, value, ancestors) {
    const reference = normalizedReference(value);
    const targetCollection = collectionFor(field.collection);
    const valueField =
      field.value_field || targetCollection.views?.reference?.value || "id";
    const target = await referenceTarget(
      targetCollection.name,
      reference.ref,
      valueField,
      ["reference", "tags"].includes(field.widget)
    );
    const targetKey = target.id
      ? `${targetCollection.name}:${target.id}`
      : null;
    const record =
      target.record && targetKey && !ancestors.has(targetKey)
        ? await resolveRecord(targetCollection.name, target.record, ancestors)
        : null;

    return {
      ref: cloneValue(reference.ref),
      record,
      selections: selectedValues(
        target.record,
        targetCollection,
        reference.selections
      )
    };
  }

  async function resolvedTags(field, value, ancestors) {
    if (!Array.isArray(value)) return [];
    return Promise.all(
      value.map((tagId) => resolvedReference(field, tagId, ancestors))
    );
  }

  async function resolvedReferences(field, value, ancestors) {
    if (!Array.isArray(value)) return [];
    return Promise.all(
      value.map((reference) => resolvedReference(field, reference, ancestors))
    );
  }

  async function resolvedContentLink(link, ancestors, recordOverlay) {
    const targetCollection = collectionFor(link.collection);
    const valueField = targetCollection.views?.reference?.value || "id";
    const target = await referenceTarget(
      link.collection,
      link.ref,
      valueField,
      true
    );
    const targetKey = target.id
      ? `${link.collection}:${target.id}`
      : null;
    const targetRecord =
      targetKey && recordOverlay?.key === targetKey
        ? recordOverlay.record
        : target.record;
    const hierarchy = targetRecord
      ? await resolvedHierarchyAncestors(
          link.collection,
          targetRecord,
          recordOverlay
        )
      : { valid: false, ancestors: [] };
    let currentKey = null;
    for (const ancestorKey of ancestors) currentKey = ancestorKey;
    let record = null;
    if (hierarchy.valid && targetRecord && targetKey) {
      if (targetKey === currentKey) {
        record = cloneValue(targetRecord);
      } else if (!ancestors.has(targetKey)) {
        record = await resolveRecord(
          link.collection,
          targetRecord,
          ancestors,
          recordOverlay
        );
      }
    }
    return {
      collection: link.collection,
      ref: link.ref,
      record: hierarchy.valid ? record : null,
      ancestors: hierarchy.valid ? hierarchy.ancestors : []
    };
  }

  async function resolvedUrl(field, value, ancestors, recordOverlay) {
    const url = typeof value === "string" ? value : String(value ?? "");
    const link = parseInlineLinkUrl(url);
    const allowedCollections = field.internal_links?.collections ?? [];
    return {
      url,
      link:
        link && allowedCollections.includes(link.collection)
          ? await resolvedContentLink(link, ancestors, recordOverlay)
          : null
    };
  }

  async function resolvedMarkdown(field, value, ancestors, recordOverlay) {
    const markdown = typeof value === "string" ? value : String(value ?? "");
    const inlineReference = field.blocknote.inline_reference;
    const referenceCollection = inlineReference?.collection;
    const references = referenceCollection
      ? new Map(
          inlineReferenceOccurrencesInMarkdown(markdown, {
            collection: referenceCollection
          }).map(({ href, collection, ref }) => [
            href,
            { collection, ref }
          ])
        )
      : new Map();
    const resolvedReferenceEntries = await Promise.all(
      [...references].map(async ([href, reference]) => {
        const resolved = await resolvedReference(
          { widget: "reference", collection: referenceCollection },
          reference.ref,
          ancestors
        );
        return [
          href,
          {
            collection: referenceCollection,
            ref: reference.ref,
            record: resolved.record
          }
        ];
      })
    );

    const linkCollections = field.blocknote.internal_links?.collections ?? [];
    const links = new Map(
      inlineLinkOccurrencesInMarkdown(markdown, {
        collections: linkCollections
      }).map(({ href, collection, ref }) => [href, { collection, ref }])
    );
    const resolvedLinkEntries = await Promise.all(
      [...links].map(async ([href, link]) => [
        href,
        await resolvedContentLink(link, ancestors, recordOverlay)
      ])
    );

    return {
      markdown,
      references: Object.fromEntries(resolvedReferenceEntries),
      links: Object.fromEntries(resolvedLinkEntries)
    };
  }

  function hierarchyFieldValue(record, collection, fieldName, fallback) {
    const configuredField = collection.hierarchy?.[fieldName];
    if (!configuredField) return fallback;
    return (
      record?.properties?.[configuredField] ??
      record?.[configuredField] ??
      fallback
    );
  }

  async function resolvedHierarchyAncestors(
    collectionName,
    raw,
    recordOverlay
  ) {
    const collection = collectionFor(collectionName);
    if (!collection.hierarchy?.enabled) return { valid: true, ancestors: [] };
    const parentField = collection.hierarchy.parent_field;
    if (!parentField) return { valid: true, ancestors: [] };
    const valueField = collection.hierarchy.id_field || "id";
    const chain = [];
    const seen = new Set();
    const targetIdentity = hierarchyFieldValue(raw, collection, "id_field", raw.id);
    if (hasReferenceValue(targetIdentity)) {
      seen.add(scalarKey(targetIdentity));
    }
    let parentRef = hierarchyFieldValue(raw, collection, "parent_field", null);

    while (hasReferenceValue(parentRef)) {
      const parentKey = scalarKey(parentRef);
      if (!parentKey || seen.has(parentKey)) {
        return { valid: false, ancestors: [] };
      }
      seen.add(parentKey);
      const parentTarget = await referenceTarget(
        collectionName,
        parentRef,
        valueField,
        false
      );
      if (!parentTarget.record || !parentTarget.id) {
        return { valid: false, ancestors: [] };
      }
      const parentRecordKey = `${collectionName}:${parentTarget.id}`;
      const parentRecord =
        recordOverlay?.key === parentRecordKey
          ? recordOverlay.record
          : parentTarget.record;
      // Ancestors are route context, not another fully resolved content graph.
      // Keeping their complete stored records avoids recursively following an
      // ancestor's Markdown links back into the descendant currently resolving.
      chain.push(cloneValue(parentRecord));
      parentRef = hierarchyFieldValue(
        parentRecord,
        collection,
        "parent_field",
        null
      );
    }
    return { valid: true, ancestors: chain.reverse() };
  }

  async function resolvedMedia(value, widget, collectionName, mediaFolder) {
    const resolveUrl =
      widget === "image"
        ? sourceApi.resolveImageUrl
        : sourceApi.resolveMediaUrl;
    const context = { collection: collectionName, mediaFolder };
    if (widget === "file" && typeof value === "string") {
      return value ? await resolveUrl(value, context) : value;
    }
    if (widget === "image" && imageAsset(value)) {
      const image = cloneValue(value);
      image.src = await resolveUrl(value, context);
      return image;
    }
    return cloneValue(value);
  }

  async function resolveNode(node, collectionName, ancestors, recordOverlay) {
    if (!isMapping(node)) return cloneValue(node);
    const type = contentConfig.node_types?.[node.type];
    const fields = isMapping(type?.fields) ? type.fields : {};
    const properties = isMapping(node.properties) ? node.properties : {};
    const resolvedProperties = {};

    for (const [name, value] of Object.entries(properties)) {
      const field = fields[name];
      if (field?.widget === "reference") {
        resolvedProperties[name] = field.multiple === true
          ? await resolvedReferences(field, value, ancestors)
          : await resolvedReference(field, value, ancestors);
      } else if (field?.widget === "tags") {
        resolvedProperties[name] = await resolvedTags(field, value, ancestors);
      } else if (
        field?.widget === "url" &&
        isMapping(field.internal_links)
      ) {
        resolvedProperties[name] = await resolvedUrl(
          field,
          value,
          ancestors,
          recordOverlay
        );
      } else if (
        field?.widget === "markdown" &&
        (isMapping(field.blocknote?.inline_reference) ||
          isMapping(field.blocknote?.internal_links))
      ) {
        resolvedProperties[name] = await resolvedMarkdown(
          field,
          value,
          ancestors,
          recordOverlay
        );
      } else if (field?.widget === "file" || field?.widget === "image") {
        resolvedProperties[name] = field.widget === "image" && field.multiple === true
          ? await Promise.all(value.map(image => resolvedMedia(image, "image", collectionName, field.media_folder)))
          : await resolvedMedia(value, field.widget, collectionName, field.media_folder);
      } else {
        resolvedProperties[name] = cloneValue(value);
      }
    }

    const slots = {};
    for (const [slotName, children] of Object.entries(node.slots ?? {})) {
      slots[slotName] = Array.isArray(children)
        ? await Promise.all(
            children.map((child) =>
              resolveNode(child, collectionName, ancestors, recordOverlay)
            )
          )
        : cloneValue(children);
    }

    return {
      ...cloneValue(node),
      properties: resolvedProperties,
      slots
    };
  }

  async function resolveRecord(
    collectionName,
    raw,
    ancestors = new Set(),
    recordOverlay = null
  ) {
    const key = `${collectionName}:${raw.id}`;
    if (ancestors.has(key)) return null;
    const nextAncestors = new Set(ancestors).add(key);
    const nextOverlay = recordOverlay ?? { key, record: raw };
    return resolveNode(raw, collectionName, nextAncestors, nextOverlay);
  }

  async function resolvedRecord(collectionName, id) {
    const key = `${collectionName}:${id}`;
    if (!resolvedRecordCache.has(key)) {
      const pending = rawRecord(collectionName, id)
        .then((raw) =>
          raw ? resolveRecord(collectionName, raw) : null
        )
        .then((record) => (record ? freezeValue(record) : null))
        .catch((error) => {
          resolvedRecordCache.delete(key);
          throw error;
        });
      resolvedRecordCache.set(key, pending);
    }
    return resolvedRecordCache.get(key);
  }

  async function resolvedGlobals(overlayCollection, overlayRecord) {
    const entries = await Promise.all(
      Object.entries(contentConfig.collections).filter(([, collection]) =>
        isSingletonCollection(collection)
      ).map(async ([name]) => {
        const records = await rawList(name);
        const item = name === overlayCollection && overlayRecord
          ? overlayRecord
          : records[0] ? await resolvedRecord(name, records[0].id) : null;
        return [name, item];
      })
    );
    return Object.fromEntries(entries);
  }

  async function getSingleton(collectionName) {
    const collection = collectionFor(collectionName);
    if (!isSingletonCollection(collection)) {
      throw new Error(`Collection "${collectionName}" is not a singleton.`);
    }
    const entries = await rawList(collectionName);
    return entries[0] ? get(collectionName, entries[0].id) : null;
  }

  async function get(collectionName, idOrRecord) {
    const collection = collectionFor(collectionName);
    const item = isCompleteRecord(idOrRecord)
      ? freezeValue(await resolveRecord(collectionName, idOrRecord))
      : await resolvedRecord(collectionName, idOrRecord);
    return item
      ? freezeValue({
          config: contentConfig,
          collection,
          item,
          globals: await resolvedGlobals(collectionName, item)
        })
      : null;
  }

  async function list(collectionName) {
    const collection = collectionFor(collectionName);
    if (!resolvedListCache.has(collectionName)) {
      const pending = rawList(collectionName)
        .then((entries) =>
          Promise.all(
            entries.flatMap((entry) =>
              typeof entry?.id === "string"
                ? [resolvedRecord(collectionName, entry.id)]
                : []
            )
          )
        )
        .then(async (items) =>
          freezeValue({
            config: contentConfig,
            collection,
            items: items.filter(Boolean),
            globals: await resolvedGlobals()
          })
        )
        .catch((error) => {
          resolvedListCache.delete(collectionName);
          throw error;
        });
      resolvedListCache.set(collectionName, pending);
    }
    return resolvedListCache.get(collectionName);
  }

  return Object.freeze({
    config: () => contentConfig,
    get,
    getSingleton,
    list
  });
}

export { createContentAdapter };
