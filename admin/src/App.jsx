import { sentenceLabel, setDefaultLanguage, t } from "./i18n/messages.js";
import { LanguageSelect, useInterfaceLanguage } from "./i18n/LanguageSelect.jsx";
import { localizeEditorSchema } from "./i18n/schema.js";
import {
  Check,
  ChevronRight,
  CircleAlert,
  ClipboardCopy,
  ClipboardPaste,
  Combine,
  Copy,
  Eye,
  EyeOff,
  Files,
  Github,
  HardDrive,
  Layers3,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Trash2,
  X
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { createContentAdapter } from "../../content/index.js";
import {
  recordFileStem,
  renderSlugTemplate,
  sanitizeFilenameStem,
  slugTemplateFieldNames
} from "../../core/slug.js";
import {
  isSingletonCollection,
  validateCollectionCardinality,
  assertCollectionOperation
} from "../../core/content.js";
import { createId } from "../../core/id.js";
import { recordMediaFilenames } from "../../core/media.js";
import {
  DEFAULT_LAYOUT_PREFERENCES,
  LAYOUT_STORAGE_KEY,
  MAX_INSPECTOR_WIDTH,
  MAX_TREE_WIDTH,
  MIN_COLLECTION_TREE_HEIGHT,
  MIN_CONTENT_TREE_HEIGHT,
  MIN_INSPECTOR_WIDTH,
  MIN_PREVIEW_WIDTH,
  MIN_TABLE_WIDTH,
  MIN_TREE_WIDTH,
  RESIZE_HANDLE_SIZE,
  clampNumber,
  cloneContentNode,
  collectNodeIds,
  assignDuplicateSlugWidgetValues,
  collectionCopyContext,
  collectionEntries,
  collectionHierarchyValue,
  collectionInsertionModes,
  combinableContentSelection,
  combineContentNodes,
  contentDragNodes,
  contentInsertionModes,
  contentPasteTarget,
  cx,
  descendantIds,
  findLocation,
  fitLayoutPreferences,
  getNode,
  getNodePath,
  iconFor,
  isInspectorFocusShortcut,
  isSaveShortcut,
  inspectorRecordFromSummary,
  planContentMove,
  readLayoutPreferences,
  refreshGeneratedIdFields,
  replaceSelectionHash,
  selectionIdForRecord,
  selectionRouteFromHash,
  selectionRouteForState,
  selectedContentSlotTarget,
  selectedTopLevelContentNodes,
  slotMaximumViolationAfterDuplicating,
  slotMinimumViolationAfterRemoving,
  typeField,
  uniqueCopyName,
  updateNode
} from "./model/editor.js";
import { treeActiveId } from "./model/treeNavigation.js";
import {
  firstSeededDescendant,
  instantiateNode
} from "./model/nodeFactory.js";
import { panelsFor } from "./model/views.js";
import { inspectDeletionUsage, repairDeletionUsage } from "./model/referenceDeletion.js";
import { ReferenceDeletionDialog } from "./components/Dialogs/ReferenceDeletionDialog.jsx";
import { CollectionTable } from "./components/CollectionTable/CollectionTable.jsx";
import { useAdapterContext } from "./adapters/AdapterContext.jsx";
import ConfigurationEditor from "./components/ConfigurationEditor/ConfigurationEditor.jsx";
import {
  BrandMark,
  EmptyState,
  MultiSelectionNotice,
  ResizeHandle,
  Spinner
} from "./components/Common/Common.jsx";
import { ConfirmationDialog, InsertionDialog } from "./components/Dialogs/Dialogs.jsx";
import { DeploymentControl } from "./components/DeploymentControl/DeploymentControl.jsx";
import { Inspector } from "./components/Inspector/Inspector.jsx";
import { Preview } from "./components/Preview/Preview.jsx";
import { CollectionTree, ContentTree } from "./components/Trees/Trees.jsx";
import "./App.scss";

export default function App({ PreviewComponent = null, buildSite }) {
  const interfaceLanguage = useInterfaceLanguage();
  const {
    adapter: api,
    session: adapterSession,
    login: loginAdapter,
    logout: logoutAdapter
  } = useAdapterContext();
  const deployment = api.deployment;
  const [skipDeployments, setSkipDeployments] = useState(
    () => deployment?.skip === true
  );
  const [config, setConfig] = useState(null);
  useEffect(() => {
    if (config) setDefaultLanguage(config.site?.admin_locale);
  }, [config]);
  const [activeCollection, setActiveCollection] = useState("");
  const [items, setItems] = useState([]);
  const [record, setRecord] = useState(null);
  const [loadingRecordSummary, setLoadingRecordSummary] = useState(null);
  const [selectedId, setSelectedId] = useState("");
  const [selectedRecordIds, setSelectedRecordIds] = useState(new Set());
  const [recordSelectionAnchor, setRecordSelectionAnchor] = useState("");
  // Page-tree focus, tied to the selection Set it was set with: any other code
  // path that replaces `selectedRecordIds` takes focus back to the record.
  const [recordFocus, setRecordFocus] = useState(null);
  const [selectedContentIds, setSelectedContentIds] = useState(new Set());
  const [contentSelectionAnchor, setContentSelectionAnchor] = useState("");
  // Content-tree focus may sit on an unselected row (Command–arrow, Command-
  // click to deselect). It is tied to the inspected `selectedId` it was set
  // with, so any other code path that changes `selectedId` takes focus along.
  const [contentFocus, setContentFocus] = useState(null);
  const [selectedContentSlot, setSelectedContentSlot] = useState(null);
  const [pageExpanded, setPageExpanded] = useState(new Set());
  const [contentExpanded, setContentExpanded] = useState(new Set());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [insertDialog, setInsertDialog] = useState(null);
  const [activePanel, setActivePanel] = useState("inspector");
  const [inspectorFocus, setInspectorFocus] = useState(null);
  const [clipboard, setClipboard] = useState(null);
  const [clipboardBusy, setClipboardBusy] = useState(false);
  const [activeTreeSelection, setActiveTreeSelection] = useState("collection");
  const [confirmation, setConfirmation] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [authenticating, setAuthenticating] = useState(false);
  const [tableSurface, setTableSurface] = useState("table");
  const [previewRevealRequest, setPreviewRevealRequest] = useState(null);
  const [previewRecordDraft, setPreviewRecordDraft] = useState(null);
  const [layoutPreferences, setLayoutPreferences] = useState(
    readLayoutPreferences
  );
  const activeCollectionRef = useRef("");
  const selectionLoadTokenRef = useRef(0);
  const breadcrumbRef = useRef(null);
  const workspaceRef = useRef(null);
  const leftRailRef = useRef(null);
  const editorSchema = useMemo(
    () => localizeEditorSchema(config, interfaceLanguage),
    [config, interfaceLanguage]
  );
  const collections = useMemo(() => collectionEntries(editorSchema), [editorSchema]);
  const navigationCollections = useMemo(() => [
    ...collections.filter((entry) => !isSingletonCollection(entry)),
    ...collections.filter(isSingletonCollection)
  ], [collections]);
  const collection = collections.find((entry) => entry.name === activeCollection);
  const collectionLabel = sentenceLabel(collection?.label || collection?.name || t("records"));
  const isSingleton = isSingletonCollection(collection);
  const isTableView = !isSingleton && collection?.views?.list?.type === "table";
  const collectionHasPreview = Boolean(collection && PreviewComponent);
  const nodeTypes = editorSchema?.node_types ?? {};
  const accountLabel = adapterSession.login ? adapterSession.label : t(adapterSession.label);
  const documentType = collection ? nodeTypes[collection.node_type] : null;
  const documentHasHidden = Boolean(typeField(documentType, "hidden"));
  const treeItems = useMemo(
    () =>
      items.map((item) =>
        item.id === record?.id
          ? {
              ...item,
              title: record.properties?.title || record.id,
              hidden: Boolean(record.properties?.hidden),
              properties: record.properties ?? {}
            }
          : item
      ),
    [items, record]
  );
  const previewContent = useMemo(
    () =>
      config
        ? createContentAdapter({
            config,
            listRaw: (collectionName) => api.list(collectionName),
            getRaw: (collectionName, id) => api.record(collectionName, id),
            resolveMediaUrl: (path, options) =>
              api.resolveMediaUrl(path, options),
            resolveImageUrl: (path, options) =>
              api.resolveImageUrl(path, { ...options, fit: "inside" })
          })
        : null,
    // Collection summaries change after editor-owned writes. Recreate the
    // adapter so cached reference targets never outlive those writes.
    [api, config, items]
  );
  const previewRecord =
    previewRecordDraft?.source === record ? previewRecordDraft.record : record;
  // Summaries can paint the Inspector, but only a fetched record is editable.
  const inspectorRecord =
    record ?? (loading && isTableView ? loadingRecordSummary : null);
  const inspectorNode = getNode(inspectorRecord, selectedId);
  const selectedNode = getNode(record, selectedId);
  const contentFocusId =
    contentFocus &&
    contentFocus.forSelectedId === selectedId &&
    (!contentFocus.id || getNode(record, contentFocus.id))
      ? contentFocus.id
      : selectedId;
  const selectedNodePath = getNodePath(record, selectedId);
  const selectedSlotTarget = useMemo(
    () => selectedContentSlotTarget(record, nodeTypes, selectedContentSlot),
    [nodeTypes, record, selectedContentSlot]
  );
  const selectedSlotPath = selectedSlotTarget
    ? getNodePath(record, selectedSlotTarget.parentId)
    : [];
  const selectedBreadcrumbPath = selectedSlotTarget
    ? selectedSlotPath
    : selectedNodePath;
  const selectedSlotLabel = selectedSlotTarget
    ? selectedSlotTarget.slot.label || selectedSlotTarget.slotName
    : "";
  const selectedNodeType = inspectorNode ? nodeTypes[inspectorNode.type] : null;
  const selectedIsDocument = Boolean(
    inspectorNode && inspectorRecord && inspectorNode.id === inspectorRecord.id
  );
  const inspectorPanels = panelsFor(selectedNodeType, selectedIsDocument);
  const effectivePanel =
    inspectorPanels.find((panel) => panel.name === activePanel)?.name ||
    inspectorPanels[0].name;
  const inspectorPanelFocused = Boolean(
    inspectorNode &&
      inspectorFocus?.nodeId === selectedId &&
      inspectorFocus?.panelName === effectivePanel
  );
  const selectedNodeHasHidden = Boolean(typeField(selectedNodeType, "hidden"));
  const collectionInsertModes = collection
    ? collectionInsertionModes(collection, items, record, nodeTypes)
    : [];
  // False when the collection or every type it could create is disabled.
  const collectionCanCreate = collectionInsertModes.some(
    (mode) => mode.choices.length > 0
  );
  const contentInsertModes = contentInsertionModes(
    record,
    selectedId,
    nodeTypes,
    selectedContentSlot
  );
  const selectedSlotCanInsert = contentInsertModes.some(
    (mode) => mode.choices.length > 0
  );
  const selectedSlotAtMaximum = Boolean(
    selectedSlotTarget?.slot.max &&
      selectedSlotTarget.children.length >= selectedSlotTarget.slot.max
  );
  const copyableContentNodes = useMemo(
    () => selectedTopLevelContentNodes(record, selectedContentIds),
    [record, selectedContentIds]
  );
  const combinableSelection = useMemo(
    () => combinableContentSelection(record, selectedContentIds, nodeTypes),
    [nodeTypes, record, selectedContentIds]
  );
  const contentPasteDestination =
    clipboard?.kind === "content"
      ? contentPasteTarget(
          record,
          selectedId,
          clipboard.nodes,
          nodeTypes,
          selectedContentSlot
        )
      : null;
  const collectionPasteContext = useMemo(() => {
    if (
      clipboard?.kind !== "collection" ||
      clipboard.collectionName !== activeCollection ||
      !collection
    ) {
      return null;
    }
    return collectionCopyContext(
      clipboard.records,
      collection,
      items,
      record?.id
    );
  }, [activeCollection, clipboard, collection, items, record?.id]);
  const multipleTreeSelection =
    !isTableView &&
    (activeTreeSelection === "collection" && selectedRecordIds.size > 1
      ? {
          count: selectedRecordIds.size,
          label: collectionLabel,
          icon: Files
        }
      : activeTreeSelection === "content" && selectedContentIds.size > 1
        ? {
            count: selectedContentIds.size,
            label: t("content items"),
            icon: Layers3
          }
        : null);
  const workspaceStyle = {
    "--left-pane-width": `${layoutPreferences.treeLeftWidth}px`,
    "--right-pane-width": `${
      isTableView
        ? layoutPreferences.tableRightWidth
        : layoutPreferences.treeRightWidth
    }px`,
    "--tree-split": `${layoutPreferences.treeSplit * 100}%`
  };
  const tablePreviewVisible = Boolean(
    isTableView &&
      collectionHasPreview &&
      tableSurface === "preview" &&
      record
  );

  async function updateSkipDeployments(value) {
    if (!deployment?.supportsSkip) return;
    const next = value === true;
    setError("");
    try {
      await deployment.setSkip(next);
      setSkipDeployments(deployment.skip === true);
      showToast(next ? t("Deployments skipped") : t("Deployments resumed"));
    } catch (deploymentError) {
      setSkipDeployments(deployment.skip === true);
      setError(
        t("Could not update deployment setting: {0}", [deploymentError.message || deploymentError])
      );
      throw deploymentError;
    }
  }

  const showToast = useCallback((message) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2400);
  }, []);

  async function publishSite() {
    if (dirty || saving || publishing) return;
    setPublishing(true);
    setError("");
    try {
      const snapshot = await api.publication.snapshot();
      const pages = await buildSite(snapshot);
      await api.publication.publish(snapshot.revision, pages);
      showToast(t("Site published"));
    } catch (publishError) {
      setError(t("Could not publish the site: {0}", [publishError.message || publishError]));
    } finally {
      setPublishing(false);
    }
  }

  async function toggleAdapterSession() {
    if (!adapterSession.authenticationRequired || authenticating) return;
    setAuthenticating(true);
    setError("");
    try {
      if (adapterSession.authenticated) {
        await logoutAdapter();
        return;
      }
      const nextSession = await loginAdapter();
      showToast(t("Signed in as {0}", [nextSession.login || nextSession.label]));
      if (activeCollection) await loadCollection(activeCollection);
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setAuthenticating(false);
    }
  }

  const loadRecord = useCallback(
    async (
      collectionName,
      id,
      preferredContentId = null,
      selectionLoadToken = null,
      focusPanel = null,
      summary = null
    ) => {
      const loadToken =
        selectionLoadToken ?? ++selectionLoadTokenRef.current;
      replaceSelectionHash({
        collectionName,
        recordId: id,
        contentId: preferredContentId
      });
      setLoading(true);
      setError("");
      const summaryRecord = inspectorRecordFromSummary(summary);
      setLoadingRecordSummary(summaryRecord);
      if (summaryRecord) {
        setRecord(null);
        setSelectedId(summaryRecord.id);
        if (focusPanel) {
          setInspectorFocus({ nodeId: summaryRecord.id, panelName: focusPanel });
        }
      } else if (!focusPanel) {
        setRecord(null);
        setSelectedId("");
      }
      setSelectedContentIds(new Set());
      setContentSelectionAnchor("");
      setSelectedContentSlot(null);
      try {
        const nextRecord = await api.record(collectionName, id);
        if (
          activeCollectionRef.current !== collectionName ||
          selectionLoadTokenRef.current !== loadToken
        ) {
          return;
        }
        const nextSelectedId = selectionIdForRecord(
          nextRecord,
          preferredContentId
        );
        const selectsContentNode =
          Boolean(preferredContentId) &&
          nextSelectedId === preferredContentId;
        if (focusPanel) {
          setInspectorFocus({ nodeId: nextSelectedId, panelName: focusPanel });
        }
        setLoadingRecordSummary(null);
        setRecord(nextRecord);
        setSelectedId(nextSelectedId);
        setSelectedContentIds(new Set([nextSelectedId]));
        setContentSelectionAnchor(nextSelectedId);
        setSelectedContentSlot(null);
        setActiveTreeSelection(selectsContentNode ? "content" : "collection");
        const expanded = new Set([nextRecord.id]);
        const expandContainers = (node) => {
          for (const children of Object.values(node.slots ?? {})) {
            if (children.length) expanded.add(node.id);
            children.forEach(expandContainers);
          }
        };
        expandContainers(nextRecord);
        setContentExpanded(expanded);
        setDirty(false);
      } catch (loadError) {
        if (
          activeCollectionRef.current !== collectionName ||
          selectionLoadTokenRef.current !== loadToken
        ) {
          return;
        }
        setError(loadError.message);
        setLoadingRecordSummary(null);
        setRecord(null);
        setSelectedId("");
        setSelectedRecordIds(new Set());
        setRecordSelectionAnchor("");
        setSelectedContentIds(new Set());
        setContentSelectionAnchor("");
        setSelectedContentSlot(null);
      } finally {
        if (selectionLoadTokenRef.current === loadToken) {
          setLoading(false);
        }
      }
    },
    [api]
  );

  const loadCollection = useCallback(
    async (
      collectionName,
      preferredId = null,
      preferredContentId = null
    ) => {
      const loadToken = ++selectionLoadTokenRef.current;
      activeCollectionRef.current = collectionName;
      setLoadingRecordSummary(null);
      setActiveCollection(collectionName);
      setActiveTreeSelection("collection");
      setRecord(null);
      setSelectedId("");
      setSelectedRecordIds(new Set());
      setRecordSelectionAnchor("");
      setSelectedContentIds(new Set());
      setContentSelectionAnchor("");
      setSelectedContentSlot(null);
      setLoading(true);
      setError("");
      try {
        const result = await api.list(collectionName);
        if (
          activeCollectionRef.current !== collectionName ||
          selectionLoadTokenRef.current !== loadToken
        ) {
          return;
        }
        const loadedConfig = await api.config();
        if (selectionLoadTokenRef.current !== loadToken) return;
        const loadedCollection = loadedConfig.collections[collectionName];
        validateCollectionCardinality({ name: collectionName, ...loadedCollection }, result.items.length);
        setDirty(false);
        setItems(result.items);
        if (isSingletonCollection(loadedCollection) && result.items.length === 0) {
          const draft = instantiateNode(loadedCollection.node_type, loadedConfig.node_types, { order: 0 });
          setRecord(draft);
          setSelectedId(draft.id);
          setSelectedContentIds(new Set([draft.id]));
          setContentSelectionAnchor(draft.id);
          setContentExpanded(new Set([draft.id]));
          setActiveTreeSelection("content");
          setDirty(true);
          setLoading(false);
          replaceSelectionHash({ collectionName });
          return;
        }
        const parentReferences = new Set(
          result.items.map((item) => item.parent).filter(Boolean)
        );
        setPageExpanded(
          new Set(
            result.items
              .filter((item) =>
                parentReferences.has(item.hierarchy_id || item.id)
              )
              .map((item) => item.id)
          )
        );
        const nextId = isSingletonCollection(loadedCollection)
          ? result.items[0]?.id
          : preferredId ? result.items.find((item) => item.id === preferredId)?.id : null;
        if (nextId) {
          setSelectedRecordIds(new Set([nextId]));
          setRecordSelectionAnchor(nextId);
          await loadRecord(
            collectionName,
            nextId,
            preferredContentId,
            loadToken,
            null,
            result.items.find((item) => item.id === nextId)
          );
        } else {
          setLoading(false);
        }
      } catch (loadError) {
        if (selectionLoadTokenRef.current !== loadToken) return;
        setError(loadError.message);
        setLoading(false);
      }
    },
    [api, loadRecord]
  );

  useEffect(() => {
    let cancelled = false;
    api
      .config()
      .then((nextConfig) => {
        if (cancelled) return;
        setConfig(nextConfig);
        const configuredCollections = collectionEntries(nextConfig);
        const requestedSelection = selectionRouteFromHash(nextConfig);
        const initialCollection =
          requestedSelection?.collectionName || configuredCollections[0]?.name;
        if (initialCollection) {
          if (!requestedSelection) {
            replaceSelectionHash({ collectionName: initialCollection });
          }
          loadCollection(
            initialCollection,
            requestedSelection?.recordId,
            requestedSelection?.contentId
          );
        } else {
          setLoading(false);
        }
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(loadError.message);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, loadCollection]);

  useEffect(() => {
    if (!breadcrumbRef.current) return;
    breadcrumbRef.current.scrollLeft = breadcrumbRef.current.scrollWidth;
  }, [selectedContentSlot, selectedId, record?.id]);

  useEffect(() => {
    if (!selectedContentSlot || selectedSlotTarget) return;
    const fallbackId =
      getNode(record, selectedContentSlot.parentId)?.id || record?.id || "";
    setSelectedContentSlot(null);
    setSelectedId(fallbackId);
    setSelectedContentIds(fallbackId ? new Set([fallbackId]) : new Set());
    setContentSelectionAnchor(fallbackId);
  }, [nodeTypes, record, selectedContentSlot, selectedSlotTarget]);

  useEffect(() => {
    setInsertDialog(null);
  }, [
    activeCollection,
    record?.id,
    selectedContentSlot?.parentId,
    selectedContentSlot?.slotName,
    selectedId
  ]);

  useEffect(() => {
    setTableSurface("table");
  }, [activeCollection, record?.id]);

  useEffect(() => {
    if (
      !previewRevealRequest ||
      (previewRevealRequest.recordId === record?.id &&
        previewRevealRequest.nodeId === selectedId)
    ) {
      return;
    }
    setPreviewRevealRequest(null);
  }, [previewRevealRequest, record?.id, selectedId]);

  useEffect(() => {
    if (!config || !activeCollection || loading) return;
    replaceSelectionHash(
      selectionRouteForState(
        activeCollection,
        record?.id,
        selectedId,
        activeTreeSelection
      )
    );
  }, [
    activeCollection,
    activeTreeSelection,
    config,
    loading,
    record?.id,
    selectedContentSlot,
    selectedId
  ]);

  useEffect(() => {
    if (!inspectorFocus || inspectorPanelFocused) return;
    setInspectorFocus(null);
  }, [inspectorFocus, inspectorPanelFocused]);

  useEffect(() => {
    function handleInspectorFocusShortcut(event) {
      if (
        !isInspectorFocusShortcut(event) ||
        settingsOpen ||
        confirmation ||
        insertDialog ||
        multipleTreeSelection ||
        loading ||
        document.querySelector(".dialog-backdrop") ||
        !selectedNode
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setInspectorFocus({
        nodeId: selectedId,
        panelName: effectivePanel
      });
    }

    document.addEventListener("keydown", handleInspectorFocusShortcut, true);
    return () =>
      document.removeEventListener(
        "keydown",
        handleInspectorFocusShortcut,
        true
      );
  }, [
    confirmation,
    effectivePanel,
    insertDialog,
    loading,
    multipleTreeSelection,
    selectedId,
    selectedNode,
    settingsOpen
  ]);

  useEffect(() => {
    if (!config || !activeCollection) return undefined;

    const currentSelectionRoute = () =>
      selectionRouteForState(
        activeCollection,
        record?.id,
        selectedId,
        activeTreeSelection
      );

    const clearRecordSelection = () => {
      selectionLoadTokenRef.current += 1;
      setLoading(false);
      setActiveTreeSelection("collection");
      setSelectedRecordIds(new Set());
      setRecordSelectionAnchor("");
      setSelectedContentIds(new Set());
      setContentSelectionAnchor("");
      setSelectedId("");
      setSelectedContentSlot(null);
      setRecord(null);
    };

    function syncSelectionFromHash() {
      const requestedSelection = selectionRouteFromHash(config);
      const currentRoute = currentSelectionRoute();
      if (!requestedSelection) {
        replaceSelectionHash(currentRoute);
        return;
      }

      const applySelection = () => {
        setSearch("");
        if (
          loading ||
          requestedSelection.collectionName !== activeCollection
        ) {
          return loadCollection(
            requestedSelection.collectionName,
            requestedSelection.recordId,
            requestedSelection.contentId
          );
        }

        if (!requestedSelection.recordId && isSingletonCollection(collection)) {
          return loadCollection(activeCollection);
        }
        if (!requestedSelection.recordId) {
          clearRecordSelection();
          return undefined;
        }

        if (requestedSelection.recordId !== record?.id) {
          const recordExists = items.some(
            (item) => item.id === requestedSelection.recordId
          );
          if (!recordExists) {
            clearRecordSelection();
            return undefined;
          }
          setActiveTreeSelection("collection");
          setSelectedRecordIds(
            new Set([requestedSelection.recordId])
          );
          setRecordSelectionAnchor(requestedSelection.recordId);
          return loadRecord(
            activeCollection,
            requestedSelection.recordId,
            requestedSelection.contentId,
            null,
            null,
            isTableView ? items.find((item) => item.id === requestedSelection.recordId) : null
          );
        }

        const nextSelectedId = selectionIdForRecord(
          record,
          requestedSelection.contentId
        );
        const selectsContentNode =
          Boolean(requestedSelection.contentId) &&
          nextSelectedId === requestedSelection.contentId;
        setActiveTreeSelection(selectsContentNode ? "content" : "collection");
        setSelectedRecordIds(new Set([record.id]));
        setRecordSelectionAnchor(record.id);
        setSelectedContentIds(new Set([nextSelectedId]));
        setContentSelectionAnchor(nextSelectedId);
        setSelectedId(nextSelectedId);
        setSelectedContentSlot(null);
        if (selectsContentNode) {
          const path = getNodePath(record, nextSelectedId);
          setContentExpanded(
            (current) =>
              new Set([
                ...current,
                ...path.slice(0, -1).map((node) => node.id)
              ])
          );
        }
        return undefined;
      };

      const changesLoadedRecord =
        requestedSelection.collectionName !== activeCollection ||
        requestedSelection.recordId !== (record?.id || null);
      if (changesLoadedRecord && dirty) {
        replaceSelectionHash(currentRoute);
      }
      if (changesLoadedRecord) runAfterDiscardCheck(applySelection);
      else applySelection();
    }

    window.addEventListener("hashchange", syncSelectionFromHash);
    return () =>
      window.removeEventListener("hashchange", syncSelectionFromHash);
  }, [
    activeCollection,
    activeTreeSelection,
    config,
    dirty,
    items,
    loadCollection,
    loadRecord,
    loading,
    record,
    selectedContentSlot,
    selectedId
  ]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        LAYOUT_STORAGE_KEY,
        JSON.stringify(layoutPreferences)
      );
    } catch {
      // Local storage can be unavailable in privacy-restricted browsers.
    }
  }, [layoutPreferences]);

  useEffect(() => {
    if (!deployment?.supportsSkip || !deployment.storageKey) return undefined;
    let active = true;

    async function synchronizeDeploymentPreference(event) {
      try {
        if (event.storageArea && event.storageArea !== window.localStorage) return;
      } catch {
        return;
      }
      if (event.key !== null && event.key !== deployment.storageKey) return;
      const next = event.newValue === "true";
      try {
        await deployment.setSkip(next, { resume: false, persist: false });
        if (active) setSkipDeployments(deployment.skip === true);
      } catch (deploymentError) {
        if (active) {
          setSkipDeployments(deployment.skip === true);
          setError(
            t("Could not synchronize deployment setting: {0}", [deploymentError.message || deploymentError])
          );
        }
      }
    }

    window.addEventListener("storage", synchronizeDeploymentPreference);
    return () => {
      active = false;
      window.removeEventListener("storage", synchronizeDeploymentPreference);
    };
  }, [deployment]);

  useEffect(() => {
    function fitToViewport() {
      setLayoutPreferences((current) => {
        const viewportWidth =
          workspaceRef.current?.getBoundingClientRect().width ??
          window.innerWidth;
        const fitted = fitLayoutPreferences(current, viewportWidth);
        return Object.keys(fitted).every(
          (name) => fitted[name] === current[name]
        )
          ? current
          : fitted;
      });
    }
    fitToViewport();
    window.addEventListener("resize", fitToViewport);
    return () => window.removeEventListener("resize", fitToViewport);
  }, []);

  function resizeTreeLeft(delta) {
    const workspaceWidth =
      workspaceRef.current?.getBoundingClientRect().width ??
      window.innerWidth;
    setLayoutPreferences((current) => ({
      ...current,
      treeLeftWidth: Math.round(
        clampNumber(
          current.treeLeftWidth + delta,
          MIN_TREE_WIDTH,
          Math.min(
            MAX_TREE_WIDTH,
            workspaceWidth -
              current.treeRightWidth -
              MIN_PREVIEW_WIDTH -
              RESIZE_HANDLE_SIZE * 2
          )
        )
      )
    }));
  }

  function resizeInspector(delta) {
    const workspaceWidth =
      workspaceRef.current?.getBoundingClientRect().width ??
      window.innerWidth;
    setLayoutPreferences((current) => {
      const name = isTableView
        ? "tableRightWidth"
        : "treeRightWidth";
      const minimumMainWidth = isTableView
        ? MIN_TABLE_WIDTH
        : MIN_PREVIEW_WIDTH + current.treeLeftWidth + RESIZE_HANDLE_SIZE;
      const maximum = Math.min(
        MAX_INSPECTOR_WIDTH,
        workspaceWidth - minimumMainWidth - RESIZE_HANDLE_SIZE
      );
      return {
        ...current,
        [name]: Math.round(
          clampNumber(
            current[name] - delta,
            MIN_INSPECTOR_WIDTH,
            maximum
          )
        )
      };
    });
  }

  function resizeTreeSplit(delta) {
    const railHeight =
      leftRailRef.current?.getBoundingClientRect().height ?? 0;
    const availableHeight = railHeight - RESIZE_HANDLE_SIZE;
    if (availableHeight <= 0) return;
    const minimumRatio = Math.min(
      0.5,
      MIN_COLLECTION_TREE_HEIGHT / availableHeight
    );
    const maximumRatio = Math.max(
      0.5,
      1 - MIN_CONTENT_TREE_HEIGHT / availableHeight
    );
    setLayoutPreferences((current) => ({
      ...current,
      treeSplit: clampNumber(
        current.treeSplit + delta / availableHeight,
        minimumRatio,
        maximumRatio
      )
    }));
  }

  function runAfterDiscardCheck(action) {
    if (!dirty) {
      action();
      return;
    }
    setConfirmation({
      title: t("Discard unsaved changes?"),
      description:
        t("The current record has changes that have not been saved. This action cannot be undone."),
      confirmLabel: "Discard changes",
      discard: true,
      secondaryLabel: "Save changes",
      danger: true,
      onSecondary: async () => {
        await saveRecord({ throwOnError: true });
        await action();
      },
      onConfirm: async () => {
        setDirty(false);
        await action();
      }
    });
  }

  function switchCollection(name) {
    if (name === activeCollection) return;
    runAfterDiscardCheck(() => {
      replaceSelectionHash({ collectionName: name });
      setSearch("");
      return loadCollection(name);
    });
  }

  function selectRecord(id) {
    if (id === record?.id) {
      setActiveTreeSelection("collection");
      setSelectedRecordIds(new Set([id]));
      setRecordSelectionAnchor(id);
      setSelectedId(id);
      setSelectedContentIds(new Set([id]));
      setContentSelectionAnchor(id);
      setSelectedContentSlot(null);
      return;
    }
    runAfterDiscardCheck(() => {
      setActiveTreeSelection("collection");
      setSelectedRecordIds(new Set([id]));
      setRecordSelectionAnchor(id);
      return loadRecord(activeCollection, id, null, null,
        inspectorPanelFocused ? effectivePanel : null,
        isTableView ? items.find((item) => item.id === id) : null);
    });
  }

  // The open record follows the inspected row (`treeActiveId`): moving focus,
  // growing a multi-selection, or deselecting while focus remains (Command-
  // click, collapsing a parent) keeps the current record open. Clearing
  // selection and focus (Escape) closes it, like clicking empty space.
  function changeCollectionSelection({ selectedIds, anchorId, focusId = "" }) {
    const activeId = treeActiveId({ selectedIds, focusId });
    const focus = { id: focusId, forSelection: selectedIds };
    if (!selectedIds.size && !focusId) {
      clearCollectionSelection({ selectedIds, focus });
      return;
    }
    if (!activeId) {
      setActiveTreeSelection("collection");
      setSelectedRecordIds(selectedIds);
      setRecordSelectionAnchor(anchorId);
      setRecordFocus(focus);
      return;
    }
    const applySelection = () => {
      setActiveTreeSelection("collection");
      setSelectedRecordIds(selectedIds);
      setRecordSelectionAnchor(anchorId);
      setRecordFocus(focus);
      if (activeId !== record?.id) {
        return loadRecord(activeCollection, activeId);
      }
      setSelectedId(record.id);
      setSelectedContentIds(new Set([record.id]));
      setContentSelectionAnchor(record.id);
      setSelectedContentSlot(null);
      return undefined;
    };
    if (activeId === record?.id) applySelection();
    else runAfterDiscardCheck(applySelection);
  }

  function clearCollectionSelection({ selectedIds = new Set(), focus = null } = {}) {
    if (isSingleton) return;
    if (!selectedRecordIds.size && !record) {
      setRecordFocus(focus);
      return;
    }
    runAfterDiscardCheck(() => {
      selectionLoadTokenRef.current += 1;
      setLoading(false);
      setActiveTreeSelection("collection");
      setSelectedRecordIds(selectedIds);
      setRecordSelectionAnchor("");
      setRecordFocus(focus);
      setSelectedContentIds(new Set());
      setContentSelectionAnchor("");
      setSelectedId("");
      setSelectedContentSlot(null);
      setRecord(null);
    });
  }

  function changeContentSelection({ selectedIds, anchorId, focusId, activeId }) {
    const nextActiveId =
      activeId ?? treeActiveId({ selectedIds, focusId: focusId ?? "" });
    setActiveTreeSelection("content");
    setSelectedContentIds(selectedIds);
    setContentSelectionAnchor(anchorId);
    setSelectedId(nextActiveId);
    setContentFocus(
      focusId !== undefined ? { id: focusId, forSelectedId: nextActiveId } : null
    );
    setSelectedContentSlot(null);
  }

  function changeContentSlotSelection(slot) {
    const target = selectedContentSlotTarget(record, nodeTypes, slot);
    if (!target) return;
    setActiveTreeSelection("content");
    setSelectedContentIds(new Set());
    setContentSelectionAnchor("");
    setSelectedId("");
    setContentFocus(null);
    setSelectedContentSlot({
      parentId: target.parentId,
      slotName: target.slotName
    });
    setPreviewRevealRequest(null);
    setInspectorFocus(null);
  }

  function changeContentStructureSelection(selection) {
    changeContentSelection(selection);
    const revealId =
      selection.activeId ?? treeActiveId({ ...selection, focusId: selection.focusId ?? "" });
    if (!record || !revealId) return;
    setPreviewRevealRequest((current) => ({
      recordId: record.id,
      nodeId: revealId,
      sequence: (current?.sequence ?? 0) + 1
    }));
  }

  function selectBreadcrumbNode(id) {
    changeContentSelection({
      selectedIds: new Set([id]),
      anchorId: id,
      activeId: id
    });
  }

  function selectPreviewNode(id) {
    if (!getNode(record, id)) return;
    const path = getNodePath(record, id);
    setContentExpanded(
      (current) =>
        new Set([
          ...current,
          ...path.slice(0, -1).map((node) => node.id)
        ])
    );
    selectBreadcrumbNode(id);
  }

  function clearContentSelection() {
    if (
      !selectedContentIds.size &&
      !selectedId &&
      !selectedContentSlot &&
      !contentFocus
    ) {
      return;
    }
    setActiveTreeSelection("content");
    setSelectedContentIds(new Set());
    setContentSelectionAnchor("");
    setSelectedId("");
    setContentFocus(null);
    setSelectedContentSlot(null);
  }

  function changeRecord(update) {
    if (!record || loading) return;
    setRecord((current) => update(current));
    setDirty(true);
  }

  function openInspectorPanelFocus() {
    if (!selectedId) return;
    setInspectorFocus({ nodeId: selectedId, panelName: effectivePanel });
  }

  function closeInspectorPanelFocus() {
    setInspectorFocus(null);
  }

  function changeProperty(nodeId, name, value) {
    changeRecord((current) =>
      updateNode(current, nodeId, (node) => ({
        ...node,
        properties: { ...(node.properties ?? {}), [name]: value }
      }))
    );
  }

  function previewProperty(nodeId, name, value) {
    if (!record) return;
    setPreviewRecordDraft({
      source: record,
      record: updateNode(record, nodeId, (node) => ({
        ...node,
        properties: { ...(node.properties ?? {}), [name]: value }
      }))
    });
  }

  function clearPropertyPreview() {
    setPreviewRecordDraft(null);
  }

  async function saveRecord({ throwOnError = false } = {}) {
    if (!record || saving) {
      if (throwOnError) {
        throw new Error(
          !record ? "There is no record to save." : "A save is already in progress."
        );
      }
      return false;
    }
    setSaving(true);
    setError("");
    try {
      const creatingSingleton = isSingleton && !items.some((item) => item.id === record.id);
      const result = creatingSingleton
        ? await api.create(activeCollection, record)
        : await api.save(activeCollection, record);
      setItems((current) => creatingSingleton ? [result.item] :
        current.map((item) => (item.id === result.item.id ? result.item : item))
      );
      setDirty(false);
      if (creatingSingleton) replaceSelectionHash({ collectionName: activeCollection, recordId: record.id });
      showToast(t("{0} saved", [record.properties?.title || record.id]));
      return true;
    } catch (saveError) {
      setError(saveError.message);
      if (throwOnError) throw saveError;
      return false;
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    function handleSaveShortcut(event) {
      if (!isSaveShortcut(event) || settingsOpen) return;
      if (document.querySelector("[data-reference-dialog]")) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      if (!record || !dirty || saving || confirmation || insertDialog) return;
      void saveRecord();
    }

    document.addEventListener("keydown", handleSaveShortcut, true);
    return () =>
      document.removeEventListener("keydown", handleSaveShortcut, true);
  }, [
    activeCollection,
    api,
    confirmation,
    dirty,
    insertDialog,
    record,
    saving,
    settingsOpen,
    showToast
  ]);

  async function saveConfiguration(nextConfig, options) {
    const result = await api.saveConfig(nextConfig, options);
    setConfig(result.config);
    const renamedActiveCollection =
      options?.schemaRenames?.collections?.[activeCollection];
    const nextCollection =
      renamedActiveCollection &&
      result.config.collections?.[renamedActiveCollection]
        ? renamedActiveCollection
        : result.config.collections?.[activeCollection]
        ? activeCollection
        : Object.keys(result.config.collections ?? {})[0];
    if (nextCollection) {
      replaceSelectionHash({ collectionName: nextCollection });
      await loadCollection(nextCollection);
    }
    showToast(t("CMS settings saved"));
    return result.config;
  }

  async function saveTableQuickFilters(collectionName, userCreated) {
    if (!config?.collections?.[collectionName]) {
      throw new Error(t("The collection is no longer available."));
    }
    const nextConfig = structuredClone(config);
    const nextList = nextConfig.collections[collectionName].views?.list;
    if (!nextList) {
      throw new Error(t("The collection does not define a table view."));
    }
    nextList.quick_filters ??= {};
    if (Object.keys(userCreated ?? {}).length) {
      nextList.quick_filters.user_created = structuredClone(userCreated);
    } else {
      delete nextList.quick_filters.user_created;
      if (!Object.keys(nextList.quick_filters.built_in ?? {}).length) {
        delete nextList.quick_filters;
      }
    }

    const result = await api.saveConfig(nextConfig);
    setConfig(result.config);
    showToast(t("Quick filters saved"));
    return (
      result.config.collections?.[collectionName]?.views?.list?.quick_filters
        ?.user_created ?? {}
    );
  }

  async function editTableField(item, column, value) {
    if (saving || column.field.startsWith("$")) return;
    if (dirty && record?.id === item.id) {
      setError(t("Save the current inspector changes before editing this table row."));
      return;
    }
    const fieldName = column.field.replace(/^properties\./, "");
    setSaving(true);
    setError("");
    try {
      const sourceRecord =
        record?.id === item.id
          ? record
          : await api.record(activeCollection, item.id);
      const nextRecord = {
        ...sourceRecord,
        properties: {
          ...(sourceRecord.properties ?? {}),
          [fieldName]: value
        }
      };
      const result = await api.save(activeCollection, nextRecord);
      setItems((current) =>
        current.map((currentItem) =>
          currentItem.id === result.item.id ? result.item : currentItem
        )
      );
      if (record?.id === item.id) setRecord(nextRecord);
      showToast(t("{0} updated", [column.label || fieldName]));
    } catch (editError) {
      setError(editError.message);
    } finally {
      setSaving(false);
    }
  }

  async function regenerateRecordFilename() {
    if (isSingleton) return;
    if (!record || !collection?.slug || saving) return;
    if (dirty) {
      setError(t("Save the current changes before regenerating its YAML filename."));
      return;
    }
    const currentFilename =
      items.find((item) => item.id === record.id)?.filename ?? record.id;
    const nextFilename = recordFileStem(record.id, collection, {
      fields: record.properties
    });
    if (nextFilename === currentFilename) {
      showToast(t("Filename already matches the configured slug"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await api.rename(activeCollection, record.id);
      setDirty(false);
      await loadCollection(activeCollection, record.id);
      showToast(
        t("{0} renamed to {1}", [currentFilename, result?.item?.filename ?? nextFilename])
      );
    } catch (renameError) {
      setError(renameError.message);
    } finally {
      setSaving(false);
    }
  }

  async function insertCollectionItem({
    choice,
    title,
    properties: initialProperties
  }) {
    assertCollectionOperation(collection, "create", items.length);
    setActiveTreeSelection("collection");
    const newRecord = instantiateNode(choice.typeName, nodeTypes, {
      order: choice.order,
      properties: initialProperties,
      usedIds: new Set(items.map((item) => item.id))
    });
    const properties = newRecord.properties;
    properties.title = title;
    if (
      newRecord.properties.slug === "" &&
      nodeTypes[choice.typeName]?.fields?.slug?.widget !== "slug"
    ) {
      properties.slug = collection.slug
        ? renderSlugTemplate(collection.slug, {
            fields: properties,
            identifierField: collection.identifier_field || "title",
            date: new Date()
          })
        : sanitizeFilenameStem(title);
    }
    const parentField = collection.hierarchy?.parent_field;
    if (parentField) properties[parentField] = choice.parent ?? null;
    const result = await api.create(activeCollection, newRecord);
    setInsertDialog(null);
    if (dirty) {
      setItems((current) => [...current, result.item]);
    } else {
      await loadCollection(activeCollection, newRecord.id);
    }
    showToast(t("{0} created", [newRecord.properties.title]));
  }

  async function copySelectedRecords() {
    if (!selectedRecordIds.size || clipboardBusy) return;
    setClipboardBusy(true);
    setError("");
    try {
      const selectedItems = items
        .filter((item) => selectedRecordIds.has(item.id))
        .sort(
          (left, right) =>
            left.order - right.order || left.title.localeCompare(right.title)
        );
      const records = await Promise.all(
        selectedItems.map((item) =>
          item.id === record?.id
            ? structuredClone(record)
            : api.record(activeCollection, item.id)
        )
      );
      setClipboard({
        kind: "collection",
        collectionName: activeCollection,
        records
      });
      showToast(
        t("{0} {1} copied", [records.length, records.length === 1 ? t("record") : t("records")])
      );
    } catch (copyError) {
      setError(copyError.message);
    } finally {
      setClipboardBusy(false);
    }
  }

  async function createRecordCopies(
    sourceRecords,
    copyContext,
    {
      copySuffix = "copy",
      titleSuffix = "",
      action = "pasted",
      focusCreated = true,
      preserveRootPlacement = false
    } = {}
  ) {
    if (isSingleton) return;
    const createdItems = [];
    try {
      const usedIds = new Set(items.map((item) => item.id));
      const usedSlugs = new Set(
        items.map((item) => String(item.properties?.slug ?? "").replace(/^\//, ""))
      );
      // Values each slug-widget field already uses in this collection.
      const usedSlugWidgetValues = new Map();
      for (const item of items) {
        for (const [fieldName, field] of Object.entries(
          nodeTypes[item.type]?.fields ?? {}
        )) {
          if (field?.widget !== "slug" || !item.properties?.[fieldName]) continue;
          if (!usedSlugWidgetValues.has(fieldName)) {
            usedSlugWidgetValues.set(fieldName, new Set());
          }
          usedSlugWidgetValues.get(fieldName).add(String(item.properties[fieldName]));
        }
      }
      const prepared = sourceRecords.map((sourceRecord) => {
        const oldHierarchyId = collectionHierarchyValue(
          sourceRecord,
          collection,
          "id_field",
          sourceRecord.id
        );
        const oldParent = collectionHierarchyValue(
          sourceRecord,
          collection,
          "parent_field",
          sourceRecord.parent ?? null
        );
        const duplicate = cloneContentNode(sourceRecord, new Set());
        refreshGeneratedIdFields(duplicate, nodeTypes);
        if (titleSuffix && duplicate.properties?.title) {
          duplicate.properties.title = `${duplicate.properties.title} ${titleSuffix}`;
        }
        duplicate.id = createId(usedIds);
        if (
          "slug" in (duplicate.properties ?? {}) &&
          nodeTypes[duplicate.type]?.fields?.slug?.widget !== "slug"
        ) {
          const sourceSlug = String(sourceRecord.properties?.slug || "");
          const copySlug = uniqueCopyName(
            sourceSlug.replace(/^\//, "") || duplicate.id,
            usedSlugs,
            copySuffix
          );
          duplicate.properties.slug = sourceSlug.startsWith("/")
            ? `/${copySlug}`
            : copySlug;
        }
        assignDuplicateSlugWidgetValues(
          duplicate,
          nodeTypes[duplicate.type],
          usedSlugWidgetValues
        );
        return {
          duplicate,
          oldHierarchyId,
          oldParent,
          newHierarchyId: collectionHierarchyValue(
            duplicate,
            collection,
            "id_field",
            duplicate.id
          )
        };
      });
      const hierarchyIdMap = new Map(
        prepared.map((entry) => [entry.oldHierarchyId, entry.newHierarchyId])
      );
      const rootHierarchyIds = new Set(
        copyContext.rootRecords.map((rootRecord) =>
          collectionHierarchyValue(
            rootRecord,
            collection,
            "id_field",
            rootRecord.id
          )
        )
      );
      const rootEntries = prepared.filter((entry) =>
        rootHierarchyIds.has(entry.oldHierarchyId)
      );
      const sourceItemByHierarchyId = new Map(
        items.map((item) => [item.hierarchy_id || item.id, item])
      );
      const destinationSiblings = preserveRootPlacement
        ? []
        : items
            .filter(
              (item) =>
                (item.parent ?? null) === (copyContext.parent ?? null)
            )
            .sort(
              (left, right) =>
                left.order - right.order ||
                left.title.localeCompare(right.title)
            );
      const focusedIndex = copyContext.focusedItem
        ? destinationSiblings.findIndex(
            (item) => item.id === copyContext.focusedItem.id
          )
        : -1;
      const previousOrder =
        focusedIndex === -1
          ? destinationSiblings.at(-1)?.order ?? -1
          : destinationSiblings[focusedIndex]?.order ?? 0;
      const nextOrder =
        focusedIndex !== -1
          ? destinationSiblings[focusedIndex + 1]?.order
          : undefined;

      prepared.forEach((entry) => {
        const parent =
          hierarchyIdMap.get(entry.oldParent) ??
          (preserveRootPlacement ? entry.oldParent : copyContext.parent) ??
          null;
        const parentField = collection.hierarchy?.parent_field;
        if (parentField) {
          entry.duplicate.properties = {
            ...(entry.duplicate.properties ?? {}),
            [parentField]: parent
          };
        } else {
          entry.duplicate.parent = parent;
        }

        const rootIndex = rootEntries.indexOf(entry);
        if (rootIndex !== -1) {
          if (preserveRootPlacement) {
            const sourceItem = sourceItemByHierarchyId.get(entry.oldHierarchyId);
            const sourceSiblings = items
              .filter(
                (item) =>
                  (item.parent ?? null) ===
                  (sourceItem?.parent ?? entry.oldParent ?? null)
              )
              .sort(
                (left, right) =>
                  left.order - right.order ||
                  left.title.localeCompare(right.title)
              );
            const sourceIndex = sourceSiblings.findIndex(
              (item) => item.id === sourceItem?.id
            );
            const sourceOrder =
              sourceItem?.order ?? entry.duplicate.order ?? 0;
            const followingOrder =
              sourceIndex === -1
                ? undefined
                : sourceSiblings[sourceIndex + 1]?.order;
            entry.duplicate.order =
              followingOrder === undefined
                ? sourceOrder + 1
                : sourceOrder + (followingOrder - sourceOrder) / 2;
          } else {
            entry.duplicate.order =
              nextOrder === undefined
                ? previousOrder + rootIndex + 1
                : previousOrder +
                  ((nextOrder - previousOrder) * (rootIndex + 1)) /
                    (rootEntries.length + 1);
          }
        }
      });

      const preparedByHierarchyId = new Map(
        prepared.map((entry) => [entry.oldHierarchyId, entry])
      );
      const copiedDepth = (entry) => {
        let depth = 0;
        let parent = preparedByHierarchyId.get(entry.oldParent);
        const visited = new Set();
        while (parent && !visited.has(parent.oldHierarchyId)) {
          visited.add(parent.oldHierarchyId);
          depth += 1;
          parent = preparedByHierarchyId.get(parent.oldParent);
        }
        return depth;
      };
      const creationOrder = [...prepared].sort(
        (left, right) => copiedDepth(left) - copiedDepth(right)
      );
      for (const entry of creationOrder) {
        const result = await api.create(activeCollection, entry.duplicate);
        createdItems.push(result.item);
      }
      const createdIds = createdItems.map((item) => item.id);
      setItems((current) => [...current, ...createdItems]);
      if (focusCreated) {
        setSelectedRecordIds(new Set(createdIds));
        setRecordSelectionAnchor(createdIds[0]);
        setActiveTreeSelection("collection");
      }
      setPageExpanded(
        (current) =>
          new Set([
            ...current,
            ...prepared
              .filter((entry) =>
                prepared.some(
                  (candidate) =>
                    candidate.oldParent === entry.oldHierarchyId
                )
              )
              .map((entry) => entry.duplicate.id)
          ])
      );
      if (focusCreated) {
        await loadRecord(activeCollection, createdIds[0]);
      }
      showToast(
        t("{0} {1} {2}", [createdIds.length, createdIds.length === 1 ? t("record") : t("records"), t(action)])
      );
      return createdIds;
    } catch (copyError) {
      if (createdItems.length) {
        await loadCollection(activeCollection, createdItems[0].id);
      }
      throw copyError;
    }
  }

  async function pasteCopiedRecords() {
    if (!collectionPasteContext || clipboardBusy || dirty || saving) return;
    setClipboardBusy(true);
    setError("");
    try {
      await createRecordCopies(
        clipboard.records,
        collectionPasteContext
      );
    } catch (pasteError) {
      setError(pasteError.message);
    } finally {
      setClipboardBusy(false);
    }
  }

  function copySelectedContent() {
    if (!copyableContentNodes.length) return;
    const nodes = copyableContentNodes.map((node) => structuredClone(node));
    setClipboard({ kind: "content", nodes });
    showToast(
      t("{0} {1} copied", [nodes.length, nodes.length === 1 ? t("content item") : t("content items")])
    );
  }

  function pasteCopiedContent() {
    if (!contentPasteDestination || clipboard?.kind !== "content") return;
    setActiveTreeSelection("content");
    const usedIds = collectNodeIds(record);
    const nodes = clipboard.nodes.map((node) => {
      const clone = cloneContentNode(node, usedIds);
      refreshGeneratedIdFields(clone, nodeTypes);
      return clone;
    });
    changeRecord((current) =>
      updateNode(current, contentPasteDestination.parentId, (parent) => {
        const children = [
          ...(parent.slots?.[contentPasteDestination.slotName] ?? [])
        ];
        children.splice(contentPasteDestination.index, 0, ...nodes);
        return {
          ...parent,
          slots: {
            ...(parent.slots ?? {}),
            [contentPasteDestination.slotName]: children
          }
        };
      })
    );
    const pastedIds = nodes.map((node) => node.id);
    setContentExpanded(
      (current) =>
        new Set([...current, contentPasteDestination.parentId])
    );
    setSelectedContentIds(new Set(pastedIds));
    setContentSelectionAnchor(pastedIds[0]);
    setSelectedId(pastedIds.at(-1));
    setSelectedContentSlot(null);
    showToast(
      t("{0} {1} pasted", [nodes.length, nodes.length === 1 ? t("content item") : t("content items")])
    );
  }

  function toggleDocumentVisibility() {
    if (!record || !documentHasHidden) return;
    changeProperty(record.id, "hidden", !record.properties?.hidden);
  }

  function toggleSelectedVisibility() {
    if (!selectedNode || !selectedNodeHasHidden) return;
    changeProperty(selectedNode.id, "hidden", !selectedNode.properties?.hidden);
  }

  async function duplicateRecords(recordIds) {
    if (!recordIds.size || saving) return;
    setSaving(true);
    setError("");
    try {
      const selectedItems = items
        .filter((item) => recordIds.has(item.id))
        .sort(
          (left, right) =>
            left.order - right.order || left.title.localeCompare(right.title)
        );
      const records = await Promise.all(
        selectedItems.map((item) =>
          item.id === record?.id
            ? structuredClone(record)
          : api.record(activeCollection, item.id)
        )
      );
      const selectedHierarchyIds = new Set(
        records.map((selectedRecord) =>
          collectionHierarchyValue(
            selectedRecord,
            collection,
            "id_field",
            selectedRecord.id
          )
        )
      );
      const rootRecords = records.filter((selectedRecord) => {
        const parent = collectionHierarchyValue(
          selectedRecord,
          collection,
          "parent_field",
          selectedRecord.parent ?? null
        );
        return !selectedHierarchyIds.has(parent);
      });
      await createRecordCopies(
        records,
        { rootRecords, parent: null, focusedItem: null },
        {
          copySuffix: "duplicate",
          titleSuffix: "duplicate",
          action: "duplicated",
          focusCreated: !dirty,
          preserveRootPlacement: true
        }
      );
    } catch (duplicateError) {
      setError(duplicateError.message);
    } finally {
      setSaving(false);
    }
  }

  function duplicateSelectedRecords() {
    if (isSingleton) return;
    return duplicateRecords(selectedRecordIds);
  }

  function duplicateCurrentRecord() {
    if (isSingleton) return;
    if (!record) return;
    return duplicateRecords(new Set([record.id]));
  }

  async function deleteRecords(recordIds) {
    assertCollectionOperation(collection, "delete");
    const selectedItems = items.filter((item) => recordIds.has(item.id));
    if (!selectedItems.length || saving) return;
    const itemByHierarchyId = new Map(
      items.map((item) => [item.hierarchy_id || item.id, item])
    );
    const depthOf = (item) => {
      let depth = 0;
      let parent = item.parent
        ? itemByHierarchyId.get(item.parent)
        : null;
      const visited = new Set();
      while (parent && !visited.has(parent.id)) {
        visited.add(parent.id);
        depth += 1;
        parent = parent.parent
          ? itemByHierarchyId.get(parent.parent)
          : null;
      }
      return depth;
    };
    const deletionOrder = [...selectedItems].sort(
      (left, right) => depthOf(right) - depthOf(left)
    );
    const currentWillBeDeleted = Boolean(record && recordIds.has(record.id));
    const currentItem = currentWillBeDeleted
      ? items.find((item) => item.id === record.id)
      : null;
    let fallbackParent = currentItem?.parent
      ? itemByHierarchyId.get(currentItem.parent)
      : null;
    while (fallbackParent && recordIds.has(fallbackParent.id)) {
      fallbackParent = fallbackParent.parent
        ? itemByHierarchyId.get(fallbackParent.parent)
        : null;
    }
    const nextId = currentWillBeDeleted
      ? fallbackParent?.id ||
        items.find((item) => !recordIds.has(item.id) && !item.parent)?.id ||
        items.find((item) => !recordIds.has(item.id))?.id ||
        null
      : record?.id || null;
    const deletedIds = new Set();
    setSaving(true);
    setError("");
    try {
      for (const item of deletionOrder) {
        await api.remove(activeCollection, item.id);
        deletedIds.add(item.id);
      }
      if (currentWillBeDeleted) {
        setDirty(false);
        await loadCollection(activeCollection, nextId);
      } else {
        setItems((current) =>
          current.filter((item) => !recordIds.has(item.id))
        );
        const nextSelection = record
          ? new Set([record.id])
          : new Set();
        setSelectedRecordIds(nextSelection);
        setRecordSelectionAnchor(record?.id || "");
        setActiveTreeSelection("collection");
      }
      showToast(
        t("{0} {1} deleted", [selectedItems.length, selectedItems.length === 1 ? t("record") : t("records")])
      );
    } catch (deleteError) {
      if (deletedIds.size) {
        setItems((current) =>
          current.filter((item) => !deletedIds.has(item.id))
        );
        setSelectedRecordIds(
          new Set(
            [...recordIds].filter((id) => !deletedIds.has(id))
          )
        );
        if (record && deletedIds.has(record.id)) {
          setDirty(false);
          await loadCollection(activeCollection);
        }
      }
      throw deleteError;
    } finally {
      setSaving(false);
    }
  }

  async function requestDeleteRecords(recordIds) {
    if (isSingleton) return;
    if (!recordIds.size || saving) return;
    if (dirty) {
      setError(t("Save or discard your changes before checking links and deleting records."));
      return;
    }
    const selectedItems = items.filter((item) => recordIds.has(item.id));
    if (!selectedItems.length) return;
    const selectedHierarchyIds = new Set(
      selectedItems.map((item) => item.hierarchy_id || item.id)
    );
    const unselectedChildren = items.filter(
      (item) =>
        item.parent &&
        selectedHierarchyIds.has(item.parent) &&
        !recordIds.has(item.id)
    );
    if (unselectedChildren.length) {
      const parentCount = new Set(
        unselectedChildren.map((item) => item.parent)
      ).size;
      setError(
        t("Select or move all children before deleting {0}.", [parentCount === 1 ? t("this parent") : t("these parents")])
      );
      return;
    }

    let deletionRecords = selectedItems;
    if (collection?.delete_files_with_record) {
      setSaving(true);
      setError("");
      try {
        deletionRecords = await Promise.all(
          selectedItems.map((item) => api.record(activeCollection, item.id))
        );
      } catch (loadError) {
        setError(loadError.message);
        return;
      } finally {
        setSaving(false);
      }
    }

    const count = selectedItems.length;
    const singular = sentenceLabel(collection?.label_singular || t("record"));
    const plural = collectionLabel;
    const deletedFilenames = collection?.delete_files_with_record
      ? [
          ...new Set(
            deletionRecords.flatMap((item) =>
              recordMediaFilenames(item, config)
            )
          )
        ]
      : [];
    const recordWarning =
      count === 1
        ? t("This permanently removes “{0}” and its YAML file.", [selectedItems[0].title])
        : t("This permanently removes the {0} selected records and their YAML files.", [count]);
    const fileWarning = deletedFilenames.length
      ? deletedFilenames.length === 1
        ? " " + t("The uploaded file “{0}” will also be permanently deleted when no other record uses it.", [deletedFilenames[0]])
        : " " + t("Unshared uploaded files will also be permanently deleted: {0}.", [deletedFilenames.join(", ")])
      : "";
    const deletionCollection = activeCollection;
    const ids = new Set(recordIds);
    const details = {
      title: t("Delete {0} {1}?", [count, count === 1 ? singular : plural]),
      description: `${recordWarning}${fileWarning}`,
      confirmLabel: count === 1 ? t("Delete {0}", [singular]) : t("Delete {0} records", [count]),
      danger: true
    };
    setConfirmation({
      ...details,
      description: t("{0} Check for links before continuing.", [details.description]),
      confirmLabel: "Check usage",
      onConfirm: async () => {
        const plan = await inspectDeletionUsage(api, config, deletionCollection, ids);
        if (plan.records.length) {
          setConfirmation({
            ...details,
            usagePlan: plan,
            onResolve: async (resolutions) => {
              setSaving(true);
              try {
                await repairDeletionUsage(api, config, plan, resolutions);
              } catch (error) {
                throw new Error(t("{0} Some links may already have been updated; retry checks the current records.", [error.message]));
              } finally {
                setSaving(false);
              }
              await deleteRecords(ids);
              await loadCollection(deletionCollection);
            }
          });
        } else {
          setConfirmation({
            ...details,
            description: t("No links found in this admin’s configured collections. {0}", [details.description]),
            onConfirm: async () => {
              const latest = await inspectDeletionUsage(api, config, deletionCollection, ids);
              if (latest.records.length) throw new Error(t("New links were found. Cancel and check usage again."));
              await deleteRecords(ids);
            }
          });
        }
        return false;
      }
    });
  }

  function requestDeleteSelectedRecords() {
    requestDeleteRecords(selectedRecordIds);
  }

  function requestDeleteCurrentRecord() {
    if (!record) return;
    requestDeleteRecords(new Set([record.id]));
  }

  function combineSelectedContent() {
    if (!combinableSelection || saving) return;
    const { nodes, label } = combinableSelection;
    const keptId = nodes[0].id;
    setActiveTreeSelection("content");
    changeRecord((current) => {
      const selection = combinableContentSelection(current, selectedContentIds, nodeTypes);
      return selection ? combineContentNodes(current, selection) : current;
    });
    setSelectedId(keptId);
    setSelectedContentIds(new Set([keptId]));
    setContentSelectionAnchor(keptId);
    setSelectedContentSlot(null);
    showToast(t("{0} {1} items combined", [nodes.length, label]));
  }

  function duplicateSelectedContent() {
    if (!record || !selectedContentIds.size) return;
    const selectedNodes = selectedTopLevelContentNodes(
      record,
      selectedContentIds,
      true
    );
    if (selectedNodes[0]?.id === record.id) {
      duplicateCurrentRecord();
      return;
    }
    const maximumViolation = slotMaximumViolationAfterDuplicating(
      record,
      selectedNodes,
      nodeTypes
    );
    if (maximumViolation) {
      const slot = nodeTypes[maximumViolation.parentType]?.slots?.[
        maximumViolation.slotName
      ];
      setError(
        t("{0} accepts at most {1} {2}.", [slot?.label || maximumViolation.slotName, maximumViolation.maximum, maximumViolation.maximum === 1 ? t("item") : t("items")])
      );
      return;
    }
    setActiveTreeSelection("content");
    const usedIds = collectNodeIds(record);
    const duplicateBySourceId = new Map();
    const parentIds = new Set();
    for (const node of selectedNodes) {
      const location = findLocation(record, node.id);
      if (!location) continue;
      const duplicate = cloneContentNode(node, usedIds);
      refreshGeneratedIdFields(duplicate, nodeTypes);
      if (duplicate.properties?.heading) {
        duplicate.properties.heading = `${duplicate.properties.heading} duplicate`;
      }
      duplicateBySourceId.set(node.id, duplicate);
      parentIds.add(location.parentId);
    }
    if (!duplicateBySourceId.size) return;

    const insertDuplicates = (node) => ({
      ...node,
      slots: Object.fromEntries(
        Object.entries(node.slots ?? {}).map(([slotName, children]) => [
          slotName,
          children.flatMap((child) => {
            const current = insertDuplicates(child);
            const duplicate = duplicateBySourceId.get(child.id);
            return duplicate ? [current, duplicate] : [current];
          })
        ])
      )
    });
    changeRecord(insertDuplicates);
    const duplicates = [...duplicateBySourceId.values()];
    const duplicateIds = duplicates.map((duplicate) => duplicate.id);
    setContentExpanded(
      (current) => new Set([...current, ...parentIds])
    );
    setSelectedId(duplicateIds.at(-1));
    setSelectedContentIds(new Set(duplicateIds));
    setContentSelectionAnchor(duplicateIds[0]);
    setSelectedContentSlot(null);
    showToast(
      t("{0} {1} duplicated", [duplicateIds.length, duplicateIds.length === 1 ? t("content item") : t("content items")])
    );
  }

  function deleteTreeSelection() {
    requestDeleteSelectedContent();
  }

  const canDeleteContentSelection =
    selectedContentIds.size > 0 &&
    !saving &&
    !(isSingleton && selectedContentIds.has(record?.id));

  function insertContentNode({ choice }) {
    setActiveTreeSelection("content");
    const node = instantiateNode(choice.typeName, nodeTypes, {
      usedIds: collectNodeIds(record)
    });
    const seededChild = firstSeededDescendant(node);
    const selectedNode = seededChild ?? node;
    changeRecord((current) =>
      updateNode(current, choice.parentId, (parent) => {
        const children = [...(parent.slots?.[choice.slotName] ?? [])];
        children.splice(choice.index, 0, node);
        return {
          ...parent,
          slots: { ...(parent.slots ?? {}), [choice.slotName]: children }
        };
      })
    );
    setContentExpanded((current) => new Set([
      ...current,
      choice.parentId,
      ...(seededChild ? [node.id] : [])
    ]));
    setSelectedId(selectedNode.id);
    setSelectedContentIds(new Set([selectedNode.id]));
    setContentSelectionAnchor(selectedNode.id);
    setSelectedContentSlot(null);
    setInsertDialog(null);
    showToast(t("{0} inserted", [nodeTypes[node.type]?.label || node.type]));
  }

  function moveContentByDrag(drag, drop) {
    if (!record || !drag?.source || drop?.kind !== "content-drop") return;
    const nodes = contentDragNodes(record, selectedContentIds, drag.nodeId);
    const plan = planContentMove(record, nodeTypes, nodes, drop);
    if (!plan) return;
    if (plan.error) {
      setError(plan.error);
      return;
    }
    setActiveTreeSelection("content");
    changeRecord(
      (current) =>
        planContentMove(
          current,
          nodeTypes,
          contentDragNodes(current, selectedContentIds, drag.nodeId),
          drop
        )?.record ?? current
    );
    setContentExpanded((current) => new Set([...current, drop.parentId]));
    setSelectedId(drag.nodeId);
    setSelectedContentSlot(null);
    if (!selectedContentIds.has(drag.nodeId)) {
      setSelectedContentIds(new Set([drag.nodeId]));
      setContentSelectionAnchor(drag.nodeId);
    }
    const moved = nodes.length > 1 ? `${nodes.length} items moved` : `${drag.label} moved`;
    const refilledLabels = (plan.refilled ?? []).flatMap((entry) => entry.labels);
    const refilledNote = refilledLabels.length
      ? `; a new empty ${refilledLabels.join(", ")} keeps the source valid`
      : "";
    showToast(moved + refilledNote);
  }

  async function moveCollectionByDrag(drag, drop) {
    if (dirty || saving || drop?.kind !== "collection-drop") return;
    const draggedItem = drag?.item;
    if (!draggedItem || draggedItem.id === drop.targetId) return;

    const siblings = items
      .filter(
        (item) =>
          item.id !== draggedItem.id && (item.parent ?? null) === (drop.parent ?? null)
      )
      .sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    let targetIndex =
      drop.position === "inside"
        ? siblings.length
        : siblings.findIndex((item) => item.id === drop.targetId);
    if (targetIndex === -1) return;
    if (drop.position === "after") targetIndex += 1;
    const previous = targetIndex > 0 ? siblings[targetIndex - 1] : null;
    const next = targetIndex < siblings.length ? siblings[targetIndex] : null;
    const order =
      previous && next
        ? ((previous.order ?? 0) + (next.order ?? 0)) / 2
        : previous
          ? (previous.order ?? 0) + 1
          : next
            ? (next.order ?? 0) - 1
            : 0;

    setSaving(true);
    setError("");
    try {
      const sourceRecord =
        record?.id === draggedItem.id
          ? structuredClone(record)
          : await api.record(activeCollection, draggedItem.id);
      sourceRecord.order = order;
      const parentField = collection.hierarchy?.parent_field;
      if (parentField) {
        sourceRecord.properties = {
          ...(sourceRecord.properties ?? {}),
          [parentField]: drop.parent ?? null
        };
      } else {
        sourceRecord.parent = drop.parent ?? null;
      }

      const result = await api.save(activeCollection, sourceRecord);
      setItems((current) =>
        current.map((item) => (item.id === result.item.id ? result.item : item))
      );
      if (record?.id === sourceRecord.id) {
        setRecord(sourceRecord);
        setDirty(false);
      }
      if (drop.parent) {
        const parentItem = items.find(
          (item) => (item.hierarchy_id || item.id) === drop.parent
        );
        if (parentItem) {
          setPageExpanded((current) => new Set([...current, parentItem.id]));
        }
      }
      showToast(t("{0} moved", [draggedItem.title]));
    } catch (moveError) {
      setError(moveError.message);
    } finally {
      setSaving(false);
    }
  }

  function moveSelected(direction) {
    const location = findLocation(record, selectedId);
    if (!location) return;
    const destination = location.index + direction;
    if (destination < 0 || destination >= location.children.length) return;
    changeRecord((current) =>
      updateNode(current, location.parentId, (parent) => {
        const children = [...parent.slots[location.slotName]];
        const [moving] = children.splice(location.index, 1);
        children.splice(destination, 0, moving);
        return {
          ...parent,
          slots: { ...parent.slots, [location.slotName]: children }
        };
      })
    );
  }

  function deleteSelectedContent(nodes, selectedCount) {
    if (!record || !nodes.length) return;
    const deletedIds = new Set(nodes.map((node) => node.id));
    const firstLocation = findLocation(record, nodes[0].id);
    const nextSelectedId = firstLocation?.parentId || record.id;
    const removeNodes = (node) => ({
      ...node,
      slots: Object.fromEntries(
        Object.entries(node.slots ?? {}).map(([slotName, children]) => [
          slotName,
          children
            .filter((child) => !deletedIds.has(child.id))
            .map(removeNodes)
        ])
      )
    });
    setActiveTreeSelection("content");
    changeRecord(removeNodes);
    setSelectedId(nextSelectedId);
    setSelectedContentIds(new Set([nextSelectedId]));
    setContentSelectionAnchor(nextSelectedId);
    setSelectedContentSlot(null);
    showToast(
      t("{0} {1} deleted", [selectedCount, selectedCount === 1 ? t("content item") : t("content items")])
    );
  }

  function requestDeleteSelectedContent() {
    if (!record || !selectedContentIds.size || saving) return;
    const selectedNodes = selectedTopLevelContentNodes(
      record,
      selectedContentIds,
      true
    );
    if (!selectedNodes.length) return;
    if (selectedNodes[0].id === record.id) {
      requestDeleteCurrentRecord();
      return;
    }
    const violation = slotMinimumViolationAfterRemoving(
      record,
      new Set(selectedNodes.map((node) => node.id)),
      nodeTypes
    );
    if (violation) {
      const slot = nodeTypes[violation.parentType]?.slots?.[violation.slotName];
      setError(
        t("{0} requires at least {1} {2}.", [slot?.label || violation.slotName, violation.minimum, violation.minimum === 1 ? t("item") : t("items")])
      );
      return;
    }
    const count = selectedContentIds.size;
    const nestedNote = selectedNodes.some(
      (node) => descendantIds(node).size
    )
      ? " " + t("Nested content inside them will also be removed.")
      : "";
    setConfirmation({
      title: t("Delete {0} {1}?", [count, count === 1 ? t("content item") : t("content items")]),
      description: t("This removes the selected content from the current record.{0}", [nestedNote]),
      confirmLabel: count === 1 ? t("Delete item") : t("Delete {0} items", [count]),
      danger: true,
      onConfirm: () => deleteSelectedContent(selectedNodes, count)
    });
  }

  function changeContentExpansion(ids, expand) {
    if (!expand && selectedSlotTarget) {
      const parentPath = getNodePath(record, selectedSlotTarget.parentId);
      if (parentPath.some((node) => ids.includes(node.id))) {
        clearContentSelection();
      }
    }
    setContentExpanded((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (expand) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function renderPreviewPane(onCollectionClick) {
    return (
      <section className="center-pane">
        <div className="pane-heading">
          <div className="breadcrumbs" ref={breadcrumbRef}>
            <button
              type="button"
              className="breadcrumb-link"
              title={
                isTableView
                  ? t("Back to {0}", [collection?.label])
                  : collection?.label
              }
              onClick={onCollectionClick}
            >
              {collection?.label}
            </button>
            {selectedBreadcrumbPath.length ? (
              selectedBreadcrumbPath.map((node, index, path) => {
                const label =
                  index === 0
                    ? node.properties?.title || node.id
                    : nodeTypes[node.type]?.label || node.type;
                const isCurrent = !selectedSlotTarget && index === path.length - 1;
                return (
                  <span className="breadcrumb-segment" key={node.id}>
                    <ChevronRight size={13} aria-hidden="true" />
                    <button
                      type="button"
                      className={cx(
                        "breadcrumb-link",
                        isCurrent && "is-current"
                      )}
                      title={label}
                      aria-current={isCurrent ? "page" : undefined}
                      onClick={() => selectBreadcrumbNode(node.id)}
                    >
                      {label}
                    </button>
                  </span>
                );
              }).concat(
                selectedSlotTarget
                  ? [
                      <span
                        className="breadcrumb-segment"
                        key={`slot:${selectedSlotTarget.parentId}:${selectedSlotTarget.slotName}`}
                      >
                        <ChevronRight size={13} aria-hidden="true" />
                        <button
                          type="button"
                          className="breadcrumb-link is-current"
                          title={t("{0} slot", [selectedSlotLabel])}
                          aria-current="page"
                          onClick={() =>
                            changeContentSlotSelection({
                              parentId: selectedSlotTarget.parentId,
                              slotName: selectedSlotTarget.slotName
                            })
                          }
                        >
                          {selectedSlotLabel}
                        </button>
                      </span>
                    ]
                  : []
              )
            ) : (
              <span className="breadcrumb-segment">
                <ChevronRight size={13} />
                <strong>{t("No selection")}</strong>
              </span>
            )}
          </div>
          <div className="pane-heading__right">
            <span className="status-pill">
              <i />
              {t("Draft workspace")}
            </span>
          </div>
        </div>
        {record ? (
          <Preview
            PreviewComponent={PreviewComponent}
            record={previewRecord}
            selectedId={selectedId}
            selectedIds={selectedContentIds}
            nodeTypes={nodeTypes}
            collection={collection}
            content={previewContent}
            onSelectNode={selectPreviewNode}
            revealRequest={previewRevealRequest}
            siteName={config.site?.name}
          />
        ) : (
          <EmptyState
            title={t("No {0} selected", [sentenceLabel(collection?.label_singular || t("item"))])}
          />
        )}
      </section>
    );
  }

  if (!config && loading) {
    return (
      <div className="boot-screen">
        <BrandMark />
        <Spinner />
        <span>{t("Opening miniCMS")}</span>
      </div>
    );
  }

  if (!config && error) {
    return (
      <div className="boot-screen boot-screen--error">
        <CircleAlert size={28} />
        <strong>{t("Could not open the studio")}</strong>
        <p>{t(error)}</p>
        <button type="button" className="button button--primary" onClick={() => location.reload()}>
          <RefreshCw size={15} />{" " + t("Retry")}
        </button>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <nav className="collection-nav" aria-label={t("Collections")}>
          {navigationCollections.map((entry) => {
            const Icon = iconFor(entry.icon, Files);
            return (
              <span className="collection-nav__entry" key={entry.name}>
                <button
                  type="button"
                  className={cx(entry.name === activeCollection && "is-active")}
                  onClick={() => switchCollection(entry.name)}
                >
                  <Icon size={15} strokeWidth={1.8} />
                  {entry.label}
                </button>
              </span>
            );
          })}
          <button
            type="button"
            className="collection-nav__settings"
            onClick={() =>
              runAfterDiscardCheck(() => setSettingsOpen(true))
            }
          >
            <Settings2 size={15} strokeWidth={1.8} />
            {t("Settings")}
          </button>
        </nav>

        <div className="topbar__actions">
          <LanguageSelect />
          <span className={cx("save-state", dirty && "save-state--dirty")}>
            <i />
            {dirty ? t("Unsaved changes") : t("All changes saved")}
          </span>
          {config?.site?.publish === true && api.publication && typeof buildSite === "function" && (
            <button
              type="button"
              className="button button--secondary"
              onClick={publishSite}
              disabled={dirty || saving || publishing}
              title={dirty ? t("Save your changes before publishing") : undefined}
            >
              {publishing ? <><Spinner small />{" " + t("Publishing site")}</> : t("Publish site")}
            </button>
          )}
          <div className="save-actions">
            <button
              type="button"
              className="button button--save"
              aria-keyshortcuts="Control+S Meta+S"
              title={t("Save (Command/Ctrl+S)")}
              onClick={saveRecord}
              disabled={!record || !dirty || saving}
            >
              {saving ? <Spinner small /> : dirty ? <Save size={15} /> : <Check size={15} />}
              {saving ? t("Saving") : t("Save")}
            </button>
            {deployment?.supportsSkip && (
              <DeploymentControl
                active={skipDeployments}
                onChange={updateSkipDeployments}
              />
            )}
          </div>
          <button
            type="button"
            className={cx(
              "adapter-account",
              adapterSession.authenticated && "is-authenticated"
            )}
            title={
              adapterSession.authenticationRequired
                ? adapterSession.authenticated
                  ? t("Sign out {0}", [adapterSession.login || accountLabel])
                  : t("Sign in with GitHub")
                : accountLabel
            }
            aria-label={
              adapterSession.authenticationRequired
                ? adapterSession.authenticated
                  ? t("Sign out {0}", [adapterSession.login || accountLabel])
                  : t("Sign in with GitHub")
                : accountLabel
            }
            disabled={!adapterSession.authenticationRequired || authenticating}
            onClick={toggleAdapterSession}
          >
            {authenticating ? (
              <Spinner small />
            ) : adapterSession.avatarUrl ? (
              <img src={adapterSession.avatarUrl} alt="" />
            ) : adapterSession.provider === "github" ? (
              <Github size={16} />
            ) : (
              <HardDrive size={15} />
            )}
            <span>{accountLabel}</span>
          </button>
        </div>
      </header>

      <main
        ref={workspaceRef}
        className={cx("workspace", isTableView && "workspace--table")}
        style={workspaceStyle}
      >
        {isTableView && (
          <div className="table-surface">
            <div className="table-surface__table" hidden={tablePreviewVisible}>
              <CollectionTable
                key={collection.name}
                collection={collection}
                collections={collections}
                items={treeItems}
                nodeTypes={nodeTypes}
                selectedId={inspectorRecord?.id}
                loading={loading}
                search={search}
                editing={saving}
                focusedInspector={inspectorPanelFocused}
                navigationDisabled={Boolean(settingsOpen || confirmation || insertDialog || tablePreviewVisible)}
                onSearch={setSearch}
                onSelect={selectRecord}
                onCreate={
                  collectionCanCreate ? () => setInsertDialog("collection") : undefined
                }
                onOpenPreview={
                  collectionHasPreview
                    ? () => setTableSurface("preview")
                    : undefined
                }
                onSaveQuickFilters={(userCreated) =>
                  saveTableQuickFilters(collection.name, userCreated)
                }
                onEdit={editTableField}
              />
            </div>
            {tablePreviewVisible &&
              renderPreviewPane(() => setTableSurface("table"))}
          </div>
        )}

        {!isTableView && (
          <aside ref={leftRailRef} className={cx("left-rail", isSingleton && "left-rail--singleton")}>
          {!isSingleton && <section className="rail-section rail-section--documents">
            <div className="panel-heading">
              <div>
                <span>{collection?.label}</span>
                <small>{items.length}</small>
              </div>
            </div>
            <div className="document-toolbar" aria-label={t("Document actions")}>
              <button
                type="button"
                title={
                  collectionCanCreate
                    ? t("New {0}", [collection?.label_singular])
                    : t("New {0} is disabled", [collection?.label_singular])
                }
                disabled={!collectionCanCreate}
                onClick={() => setInsertDialog("collection")}
              >
                <Plus size={18} />
              </button>
              {documentHasHidden && (
                <button
                  type="button"
                  title={
                    record?.properties?.hidden
                      ? t("Show page")
                      : t("Hide page")
                  }
                  disabled={!record}
                  onClick={toggleDocumentVisibility}
                >
                  {record?.properties?.hidden ? <Eye size={18} /> : <EyeOff size={18} />}
                </button>
              )}
              <span className="document-toolbar__separator" />
              <button
                type="button"
                title={t("Duplicate selected {0}", [collectionLabel])}
                disabled={!selectedRecordIds.size || saving}
                onClick={duplicateSelectedRecords}
              >
                <Copy size={18} />
              </button>
              <button
                type="button"
                title={t("Copy selected {0}", [collectionLabel])}
                disabled={!selectedRecordIds.size || clipboardBusy}
                onClick={copySelectedRecords}
              >
                <ClipboardCopy size={18} />
              </button>
              <button
                type="button"
                title={t("Paste copied {0}", [collectionLabel])}
                disabled={
                  !collectionPasteContext ||
                  dirty ||
                  saving ||
                  clipboardBusy
                }
                onClick={pasteCopiedRecords}
              >
                <ClipboardPaste size={18} />
              </button>
              <button
                type="button"
                className="danger"
                title={t("Delete selected {0}", [collectionLabel])}
                disabled={!selectedRecordIds.size || saving}
                onClick={requestDeleteSelectedRecords}
              >
                <Trash2 size={18} />
              </button>
            </div>
            <div className="search">
              <Search size={14} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={t("Find {0}…", [collectionLabel])}
              />
              {search && (
                <button type="button" aria-label={t("Clear search")} onClick={() => setSearch("")}>
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="rail-scroll" onClick={() => clearCollectionSelection()}>
              <CollectionTree
                items={treeItems}
                collection={collection}
                nodeTypes={nodeTypes}
                selectedIds={selectedRecordIds}
                selectionAnchor={recordSelectionAnchor}
                focusId={
                  recordFocus?.forSelection === selectedRecordIds
                    ? recordFocus.id
                    : record?.id ?? ""
                }
                onSelectionChange={changeCollectionSelection}
                expanded={pageExpanded}
                onExpansionChange={(ids, expand) =>
                  setPageExpanded((current) => {
                    const next = new Set(current);
                    for (const id of ids) {
                      if (expand) next.add(id);
                      else next.delete(id);
                    }
                    return next;
                  })
                }
                onDeleteSelection={
                  selectedRecordIds.size && !saving ? requestDeleteSelectedRecords : null
                }
                onMove={moveCollectionByDrag}
                dragEnabled={!dirty && !saving}
                search={search}
              />
            </div>
          </section>}

          {!isSingleton && <ResizeHandle
            axis="y"
            label={t("Resize collection and content trees")}
            onResize={resizeTreeSplit}
          />}

          <section className="rail-section rail-section--structure">
            <div className="panel-heading">
              <div>
                <span>{t("Content structure")}</span>
              </div>
            </div>
            <div className="document-toolbar content-toolbar" aria-label={t("Content node actions")}>
              <button
                type="button"
                title={
                  selectedSlotTarget
                    ? selectedSlotCanInsert
                      ? t("Insert content into {0}", [selectedSlotLabel])
                      : t("{0} cannot accept more content", [selectedSlotLabel])
                    : selectedSlotCanInsert
                      ? t("Insert content")
                      : t("No content can be inserted here")
                }
                disabled={!record || !selectedSlotCanInsert}
                onClick={() => setInsertDialog("content")}
              >
                <Plus size={18} />
              </button>
              {selectedNodeHasHidden && (
                <button
                  type="button"
                  title={selectedNode?.properties?.hidden ? t("Show content") : t("Hide content")}
                  disabled={!selectedNode}
                  onClick={toggleSelectedVisibility}
                >
                  {selectedNode?.properties?.hidden ? <Eye size={18} /> : <EyeOff size={18} />}
                </button>
              )}
              <span className="document-toolbar__separator" />
              <button
                type="button"
                title={t("Duplicate selected content")}
                disabled={!canDeleteContentSelection}
                hidden={isSingleton && selectedContentIds.has(record?.id)}
                onClick={duplicateSelectedContent}
              >
                <Copy size={18} />
              </button>
              <button
                type="button"
                title={t("Copy selected content")}
                disabled={!copyableContentNodes.length}
                onClick={copySelectedContent}
              >
                <ClipboardCopy size={18} />
              </button>
              <button
                type="button"
                title={t("Paste copied content")}
                disabled={!contentPasteDestination}
                onClick={pasteCopiedContent}
              >
                <ClipboardPaste size={18} />
              </button>
              {combinableSelection && (
                <button
                  type="button"
                  title={t("Combine {0} {1} items into one", [combinableSelection.nodes.length, combinableSelection.label])}
                  disabled={saving}
                  onClick={combineSelectedContent}
                >
                  <Combine size={18} />
                </button>
              )}
              <button
                type="button"
                className="danger"
                title={t("Delete selected content")}
                disabled={!selectedContentIds.size || saving || (isSingleton && selectedContentIds.has(record?.id))}
                hidden={isSingleton && selectedContentIds.has(record?.id)}
                onClick={deleteTreeSelection}
              >
                <Trash2 size={18} />
              </button>
            </div>
            <div className="rail-scroll" onClick={clearContentSelection}>
              {loading && !record ? (
                <div className="panel-loader">
                  <Spinner />
                </div>
              ) : record ? (
                <ContentTree
                  record={record}
                  nodeTypes={nodeTypes}
                  selectedIds={selectedContentIds}
                  selectedSlot={selectedContentSlot}
                  selectionAnchor={contentSelectionAnchor}
                  focusId={contentFocusId}
                  onSelectionChange={changeContentStructureSelection}
                  onSlotSelectionChange={changeContentSlotSelection}
                  expanded={contentExpanded}
                  onExpansionChange={changeContentExpansion}
                  onDeleteSelection={
                    canDeleteContentSelection ? deleteTreeSelection : null
                  }
                  onMove={moveContentByDrag}
                  dragEnabled={!saving}
                />
              ) : (
                <EmptyState title={t("No item selected")} />
              )}
            </div>
          </section>
          </aside>
        )}

        {!isTableView && (
          <ResizeHandle
            axis="x"
            label={t("Resize collection trees and preview")}
            onResize={resizeTreeLeft}
          />
        )}

        {!isTableView && renderPreviewPane(() => clearCollectionSelection())}

        <ResizeHandle
          axis="x"
          label={
            isTableView
              ? t("Resize table and inspector")
              : t("Resize preview and inspector")
          }
          onResize={resizeInspector}
        />

        <aside className="right-rail">
          <div className="pane-heading">
            {selectedSlotTarget ? (
              <strong className="inspector-selection-title">{t("Slot")}</strong>
            ) : multipleTreeSelection ? (
              <strong className="inspector-selection-title">{t("Selection")}</strong>
            ) : (
              <div className="inspector-tabs">
                {inspectorPanels.map((panel) => (
                  <button
                    type="button"
                    key={panel.name}
                    className={cx(effectivePanel === panel.name && "is-active")}
                    onClick={() => setActivePanel(panel.name)}
                  >
                    {panel.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {selectedSlotTarget ? (
            <EmptyState icon={Layers3} title={t("{0} slot", [selectedSlotLabel])}>
              {selectedSlotTarget.children.length}{" "}
              {selectedSlotTarget.children.length === 1 ? t("item") : t("items")}.{" "}
              {selectedSlotCanInsert
                ? t("Use the + action to insert content into this slot.")
                : selectedSlotAtMaximum
                  ? t("This slot has reached its configured limit.")
                  : t("No content types can be added to this slot.")}
            </EmptyState>
          ) : multipleTreeSelection ? (
            <MultiSelectionNotice
              count={multipleTreeSelection.count}
              label={multipleTreeSelection.label}
              icon={multipleTreeSelection.icon}
            />
          ) : loading && !inspectorRecord ? (
            <div className="panel-loader">
              <Spinner />
            </div>
          ) : (
            <Inspector
              record={inspectorRecord}
              loading={loading}
              selectedId={selectedId}
              nodeTypes={nodeTypes}
              collection={collection}
              collections={collections}
              items={items}
              activePanel={effectivePanel}
              focused={inspectorPanelFocused}
              onFocus={openInspectorPanelFocus}
              onExitFocus={closeInspectorPanelFocus}
              onPropertyChange={changeProperty}
              onPropertyPreview={previewProperty}
              onPropertyPreviewEnd={clearPropertyPreview}
              onMove={moveSelected}
              onDelete={requestDeleteSelectedContent}
              onDuplicate={duplicateSelectedContent}
              onDuplicateRecord={isSingleton ? undefined : duplicateCurrentRecord}
              onDeleteRecord={isSingleton ? undefined : requestDeleteCurrentRecord}
              onRenameFile={isSingleton ? undefined : regenerateRecordFilename}
              renameDisabled={saving}
            />
          )}
        </aside>
      </main>

      {error && (
        <div className="error-banner">
          <CircleAlert size={16} />
          <span>{t(error)}</span>
          <button type="button" aria-label={t("Dismiss error")} onClick={() => setError("")}>
            <X size={15} />
          </button>
        </div>
      )}

      {toast && (
        <div className="toast">
          <Check size={15} />
          {toast}
        </div>
      )}

      {insertDialog && (
        <InsertionDialog
          kind={insertDialog}
          modes={
            insertDialog === "collection"
              ? collectionInsertModes
              : contentInsertModes
          }
          nodeTypes={nodeTypes}
          collection={insertDialog === "collection" ? collection : undefined}
          collections={collections}
          onCancel={() => setInsertDialog(null)}
          onInsert={
            insertDialog === "collection"
              ? insertCollectionItem
              : insertContentNode
          }
        />
      )}

      {confirmation && (confirmation.usagePlan ? (
        <ReferenceDeletionDialog
          {...confirmation}
          config={editorSchema}
          onCancel={() => setConfirmation(null)}
        />
      ) : (
        <ConfirmationDialog
          {...confirmation}
          onCancel={() => setConfirmation(null)}
        />
      ))}

      {settingsOpen && (
        <ConfigurationEditor
          config={config}
          onClose={() => setSettingsOpen(false)}
          onSave={saveConfiguration}
          deploymentControl={
            deployment?.supportsSkip
              ? {
                  active: skipDeployments,
                  onChange: updateSkipDeployments
                }
              : null
          }
        />
      )}

    </div>
  );
}
