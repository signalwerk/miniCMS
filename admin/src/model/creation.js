// `disabled: true` on a collection or content type withdraws it from every
// "add new" offer in the editor. Existing records and nodes stay fully
// editable, and the API, validation, and rendering ignore the flag.

function isCreationDisabled(definition) {
  return definition?.disabled === true;
}

// The type names a creation menu may offer.
function creatableTypeNames(typeNames, nodeTypes) {
  return (typeNames ?? []).filter(
    (typeName) => !isCreationDisabled(nodeTypes?.[typeName])
  );
}

// Whether a new record of `typeName` may be created in `collection`.
function canCreateRecord(collection, nodeTypes, typeName) {
  return Boolean(
    collection &&
      !isCreationDisabled(collection) &&
      typeName &&
      !isCreationDisabled(nodeTypes?.[typeName])
  );
}

export { canCreateRecord, creatableTypeNames, isCreationDisabled };
