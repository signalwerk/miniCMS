import {
  assertSafeName,
  assertCollectionOperation,
  validateCollectionCardinality,
  contentError,
  dumpYaml,
  hierarchyValue,
  normalizeRepositoryPath,
  parseYaml,
  summarizeRecord,
  validateSourceConfig,
  validateRecord
} from "../../../core/content.js";
import {
  configuredMediaFolders,
  imageAsset,
  imageAssetMediaPath,
  mediaAcceptErrorMessage,
  mediaFileMatchesAccept,
  mediaFilenameWithSuffix,
  normalizedMediaFilename,
  recordMediaStoragePaths,
  sha256Hex,
  uploadFieldAccept
} from "../../../core/media.js";
import {
  isRemoteCollection,
  migrateRecordSchemaKeys,
  normalizeSchemaRenames
} from "../../../core/connectors.js";
import { createGitHubAuth } from "./github-auth.js";
import { recordFileStem, recordIdFromFileStem } from "../../../core/slug.js";

const API_VERSION = "2026-03-10";
const CI_SKIP_MARKER = "[ci skip]";
const CI_SKIP_PATTERN = /\[ci skip\]/i;

function normalizeMediaRepositoryPath(value) {
  if (typeof value !== "string" || !value || value.includes("\\")) {
    throw contentError(400, "Invalid media path.");
  }
  const normalized = value.replace(/^\/+|\/+$/g, "");
  const segments = normalized.split("/");
  const filename = normalizedMediaFilename(segments.at(-1));
  if (
    segments.length < 2 ||
    !filename ||
    filename !== segments.at(-1) ||
    segments.slice(0, -1).some(
      (segment) => !segment || !/^[a-z0-9._-]+$/i.test(segment)
    )
  ) {
    throw contentError(400, "Invalid media path.");
  }
  return [...segments.slice(0, -1), filename].join("/");
}

function deploymentCommitMessage(message, skipDeployments) {
  const value = String(message);
  return skipDeployments && !CI_SKIP_PATTERN.test(value)
    ? `${value} ${CI_SKIP_MARKER}`
    : value;
}

function encodePath(value) {
  return String(value)
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function decodeBase64(value) {
  return new TextDecoder().decode(decodeBase64Bytes(value));
}

function decodeBase64Bytes(value) {
  const binary = atob(String(value).replace(/\s/g, ""));
  return Uint8Array.from(binary, (character) =>
    character.charCodeAt(0)
  );
}

function encodeBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function recordTimestamp(commit) {
  return (
    commit?.commit?.author?.date ||
    commit?.commit?.committer?.date ||
    commit?.author?.date ||
    commit?.committer?.date ||
    null
  );
}

function renamedSourceName(renames, target) {
  return Object.entries(renames).find(([, name]) => name === target)?.[0] ?? target;
}

function collectionFolderMoves(currentConfig, nextConfig, schemaRenames) {
  const moves = [];
  for (const [name, nextCollection] of Object.entries(
    nextConfig.collections ?? {}
  )) {
    const sourceName = renamedSourceName(schemaRenames.collections, name);
    const currentCollection = currentConfig.collections?.[sourceName];
    if (
      !currentCollection ||
      isRemoteCollection(currentCollection) ||
      isRemoteCollection(nextCollection)
    ) {
      continue;
    }
    const from = normalizeRepositoryPath(
      currentCollection.folder,
      `Collection "${sourceName}" folder`
    );
    const to = normalizeRepositoryPath(
      nextCollection.folder,
      `Collection "${name}" folder`
    );
    if (from === to) continue;
    if (from.startsWith(`${to}/`) || to.startsWith(`${from}/`)) {
      throw contentError(
        400,
        `Collection "${name}" folder cannot move into or contain its previous folder.`
      );
    }
    moves.push({ collection: name, sourceCollection: sourceName, from, to });
  }
  return moves;
}

function newConcreteCollectionFolders(
  currentConfig,
  nextConfig,
  schemaRenames
) {
  const additions = [];
  for (const [name, definition] of Object.entries(
    nextConfig.collections ?? {}
  )) {
    if (isRemoteCollection(definition)) continue;
    const sourceName = renamedSourceName(schemaRenames.collections, name);
    if (currentConfig.collections?.[sourceName]) continue;
    additions.push({
      collection: name,
      folder: normalizeRepositoryPath(
        definition.folder,
        `Collection "${name}" folder`
      )
    });
  }
  return additions;
}

function assertNewCollectionFoldersAvailable(entries, additions) {
  for (const addition of additions) {
    const collision = entries.find((entry) => {
      return (
        pathWithin(entry.path, addition.folder) ||
        (entry.type !== "tree" && pathWithin(addition.folder, entry.path))
      );
    });
    if (collision) {
      throw contentError(
        409,
        `New collection "${addition.collection}" folder destination conflicts with "${collision.path}".`
      );
    }
  }
}

function pathWithin(path, directory) {
  return path === directory || path.startsWith(`${directory}/`);
}

function movedTreeChanges(entries, moves) {
  const sourceFolders = moves.map(({ from }) => from);
  const targetPaths = new Set();
  const additions = [];
  const deletions = [];

  for (const move of moves) {
    for (const entry of entries) {
      if (!pathWithin(entry.path, move.from) || entry.type === "tree") continue;
      if (entry.type !== "blob") {
        throw contentError(
          409,
          `Collection "${move.collection}" folder contains unsupported Git entry "${entry.path}".`
        );
      }
      const suffix = entry.path.slice(move.from.length);
      const targetPath = `${move.to}${suffix}`;
      if (targetPaths.has(targetPath)) {
        throw contentError(409, `Collection folder moves collide at "${targetPath}".`);
      }
      targetPaths.add(targetPath);
      additions.push({
        path: targetPath,
        mode: entry.mode,
        type: "blob",
        sha: entry.sha
      });
      deletions.push({
        path: entry.path,
        mode: entry.mode,
        type: "blob",
        delete: true
      });
    }
  }

  for (const move of moves) {
    const collision = entries.find((entry) => {
      const destinationOverlap =
        pathWithin(entry.path, move.to) ||
        (entry.type !== "tree" && pathWithin(move.to, entry.path));
      if (!destinationOverlap) return false;
      return !sourceFolders.some((source) => pathWithin(entry.path, source));
    });
    if (collision) {
      throw contentError(
        409,
        `Collection "${move.collection}" folder destination conflicts with "${collision.path}".`
      );
    }
  }

  const changes = new Map(
    deletions.map((change) => [change.path, change])
  );
  for (const addition of additions) changes.set(addition.path, addition);
  return [...changes.values()];
}

function directRecordEntry(entry, collection) {
  if (entry.type !== "blob") return false;
  const extension = collectionExtension(collection);
  const prefix = `${collection.folder}/`;
  if (!entry.path.startsWith(prefix)) return false;
  const relative = entry.path.slice(prefix.length);
  return !relative.includes("/") && relative.endsWith(`.${extension}`);
}

function collectionExtension(collection) {
  return String(collection?.extension || "yml").replace(/^\./, "");
}

function extensionMigrationSourceNames(current, next, schemaRenames) {
  const sources = new Set();
  for (const [sourceName, sourceDefinition] of Object.entries(
    current.collections ?? {}
  )) {
    if (isRemoteCollection(sourceDefinition)) continue;
    const targetName = schemaRenames.collections[sourceName] ?? sourceName;
    const targetDefinition = next.collections?.[targetName];
    if (!targetDefinition || isRemoteCollection(targetDefinition)) continue;
    if (
      collectionExtension(sourceDefinition) !==
      collectionExtension(targetDefinition)
    ) {
      sources.add(sourceName);
    }
  }
  return sources;
}

function recordMigrationSourceNames(current, next, schemaRenames) {
  const sources = extensionMigrationSourceNames(
    current,
    next,
    schemaRenames
  );
  const migrateEveryRecord =
    Object.keys(schemaRenames.node_types).length > 0 ||
    Object.keys(schemaRenames.collections).length > 0;
  if (!migrateEveryRecord) return sources;
  for (const [sourceName, sourceDefinition] of Object.entries(
    current.collections ?? {}
  )) {
    if (isRemoteCollection(sourceDefinition)) continue;
    const targetName = schemaRenames.collections[sourceName] ?? sourceName;
    const targetDefinition = next.collections?.[targetName];
    if (!targetDefinition || isRemoteCollection(targetDefinition)) continue;
    sources.add(sourceName);
  }
  return sources;
}

function directCollectionPath(path, collection) {
  const prefix = `${collection.folder}/`;
  if (!path.startsWith(prefix)) return false;
  const relative = path.slice(prefix.length);
  return (
    !relative.includes("/") &&
    relative.endsWith(`.${collectionExtension(collection)}`)
  );
}

function movedRepositoryPath(path, moves) {
  const move = moves.find(({ from }) => pathWithin(path, from));
  return move ? `${move.to}${path.slice(move.from.length)}` : path;
}

function createGitHubAdapter({
  config: bootstrapConfig,
  connector,
  fetchImpl = fetch,
  auth: suppliedAuth,
  windowObject,
  storage
}) {
  validateSourceConfig(bootstrapConfig);
  const [owner, repository] = connector.repo.split("/");
  const branch = connector.branch || "main";
  const configPath = "cms.config.yml";
  const apiRoot = String(
    connector.api_root || "https://api.github.com"
  ).replace(/\/+$/, "");
  const repositoryApi = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`;
  const auth =
    suppliedAuth ||
    createGitHubAuth({
      baseUrl: connector.base_url,
      repository: connector.repo,
      ...(windowObject ? { windowObject } : {}),
      ...(storage ? { storage } : {})
    });
  const listeners = new Set();
  const recordCache = new Map();
  let currentConfig = bootstrapConfig;
  let currentConfigBlobSha;
  let lastCommitSha = "";
  let skipDeployments = false;
  let writeTail = Promise.resolve();
  let loginPromise = null;
  let currentSession = {
    authenticated: Boolean(auth.getToken()),
    authenticationRequired: true,
    label: auth.getToken() ? "GitHub" : "Sign in",
    provider: "github",
    repository: connector.repo,
    branch
  };

  function emitSession(nextSession) {
    currentSession = nextSession;
    for (const listener of listeners) listener(currentSession);
  }

  async function login() {
    if (loginPromise) return loginPromise;
    loginPromise = (async () => {
      await auth.login();
      let user = null;
      try {
        user = await githubRequest("/user", { authRequired: true });
      } catch (error) {
        if (!auth.getToken()) throw error;
        // The repository token remains useful if profile loading is unavailable.
      }
      const session = {
        authenticated: true,
        authenticationRequired: true,
        label: user?.login || "GitHub",
        login: user?.login,
        avatarUrl: user?.avatar_url,
        provider: "github",
        repository: connector.repo,
        branch
      };
      emitSession(session);
      return session;
    })();
    try {
      return await loginPromise;
    } finally {
      loginPromise = null;
    }
  }

  function logout() {
    auth.logout();
    emitSession({
      authenticated: false,
      authenticationRequired: true,
      label: "Sign in",
      provider: "github",
      repository: connector.repo,
      branch
    });
  }

  async function ensureAuthenticated() {
    if (!auth.getToken()) await login();
  }

  function enqueueWrite(operation) {
    const result = writeTail.then(operation, operation);
    writeTail = result.then(
      () => undefined,
      () => undefined
    );
    return result;
  }

  async function githubRequest(
    path,
    { method = "GET", body, authRequired = false, headers = {} } = {}
  ) {
    let token = auth.getToken();
    if (authRequired && !token) {
      await login();
      token = auth.getToken();
    }
    const response = await fetchImpl(`${apiRoot}${path}`, {
      method,
      headers: {
        accept: "application/vnd.github+json",
        "x-github-api-version": API_VERSION,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...headers
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {})
    });
    if (response.status === 204) return null;
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 401 && token) logout();
      const error = contentError(
        response.status,
        result?.message || `GitHub request failed with status ${response.status}.`
      );
      error.github = result;
      throw error;
    }
    return result;
  }

  async function readRepositoryFile(path, { media = false } = {}) {
    const normalized = media
      ? normalizeMediaRepositoryPath(path)
      : normalizeRepositoryPath(path);
    const query = new URLSearchParams({ ref: branch });
    const result = await githubRequest(
      `${repositoryApi}/contents/${encodePath(normalized)}?${query}`
    );
    if (Array.isArray(result) || result?.type !== "file") {
      throw contentError(404, `Repository file "${normalized}" does not exist.`);
    }
    if (result.encoding !== "base64" || typeof result.content !== "string") {
      const blob = await githubRequest(
        `${repositoryApi}/git/blobs/${encodeURIComponent(result.sha)}`
      );
      return {
        path: normalized,
        sha: result.sha,
        text: decodeBase64(blob.content)
      };
    }
    return {
      path: normalized,
      sha: result.sha,
      text: decodeBase64(result.content)
    };
  }

  async function listDirectory(path) {
    const normalized = normalizeRepositoryPath(path);
    const query = new URLSearchParams({ ref: branch });
    try {
      const result = await githubRequest(
        `${repositoryApi}/contents/${encodePath(normalized)}?${query}`
      );
      return Array.isArray(result) ? result : [];
    } catch (error) {
      if (error.status === 404) return [];
      throw error;
    }
  }

  async function lastCommitForPath(path) {
    const query = new URLSearchParams({
      sha: branch,
      path,
      per_page: "1"
    });
    try {
      const commits = await githubRequest(
        `${repositoryApi}/commits?${query.toString()}`
      );
      return commits?.[0] || null;
    } catch {
      return null;
    }
  }

  async function repositorySnapshot() {
    const refPath = `${repositoryApi}/git/ref/heads/${encodePath(branch)}`;
    const reference = await githubRequest(refPath, { authRequired: true });
    const parentSha = reference.object.sha;
    const parentCommit = await githubRequest(
      `${repositoryApi}/git/commits/${encodeURIComponent(parentSha)}`,
      { authRequired: true }
    );
    return { parentSha, parentCommit };
  }

  async function snapshotTree(snapshot, { recursive = false } = {}) {
    const query = recursive ? "?recursive=1" : "";
    const result = await githubRequest(
      `${repositoryApi}/git/trees/${encodeURIComponent(snapshot.parentCommit.tree.sha)}${query}`,
      { authRequired: true }
    );
    if (result?.truncated || !Array.isArray(result?.tree)) {
      throw contentError(
        409,
        "The repository tree is too large to update configuration safely."
      );
    }
    return result.tree;
  }

  async function snapshotBlobText(entry) {
    const result = await githubRequest(
      `${repositoryApi}/git/blobs/${encodeURIComponent(entry.sha)}`,
      { authRequired: true }
    );
    if (result?.encoding !== "base64" || typeof result.content !== "string") {
      throw contentError(
        502,
        `GitHub did not return record blob "${entry.path}" as base64.`
      );
    }
    return decodeBase64(result.content);
  }

  function assertCurrentConfigBlob(entries) {
    const entry = entries.find(({ path }) => path === configPath);
    const matches =
      currentConfigBlobSha === null
        ? !entry
        : entry?.type === "blob" && entry.sha === currentConfigBlobSha;
    if (!matches) {
      throw contentError(
        409,
        `The ${branch} configuration changed while you were editing. Reload and try again.`
      );
    }
  }

  async function schemaMigrationChanges({
    current,
    next,
    schemaRenames,
    entries,
    moves,
    sourceNames,
    extensionSourceNames
  }) {
    if (!sourceNames.size) return [];

    const tasks = [];
    for (const [sourceName, sourceDefinition] of Object.entries(
      current.collections ?? {}
    )) {
      if (isRemoteCollection(sourceDefinition)) continue;
      if (!sourceNames.has(sourceName)) continue;
      const targetName = schemaRenames.collections[sourceName] ?? sourceName;
      const targetDefinition = next.collections?.[targetName];
      if (!targetDefinition || isRemoteCollection(targetDefinition)) continue;
      const sourceCollection = {
        name: sourceName,
        ...sourceDefinition,
        folder: normalizeRepositoryPath(
          sourceDefinition.folder,
          `Collection "${sourceName}" folder`
        )
      };
      const targetCollection = {
        name: targetName,
        ...targetDefinition,
        folder: normalizeRepositoryPath(
          targetDefinition.folder,
          `Collection "${targetName}" folder`
        )
      };
      for (const entry of entries) {
        if (!directRecordEntry(entry, sourceCollection)) continue;
        tasks.push({
          entry,
          sourceName,
          sourceCollection,
          targetCollection
        });
      }
    }

    const records = [];
    const concurrency = 8;
    for (let offset = 0; offset < tasks.length; offset += concurrency) {
      const chunk = tasks.slice(offset, offset + concurrency);
      const settled = await Promise.allSettled(
        chunk.map(
          async ({
            entry,
            sourceName,
            sourceCollection,
            targetCollection
          }) => {
            let record;
            try {
              record = parseYaml(await snapshotBlobText(entry));
              validateRecord(record, sourceCollection, current, 409);
            } catch (error) {
              if (error?.status) throw error;
              throw contentError(
                409,
                `Collection "${sourceName}" record "${entry.path}" cannot be migrated: ${error.message || error}`
              );
            }
            assertRecordFileId(entry.path, record);
            const migrated = migrateRecordSchemaKeys(
              record,
              current,
              next,
              schemaRenames,
              { storage: "github" }
            );
            validateRecord(migrated, targetCollection, next, 409);
            return {
              sourceName,
              sourcePath: entry.path,
              targetPath: recordPath(targetCollection, recordStem(entry.path)),
              record,
              migrated
            };
          }
        )
      );
      const failure = settled.find(({ status }) => status === "rejected");
      if (failure) throw failure.reason;
      records.push(
        ...settled.map(({ value }) => value)
      );
    }

    const sourcePaths = new Set(records.map(({ sourcePath }) => sourcePath));
    const targetPaths = new Set();
    for (const { sourcePath, targetPath } of records) {
      if (targetPaths.has(targetPath)) {
        throw contentError(
          409,
          `Schema migration records collide at "${targetPath}".`
        );
      }
      targetPaths.add(targetPath);
      if (targetPath === sourcePath || sourcePaths.has(targetPath)) continue;
      const collision = entries.find(
        (entry) =>
          entry.path === targetPath &&
          !(
            entry.type === "blob" &&
            moves.some(({ from }) => pathWithin(entry.path, from))
          )
      );
      if (collision) {
        throw contentError(
          409,
          `Schema migration destination conflicts with "${collision.path}".`
        );
      }
    }

    for (const sourceName of extensionSourceNames) {
      const targetName = schemaRenames.collections[sourceName] ?? sourceName;
      const targetDefinition = next.collections[targetName];
      const targetCollection = {
        name: targetName,
        ...targetDefinition,
        folder: normalizeRepositoryPath(
          targetDefinition.folder,
          `Collection "${targetName}" folder`
        )
      };
      const plannedTargets = new Set(
        records
          .filter((record) => record.sourceName === sourceName)
          .map((record) => record.targetPath)
      );
      const adopted = entries
        .map((entry) => ({
          entry,
          finalPath: movedRepositoryPath(entry.path, moves)
        }))
        .find(({ finalPath }) =>
          directCollectionPath(finalPath, targetCollection)
        );
      if (!adopted) continue;
      if (plannedTargets.has(adopted.finalPath)) {
        throw contentError(
          409,
          `Schema migration destination conflicts with "${adopted.finalPath}".`
        );
      }
      throw contentError(
        409,
        `Changing collection "${targetName}" extension would adopt existing record path "${adopted.finalPath}".`
      );
    }

    const changes = [];
    for (const { sourcePath, targetPath, record, migrated } of records) {
      if (
        sourcePath === targetPath &&
        JSON.stringify(record) === JSON.stringify(migrated)
      ) {
        continue;
      }
      if (sourcePath !== targetPath) {
        changes.push({ path: sourcePath, delete: true });
      }
      const intermediatePath = movedRepositoryPath(sourcePath, moves);
      if (
        intermediatePath !== sourcePath &&
        intermediatePath !== targetPath
      ) {
        changes.push({ path: intermediatePath, delete: true });
      }
      changes.push({ path: targetPath, text: dumpYaml(migrated) });
    }
    return changes;
  }

  async function createTextBlob(source) {
    const blob = await githubRequest(`${repositoryApi}/git/blobs`, {
      method: "POST",
      authRequired: true,
      body: {
        content: source,
        encoding: "utf-8"
      }
    });
    if (typeof blob?.sha !== "string" || !blob.sha) {
      throw contentError(502, "GitHub did not return a configuration blob.");
    }
    return blob.sha;
  }

  async function publishCommit({
    parentSha,
    treeSha,
    message,
    skip = skipDeployments
  }) {
    const nextCommit = await githubRequest(`${repositoryApi}/git/commits`, {
      method: "POST",
      authRequired: true,
      body: {
        message: deploymentCommitMessage(message, skip),
        tree: treeSha,
        parents: [parentSha]
      }
    });
    try {
      await githubRequest(
        `${repositoryApi}/git/refs/heads/${encodePath(branch)}`,
        {
          method: "PATCH",
          authRequired: true,
          body: {
            sha: nextCommit.sha,
            force: false
          }
        }
      );
    } catch (error) {
      if ([409, 422].includes(error.status)) {
        throw contentError(
          409,
          `The ${branch} branch changed while you were editing. Reload and try again.`
        );
      }
      throw error;
    }
    lastCommitSha = nextCommit.sha;
    return {
      sha: nextCommit.sha,
      updatedAt: recordTimestamp(nextCommit) || new Date().toISOString()
    };
  }

  async function commitChanges(changes, message, suppliedSnapshot) {
    const { parentSha, parentCommit } =
      suppliedSnapshot ?? (await repositorySnapshot());

    const tree = await Promise.all(
      changes.map(async (change) => {
        const path = change.media
          ? normalizeMediaRepositoryPath(change.path)
          : normalizeRepositoryPath(change.path);
        if (change.delete) {
          return {
            path,
            mode: change.mode || "100644",
            type: change.type || "blob",
            sha: null
          };
        }
        if (change.sha) {
          return {
            path,
            mode: change.mode || "100644",
            type: change.type || "blob",
            sha: change.sha
          };
        }
        if (change.bytes) {
          const blob = await githubRequest(`${repositoryApi}/git/blobs`, {
            method: "POST",
            authRequired: true,
            body: {
              content: encodeBase64(change.bytes),
              encoding: "base64"
            }
          });
          return {
            path,
            mode: "100644",
            type: "blob",
            sha: blob.sha
          };
        }
        return {
          path,
          mode: "100644",
          type: "blob",
          content: String(change.text ?? "")
        };
      })
    );

    const nextTree = await githubRequest(`${repositoryApi}/git/trees`, {
      method: "POST",
      authRequired: true,
      body: {
        base_tree: parentCommit.tree.sha,
        tree
      }
    });
    return publishCommit({
      parentSha,
      treeSha: nextTree.sha,
      message
    });
  }

  async function updateDeploymentSkipping(value, { resume = true } = {}) {
    const next = value === true;
    if (next === skipDeployments) return;
    if (next) {
      skipDeployments = true;
      return;
    }
    if (!resume) {
      skipDeployments = false;
      return;
    }

    const snapshot = await repositorySnapshot();
    if (CI_SKIP_PATTERN.test(snapshot.parentCommit.message || "")) {
      await publishCommit({
        parentSha: snapshot.parentSha,
        treeSha: snapshot.parentCommit.tree.sha,
        message: "Resume deployments",
        skip: false
      });
    }
    skipDeployments = false;
  }

  async function loadConfig() {
    try {
      const source = await readRepositoryFile(configPath);
      currentConfig = validateSourceConfig(parseYaml(source.text));
      currentConfigBlobSha = source.sha;
    } catch (error) {
      if (error.status !== 404 || auth.getToken()) throw error;
      currentConfig = validateSourceConfig(bootstrapConfig);
      currentConfigBlobSha = null;
    }
    return currentConfig;
  }

  async function ensureConfig() {
    return currentConfig || loadConfig();
  }

  async function collectionConfiguration(name) {
    assertSafeName(name, "collection name");
    const config = await ensureConfig();
    const configured = config.collections?.[name];
    if (!configured) {
      throw contentError(404, `Collection "${name}" does not exist.`);
    }
    return {
      config,
      collection: {
        name,
        ...configured,
        folder: normalizeRepositoryPath(
          configured.folder,
          `Collection "${name}" folder`
        )
      }
    };
  }

  function recordPath(collection, stem) {
    assertSafeName(stem, "record filename");
    const extension = collectionExtension(collection);
    return `${collection.folder}/${stem}.${extension}`;
  }

  function recordStem(path) {
    return path.split("/").pop().replace(/\.(?:ya?ml)$/i, "");
  }

  function assertRecordFileId(path, record) {
    if (recordIdFromFileStem(recordStem(path)) !== record?.id) {
      throw contentError(
        409,
        `Record file "${path}" does not end with its id "${record?.id ?? ""}".`
      );
    }
  }

  async function recordFiles(collection) {
    const files = (await listDirectory(collection.folder)).filter(
      (entry) => entry.type === "file" && /\.(?:ya?ml)$/i.test(entry.name)
    );
    validateCollectionCardinality(collection, files.length);
    return files;
  }

  async function singletonWriteSnapshot(collection, operation) {
    if (!collection.singleton) return undefined;
    const snapshot = await repositorySnapshot();
    const entries = await snapshotTree(snapshot, { recursive: true });
    assertCurrentConfigBlob(entries);
    assertCollectionOperation(collection, operation,
      entries.filter((entry) => directRecordEntry(entry, collection)).length);
    return snapshot;
  }

  // Record files are named `<slug>-<id>` (or `<id>`), so a record is found by
  // listing file names once and reading only the matching file.
  async function locateRecordPath(collection, id) {
    assertSafeName(id, "record id");
    if (collection.singleton) await recordFiles(collection);
    const prefix = `${collection.folder}/`;
    for (const path of recordCache.keys()) {
      if (
        path.startsWith(prefix) &&
        !path.slice(prefix.length).includes("/") &&
        recordIdFromFileStem(recordStem(path)) === id
      ) {
        return path;
      }
    }
    const matches = (await recordFiles(collection)).filter(
      (entry) => recordIdFromFileStem(recordStem(entry.path)) === id
    );
    if (matches.length > 1) {
      throw contentError(409, `Record id "${id}" is used by more than one file.`);
    }
    return matches[0]?.path ?? null;
  }

  async function readRecord(collection, id) {
    let path = await locateRecordPath(collection, id);
    let source = null;
    if (path) {
      try {
        source = await readRepositoryFile(path);
      } catch (error) {
        if (error.status !== 404) throw error;
        recordCache.delete(path);
        path = await locateRecordPath(collection, id);
        source = path ? await readRepositoryFile(path) : null;
      }
    }
    if (!source) throw contentError(404, `Record "${id}" does not exist.`);
    const record = parseYaml(source.text);
    assertRecordFileId(path, record);
    recordCache.set(path, {
      ...(recordCache.get(path) ?? {}),
      record,
      sha: source.sha,
      filename: recordStem(path)
    });
    return { record, path };
  }

  async function list(collectionName) {
    const { collection } = await collectionConfiguration(collectionName);
    const entries = await recordFiles(collection);
    const items = await Promise.all(
      entries.map(async (entry) => {
        const [source, commit] = await Promise.all([
          readRepositoryFile(entry.path),
          lastCommitForPath(entry.path)
        ]);
        const record = parseYaml(source.text);
        assertRecordFileId(entry.path, record);
        const metadata = {
          created_at: null,
          updated_at: recordTimestamp(commit),
          filename: recordStem(entry.path)
        };
        recordCache.set(entry.path, {
          record,
          sha: source.sha,
          ...metadata
        });
        return summarizeRecord(record, metadata, collection);
      })
    );
    const ids = new Set();
    for (const item of items) {
      if (ids.has(item.id)) {
        throw contentError(409, `Record id "${item.id}" is used by more than one file.`);
      }
      ids.add(item.id);
    }
    items.sort((left, right) =>
      left.order - right.order || left.title.localeCompare(right.title)
    );
    return { collection: collection.name, items };
  }

  async function save(collectionName, record) {
    await ensureAuthenticated();
    const { config, collection } =
      await collectionConfiguration(collectionName);
    validateRecord(record, collection, config);
    const snapshot = await singletonWriteSnapshot(collection, "save");
    const path = await locateRecordPath(collection, record.id);
    if (!path) throw contentError(404, `Record "${record.id}" does not exist.`);
    const cached = recordCache.get(path);
    const commit = await commitChanges(
      [{ path, text: dumpYaml(record) }],
      `Update ${collection.label_singular || collection.name} ${recordStem(path)}`,
      snapshot
    );
    const metadata = {
      created_at: cached ? cached.created_at : commit.updatedAt,
      updated_at: commit.updatedAt,
      filename: recordStem(path)
    };
    recordCache.set(path, { record, ...metadata });
    return {
      saved: true,
      item: summarizeRecord(record, metadata, collection)
    };
  }

  async function create(collectionName, record) {
    await ensureAuthenticated();
    const { config, collection } =
      await collectionConfiguration(collectionName);
    validateRecord(record, collection, config);
    const snapshot = await singletonWriteSnapshot(collection, "create");
    if (await locateRecordPath(collection, record.id)) {
      throw contentError(409, `Record "${record.id}" already exists.`);
    }
    const stem = recordFileStem(record.id, collection, {
      fields: record.properties
    });
    const path = recordPath(collection, stem);
    const commit = await commitChanges(
      [{ path, text: dumpYaml(record) }],
      `Create ${collection.label_singular || collection.name} ${stem}`,
      snapshot
    );
    const metadata = {
      created_at: commit.updatedAt,
      updated_at: commit.updatedAt,
      filename: stem
    };
    recordCache.set(path, { record, ...metadata });
    return {
      saved: true,
      item: summarizeRecord(record, metadata, collection)
    };
  }

  // Re-render the slug part of a record's filename from its current fields.
  async function rename(collectionName, id) {
    await ensureAuthenticated();
    const { collection } = await collectionConfiguration(collectionName);
    assertCollectionOperation(collection, "rename");
    const { record, path: oldPath } = await readRecord(collection, id);
    const stem = recordFileStem(record.id, collection, {
      fields: record.properties
    });
    const nextPath = recordPath(collection, stem);
    const oldMetadata = recordCache.get(oldPath);
    if (nextPath === oldPath) {
      return {
        saved: false,
        record,
        item: summarizeRecord(record, oldMetadata, collection)
      };
    }
    const commit = await commitChanges(
      [
        { path: nextPath, text: dumpYaml(record) },
        { path: oldPath, delete: true }
      ],
      `Rename ${collection.label_singular || collection.name} ${recordStem(oldPath)} to ${stem}`
    );
    const metadata = {
      created_at: oldMetadata ? oldMetadata.created_at : commit.updatedAt,
      updated_at: commit.updatedAt,
      filename: stem
    };
    recordCache.delete(oldPath);
    recordCache.set(nextPath, { record, ...metadata });
    return {
      saved: true,
      record,
      item: summarizeRecord(record, metadata, collection)
    };
  }

  async function mediaPathsUsedByOtherRecords(
    config,
    deletingCollection,
    deletingId,
    loadedDeletingItems
  ) {
    const used = new Set();
    for (const [name, definition] of Object.entries(config.collections ?? {})) {
      if (isRemoteCollection(definition)) continue;
      const result = name === deletingCollection && loadedDeletingItems
        ? loadedDeletingItems
        : await list(name);
      for (const item of result.items ?? []) {
        if (name === deletingCollection && item.id === deletingId) continue;
        const path = recordPath(definition, item.filename);
        const record = recordCache.get(path)?.record ??
          (await readRecord(definition, item.id)).record;
        for (const mediaPath of recordMediaStoragePaths(record, config, {
          storage: "github",
          collection: name
        })) {
          used.add(mediaPath);
        }
      }
    }
    return used;
  }

  async function remove(collectionName, id) {
    await ensureAuthenticated();
    const { config, collection } = await collectionConfiguration(collectionName);
    assertCollectionOperation(collection, "delete");
    const { record, path } = await readRecord(collection, id);
    const deletingHierarchyId = hierarchyValue(
      record,
      collection,
      "id_field",
      record.id
    );
    const collectionItems = await list(collectionName);
    if (
      collectionItems.items.some(
        (item) => item.id !== id && item.parent === deletingHierarchyId
      )
    ) {
      throw contentError(
        409,
        `Record "${id}" still has child records. Move or delete them first.`
      );
    }
    const mediaPaths = collection.delete_files_with_record
      ? recordMediaStoragePaths(record, config, {
          storage: "github",
          collection: collectionName
        })
      : [];
    const usedMediaPaths = mediaPaths.length
      ? await mediaPathsUsedByOtherRecords(
          config,
          collectionName,
          id,
          collectionItems
        )
      : new Set();
    const existingMediaPaths = [];
    for (const mediaPath of mediaPaths) {
      if (usedMediaPaths.has(mediaPath)) continue;
      try {
        await readRepositoryFile(mediaPath, { media: true });
        existingMediaPaths.push(mediaPath);
      } catch (error) {
        if (error.status !== 404) throw error;
      }
    }
    await commitChanges(
      [
        { path, delete: true },
        ...existingMediaPaths.map((mediaPath) => ({
          path: mediaPath,
          media: true,
          delete: true
        }))
      ],
      `Delete ${collection.label_singular || collection.name} ${recordStem(path)}`
    );
    recordCache.delete(path);
  }

  async function saveConfig(
    config,
    {
      schemaRenames = { node_types: {}, collections: {} }
    } = {}
  ) {
    await ensureAuthenticated();
    const validated = validateSourceConfig(config, 400);
    if (currentConfigBlobSha === undefined) await loadConfig();
    const current = await ensureConfig();
    const normalizedSchemaRenames = normalizeSchemaRenames(
      schemaRenames,
      current,
      validated,
      400
    );
    const moves = collectionFolderMoves(
      current,
      validated,
      normalizedSchemaRenames
    );
    const addedFolders = newConcreteCollectionFolders(
      current,
      validated,
      normalizedSchemaRenames
    );
    const hasSchemaRenames = [
      ...Object.keys(normalizedSchemaRenames.node_types),
      ...Object.keys(normalizedSchemaRenames.collections)
    ].length > 0;
    const recordMigrationSources = recordMigrationSourceNames(
      current,
      validated,
      normalizedSchemaRenames
    );
    const extensionMigrationSources = extensionMigrationSourceNames(
      current,
      validated,
      normalizedSchemaRenames
    );
    const snapshot = await repositorySnapshot();
    const entries = await snapshotTree(snapshot, {
      recursive:
        Object.values(validated.collections).some((collection) => collection.singleton) ||
        moves.length > 0 ||
        recordMigrationSources.size > 0 ||
        addedFolders.length > 0
    });
    assertCurrentConfigBlob(entries);
    assertNewCollectionFoldersAvailable(entries, addedFolders);
    const folderChanges = moves.length
      ? movedTreeChanges(entries, moves)
      : [];
    for (const [sourceName, sourceCollection] of Object.entries(current.collections)) {
      if (isRemoteCollection(sourceCollection)) continue;
      const targetName = normalizedSchemaRenames.collections[sourceName] || sourceName;
      const target = validated.collections[targetName];
      if (target && !isRemoteCollection(target)) {
        validateCollectionCardinality({ name: targetName, ...target },
          entries.filter((entry) => directRecordEntry(entry, sourceCollection)).length);
      }
    }
    const recordChanges = await schemaMigrationChanges({
      current,
      next: validated,
      schemaRenames: normalizedSchemaRenames,
      entries,
      moves,
      sourceNames: recordMigrationSources,
      extensionSourceNames: extensionMigrationSources
    });
    const combinedChanges = new Map(
      folderChanges.map((change) => [change.path, change])
    );
    for (const change of recordChanges) {
      combinedChanges.set(change.path, change);
    }
    const nextConfigBlobSha = await createTextBlob(dumpYaml(validated));
    await commitChanges(
      [
        ...combinedChanges.values(),
        {
          path: configPath,
          mode: "100644",
          type: "blob",
          sha: nextConfigBlobSha
        }
      ],
      hasSchemaRenames
        ? "Rename miniCMS schema keys"
        : moves.length === 1
        ? `Move ${moves[0].collection} collection folder`
        : moves.length > 1
          ? "Move collection folders"
          : "Update miniCMS configuration",
      snapshot
    );
    if (moves.length || recordMigrationSources.size) recordCache.clear();
    currentConfig = validated;
    currentConfigBlobSha = nextConfigBlobSha;
    return { saved: true, config: validated };
  }

  function mediaResult(config, hash, filename, mediaFolder) {
    const asset = imageAsset({ hash, filename });
    const normalizedMediaFolder = normalizeRepositoryPath(mediaFolder, "media folder");
    return {
      hash: asset.hash,
      filename: asset.filename,
      path: imageAssetMediaPath(asset, {
        storage: "github",
        mediaFolder: normalizedMediaFolder
      }),
      storage_path: `${normalizedMediaFolder}/${asset.hash}/${asset.filename}`
    };
  }

  async function uploadMedia(file, collectionName, options = {}) {
    await ensureAuthenticated();
    const { config, collection } = await collectionConfiguration(collectionName);
    if (!["image", "file"].includes(options.widget)) {
      throw contentError(400, 'The upload widget must be "image" or "file".');
    }
    const mediaFolder = normalizeRepositoryPath(options.mediaFolder, "media folder");
    const acceptedTypes = uploadFieldAccept(
      config,
      collection,
      options.widget,
      mediaFolder
    );
    if (!acceptedTypes) {
      throw contentError(
        400,
        `No ${options.widget} field in collection "${collectionName}" stores media in "${mediaFolder}".`
      );
    }
    if (!mediaFileMatchesAccept(file, acceptedTypes)) {
      throw contentError(
        400,
        mediaAcceptErrorMessage(file, acceptedTypes)
      );
    }
    if (!file.size) throw contentError(400, "The uploaded file is empty.");
    if (file.size > 20 * 1024 * 1024) {
      throw contentError(413, "Uploads must be smaller than 20 MB.");
    }

    const filename = normalizedMediaFilename(file.name);
    if (!filename) {
      throw contentError(400, "The uploaded filename is not safe to store.");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const cryptoImplementation = windowObject?.crypto?.subtle
      ? windowObject.crypto
      : globalThis.crypto;
    const hash = await sha256Hex(bytes, cryptoImplementation);

    const entries = (await listDirectory(`${mediaFolder}/${hash}`))
      .filter((entry) => entry.type === "file")
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      if (normalizedMediaFilename(entry.name) !== entry.name) {
        throw contentError(
          409,
          "An existing GitHub media filename is not canonical NFC. Rename it before reusing this hash."
        );
      }
      const blob = await githubRequest(
        `${repositoryApi}/git/blobs/${encodeURIComponent(entry.sha)}`
      );
      if (blob?.encoding !== "base64" || typeof blob.content !== "string") {
        throw contentError(409, "An existing GitHub media file could not be verified.");
      }
      const existingHash = await sha256Hex(
        decodeBase64Bytes(blob.content),
        cryptoImplementation
      );
      if (existingHash !== hash) {
        throw contentError(
          409,
          "An existing GitHub media file does not match its content-addressed directory."
        );
      }
    }
    const existingNames = new Set(
      entries.map((entry) => entry.name.toLowerCase())
    );
    const existingEntry =
      entries.find((entry) => entry.name.toLowerCase() === filename.toLowerCase()) ||
      entries[0];
    let storedFilename = filename;
    let suffix = 2;
    while (existingNames.has(storedFilename.toLowerCase())) {
      storedFilename = mediaFilenameWithSuffix(filename, suffix);
      suffix += 1;
    }

    if (existingEntry && options.duplicate === "reuse") {
      return { ...mediaResult(config, hash, existingEntry.name, mediaFolder), reused: true };
    }
    if (existingEntry && options.duplicate !== "copy") {
      return {
        duplicate: true,
        existing: mediaResult(config, hash, existingEntry.name, mediaFolder),
        copy: mediaResult(config, hash, storedFilename, mediaFolder)
      };
    }

    const storagePath = `${mediaFolder}/${hash}/${storedFilename}`;
    await commitChanges(
      [{ path: storagePath, bytes, media: true }],
      `Upload media ${storedFilename}`
    );
    return mediaResult(config, hash, storedFilename, mediaFolder);
  }

  function rawRepositoryUrl(repositoryPath) {
    const rawPath = [
      owner,
      repository,
      ...branch.split("/"),
      ...repositoryPath.split("/")
    ]
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    const cacheKey = lastCommitSha
      ? `?minicms=${encodeURIComponent(lastCommitSha)}`
      : "";
    return `https://raw.githubusercontent.com/${rawPath}${cacheKey}`;
  }

  function resolveMediaUrl(path) {
    if (!path) return "";
    if (/^(?:https?:|blob:|data:)/i.test(path)) return path;
    return rawRepositoryUrl(normalizeMediaRepositoryPath(path));
  }

  function resolveImageUrl(value, options = {}) {
    const asset = imageAsset(value);
    const mediaFolder = options.mediaFolder ||
      singleCollectionMediaFolder(options.collection);
    if (!asset || !mediaFolder) return "";
    return rawRepositoryUrl(
      normalizeMediaRepositoryPath(
        `${normalizeRepositoryPath(mediaFolder, "media folder")}/${asset.hash}/${asset.filename}`
      )
    );
  }

  function singleCollectionMediaFolder(collectionName) {
    const config = currentConfig || bootstrapConfig;
    const collection = config.collections?.[collectionName];
    const folders = collection ? configuredMediaFolders(config, collection) : [];
    return folders.length === 1 ? folders[0] : "";
  }

  return {
    name: "github",
    label: `${connector.repo} · ${branch}`,
    session: () => currentSession,
    subscribeSession(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    login,
    logout,
    resolveMediaUrl,
    resolveImageUrl,
    setSkipDeployments: (value, options) =>
      enqueueWrite(() => updateDeploymentSkipping(value, options)),
    config: loadConfig,
    saveConfig: (...args) => enqueueWrite(() => saveConfig(...args)),
    list,
    record: async (collectionName, id) => {
      const { collection } = await collectionConfiguration(collectionName);
      return (await readRecord(collection, id)).record;
    },
    save: (...args) => enqueueWrite(() => save(...args)),
    create: (...args) => enqueueWrite(() => create(...args)),
    rename: (...args) => enqueueWrite(() => rename(...args)),
    remove: (...args) => enqueueWrite(() => remove(...args)),
    uploadMedia: (...args) => enqueueWrite(() => uploadMedia(...args))
  };
}

export {
  createGitHubAdapter,
  decodeBase64,
  encodeBase64,
  encodePath
};
