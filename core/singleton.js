/** Shared singleton policy for browser, filesystem readers and the API service. */
export function isSingletonCollection(collection) {
  return collection?.singleton === true;
}

function singletonError(collection, message, status) {
  const error = new Error(`Singleton collection "${collection.name || collection.label || collection.node_type}" ${message}`);
  error.status = status;
  return error;
}

export function validateCollectionCardinality(collection, count, status = 409) {
  if (isSingletonCollection(collection) && count > 1) {
    throw singletonError(collection, "must contain at most one record.", status);
  }
}

export function assertCollectionOperation(collection, operation, count = 0) {
  if (!isSingletonCollection(collection)) return;
  validateCollectionCardinality(collection, count);
  if (operation === "create" && count !== 0) {
    throw singletonError(collection, "already has a record; edit it instead.", 409);
  }
  if (["delete", "rename"].includes(operation)) {
    throw singletonError(collection, `does not support ${operation}.`, 409);
  }
}
