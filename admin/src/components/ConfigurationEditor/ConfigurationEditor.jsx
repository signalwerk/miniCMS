import { t } from "../../i18n/messages.js";
import { LanguageOptions, useInterfaceLanguage } from "../../i18n/LanguageSelect.jsx";
import { editorLabel } from "../../i18n/schema.js";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  CircleAlert,
  Copy,
  Database,
  FileCog,
  FileText,
  Files,
  FolderTree,
  GripVertical,
  Layers3,
  Pencil,
  Plus,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X
} from "lucide-react";
import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState
} from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors
} from "@dnd-kit/core";
import {
  DRAG_OVERLAY_MODIFIERS,
  ICON_NAMES,
  TREE_AUTO_SCROLL,
  cx,
  iconFor,
  isSaveShortcut
} from "../../model/editor.js";
import {
  filterOperatorsForField,
  isFilterExpressionEmpty
} from "../../model/advancedFilter.js";
import {
  createContentTypeDefinition,
  createSchemaOperations,
  deleteSchemaEntryOperation,
  duplicateSchemaEntry,
  internalLinkCollectionEntries,
  markSchemaEntryFresh,
  reconcileMarkdownInternalLinks,
  reconcileSlotDefaultTemplates,
  renameSchemaEntry,
  schemaRenameError
} from "../../model/configuration.js";
import {
  SYSTEM_FIELD_DEFINITIONS,
  tableRelationOptions
} from "../../model/views.js";
import {
  focusableElements,
  isolateFocusSurface
} from "../../model/focus.js";
import { useAdapter } from "../../adapters/AdapterContext.jsx";
import { isGeneratedIdWidget } from "../../../../core/id.js";
import {
  DEFAULT_IMAGE_PROCESSING,
  IMAGE_FITS,
  IMAGE_FORMATS
} from "../../../../core/image-service.js";
import {
  DEFAULT_FILE_ACCEPT,
  DEFAULT_IMAGE_ACCEPT,
  acceptTokens,
  validateMediaAccept
} from "../../../../core/media.js";
import { slugWidgetTemplateFieldNames } from "../../../../core/slug.js";
import {
  REFERENCE_SET_DEFAULTS,
  compatibleReferenceSetEntries,
  reconcileInlineReferenceSet,
  removeReferenceSet,
  setReferenceSetCollections
} from "../../model/referenceSets.js";
import { ConfirmationDialog } from "../Dialogs/Dialogs.jsx";
import { DeploymentControl } from "../DeploymentControl/DeploymentControl.jsx";
import { Spinner } from "../Common/Common.jsx";
import { FilterExpressionEditor } from "../AdvancedFilter/AdvancedFilter.jsx";
import { parsedContentUrl, resolvedUrlLabel } from "../../model/url.js";
import "./ConfigurationEditor.scss";

const WIDGET_OPTIONS = [
  ["string", "Single-line text"],
  ["slug", "Slug"],
  ["url", "URL"],
  ["text", "Long text"],
  ["markdown", "Rich text / Markdown"],
  ["select", "Dropdown"],
  ["boolean", "On / off"],
  ["datetime", "Date"],
  ["number", "Number"],
  ["file", "File upload"],
  ["image", "Image upload"],
  ["reference", "Collection reference"],
  ["tags", "Tags"],
  ["id", "Generated ID"]
];

const SLUG_TEMPLATE_WIDGETS = new Set([
  "string",
  "text",
  "url",
  "markdown",
  "select",
  "datetime",
  "number",
  "id"
]);

function withoutSlugTemplateField(template, fieldName) {
  return String(template ?? "")
    .replace(
      new RegExp(`{{\\s*(?:fields\\.)?${fieldName}\\s*}}`, "g"),
      ""
    )
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

function generatedIdFieldName(type) {
  return Object.entries(type?.fields ?? {}).find(([, field]) =>
    isGeneratedIdWidget(field?.widget)
  )?.[0];
}

const SYSTEM_FIELD_OPTIONS = [
  ["$id", "Record ID"],
  ["$filename", "File name"],
  ["$storage_path", "Storage path"],
  ["$created_at", "Created"],
  ["$updated_at", "Updated"]
];

const INLINE_REFERENCE_PREVIEW_WIDGETS = new Set([
  "string",
  "text",
  "url",
  "markdown",
  "select",
  "boolean",
  "datetime",
  "number",
  "id",
  "uuid"
]);

const REFERENCE_SET_NUMBER_STYLE_OPTIONS = [
  ["decimal", "1, 2, 3"],
  ["lower-alpha", "a, b, c"],
  ["upper-alpha", "A, B, C"],
  ["lower-roman", "i, ii, iii"],
  ["upper-roman", "I, II, III"]
];

const REFERENCE_SET_BACKLINK_OPTIONS = [
  ["all", "Every occurrence"],
  ["first", "First occurrence"],
  ["none", "No backlinks"]
];

const FIELD_DISPLAY_OPTIONS = [
  ["", "Automatic"],
  ["text", "Text"],
  ["date", "Date"],
  ["datetime", "Date and time"],
  ["toggle", "Toggle"],
  ["select", "Dropdown label"],
  ["badge", "Badge"],
  ["code", "Code"],
  ["image", "Image"]
];

const FIELD_APPEARANCE_OPTIONS = [
  ["", "Default"],
  ["title", "Title"],
  ["muted", "Muted"],
  ["monospace", "Monospaced"]
];

const REFERENCE_SELECTION_KIND_OPTIONS = [
  ["image_region", "Image region"],
  ["image_point", "Image point"]
];

function slugifyKey(value, fallback = "item") {
  const key = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return key || fallback;
}

function labelFromKey(value) {
  const label = String(value || "")
    .replace(/[_-]+/g, " ")
    .trim();
  return label ? label[0].toUpperCase() + label.slice(1) : "Untitled";
}

function uniqueKey(mapping, preferred) {
  const base = slugifyKey(preferred);
  let candidate = base;
  let suffix = 2;
  while (Object.hasOwn(mapping ?? {}, candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function moveMappingEntry(mapping, key, direction) {
  const entries = Object.entries(mapping ?? {});
  const index = entries.findIndex(([name]) => name === key);
  const destination = index + direction;
  if (index < 0 || destination < 0 || destination >= entries.length) {
    return mapping;
  }
  const nextEntries = [...entries];
  const [moving] = nextEntries.splice(index, 1);
  nextEntries.splice(destination, 0, moving);
  return Object.fromEntries(nextEntries);
}

function moveArrayEntry(entries, sourceIndex, destinationIndex) {
  const nextEntries = [...entries];
  const [moving] = nextEntries.splice(sourceIndex, 1);
  nextEntries.splice(destinationIndex, 0, moving);
  return nextEntries;
}

function moveMappingEntryTo(mapping, key, destinationIndex) {
  const entries = Object.entries(mapping ?? {});
  const sourceIndex = entries.findIndex(([name]) => name === key);
  if (
    sourceIndex < 0 ||
    destinationIndex < 0 ||
    destinationIndex >= entries.length ||
    sourceIndex === destinationIndex
  ) {
    return mapping;
  }
  return Object.fromEntries(
    moveArrayEntry(entries, sourceIndex, destinationIndex)
  );
}

function moveTypeFieldTo(type, fieldKey, sourceIndex, destinationIndex) {
  const direction = Math.sign(destinationIndex - sourceIndex);
  if (!direction) return;
  for (
    let currentIndex = sourceIndex;
    currentIndex !== destinationIndex;
    currentIndex += direction
  ) {
    type.fields = moveMappingEntry(type.fields, fieldKey, direction);
    for (const panel of Object.values(type.views?.detail?.panels ?? {})) {
      for (const group of Object.values(panel.groups ?? {})) {
        const references = group.fields ?? [];
        const referenceIndex = references.findIndex(
          (reference) =>
            (typeof reference === "string"
              ? reference
              : reference.field) === fieldKey
        );
        const referenceDestination = referenceIndex + direction;
        if (
          referenceIndex !== -1 &&
          referenceDestination >= 0 &&
          referenceDestination < references.length
        ) {
          const [moving] = references.splice(referenceIndex, 1);
          references.splice(referenceDestination, 0, moving);
        }
      }
    }
  }
}

function removePublishedReferenceSelection(config, collectionKey, selectionKey) {
  const selections =
    config.collections?.[collectionKey]?.views?.reference?.selections;
  if (selections) {
    delete selections[selectionKey];
    if (!Object.keys(selections).length) {
      delete config.collections[collectionKey].views.reference.selections;
    }
  }
  for (const type of Object.values(config.node_types ?? {})) {
    for (const field of Object.values(type.fields ?? {})) {
      if (
        field.widget !== "reference" ||
        field.collection !== collectionKey ||
        !Array.isArray(field.selections)
      ) {
        continue;
      }
      field.selections = field.selections.filter(
        (name) => name !== selectionKey
      );
      if (!field.selections.length) delete field.selections;
    }
  }
}

function clearPublishedReferenceSelections(config, collectionKey) {
  const names = Object.keys(
    config.collections?.[collectionKey]?.views?.reference?.selections ?? {}
  );
  for (const name of names) {
    removePublishedReferenceSelection(config, collectionKey, name);
  }
}

function reconcileReferenceFieldsForCollection(config, collectionKey) {
  const collection = config.collections?.[collectionKey];
  if (!collection) return;
  const targetTypes = collection.allowed_types ?? [collection.node_type];
  const targetFields = config.node_types?.[collection.node_type]?.fields ?? {};
  const systemFields = new Set(SYSTEM_FIELD_OPTIONS.map(([name]) => name));
  const publishedSelections =
    collection.views?.reference?.selections ?? {};

  for (const type of Object.values(config.node_types ?? {})) {
    for (const field of Object.values(type.fields ?? {})) {
      const inlineReference = field.blocknote?.inline_reference;
      if (
        field.widget === "markdown" &&
        inlineReference?.collection === collectionKey
      ) {
        if (
          inlineReference.preview_field &&
          !systemFields.has(inlineReference.preview_field) &&
          !INLINE_REFERENCE_PREVIEW_WIDGETS.has(
            targetFields[inlineReference.preview_field]?.widget
          )
        ) {
          delete inlineReference.preview_field;
        }
        continue;
      }
      if (
        !["reference", "tags"].includes(field.widget) ||
        field.collection !== collectionKey
      ) {
        continue;
      }
      if (field.widget === "tags") {
        delete field.value_field;
        delete field.allowed_types;
        delete field.selections;
        continue;
      }
      if (Array.isArray(field.allowed_types)) {
        field.allowed_types = field.allowed_types.filter((name) =>
          targetTypes.includes(name)
        );
        if (!field.allowed_types.length) delete field.allowed_types;
      }
      if (
        field.value_field &&
        !systemFields.has(field.value_field) &&
        !targetFields[field.value_field]
      ) {
        delete field.value_field;
      }
      if (Array.isArray(field.selections)) {
        const enabled = new Set(field.selections);
        const available = Object.keys(publishedSelections).filter((name) =>
          enabled.has(name)
        );
        const sourceField =
          publishedSelections[available[0]]?.options?.field;
        field.selections = available.filter(
          (name) =>
            publishedSelections[name]?.options?.field === sourceField
        );
        if (!field.selections.length) delete field.selections;
      }
    }
  }
}

function setOptional(target, key, value) {
  if (value === "" || value === undefined || value === null) delete target[key];
  else target[key] = value;
}

function Switch({ checked, onChange, label, ...props }) {
  return (
    <button
      {...props}
      type="button"
      className={cx("switch", checked && "switch--on")}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function FormField({ label, hint, optional = false, children }) {
  const labelId = useId();
  const control = isValidElement(children)
    ? cloneElement(children, {
        "aria-labelledby":
          children.props["aria-labelledby"] ||
          (children.props["aria-label"] ? undefined : labelId)
      })
    : children;
  return (
    <div className="configuration-form-field">
      <span id={labelId} className="configuration-form-field__label">
        <strong>{label}</strong>
        {optional && <small>{t("Optional")}</small>}
      </span>
      {control}
      {hint && <small className="configuration-form-field__hint">{hint}</small>}
    </div>
  );
}

function TextInput({ value, onChange, ...props }) {
  return (
    <input
      {...props}
      value={value ?? ""}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function SelectInput({ value, onChange, children, ...props }) {
  return (
    <span className="configuration-select">
      <select
        {...props}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
      <ChevronDown size={14} />
    </span>
  );
}

function IconSelect({
  value,
  onChange,
  includeDefault = false,
  defaultIcon: DefaultIcon = FileText,
  ...props
}) {
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const listboxId = useId();
  const values = [
    ...(includeDefault ? [""] : []),
    ...ICON_NAMES,
    ...(value && !ICON_NAMES.includes(value) ? [value] : [])
  ];
  const options = values.map((optionValue) => ({
    value: optionValue,
    label: t(optionValue ? labelFromKey(optionValue) : "Default")
  }));
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === (value || ""))
  );
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);
  const selectedOption = options[selectedIndex] ?? options[0];
  const SelectedIcon = selectedOption?.value
    ? iconFor(selectedOption.value, DefaultIcon)
    : DefaultIcon;

  useEffect(() => {
    if (!open) return undefined;
    setActiveIndex(selectedIndex);
    function handlePointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open, selectedIndex]);

  useEffect(() => {
    if (!open) return;
    rootRef.current
      ?.querySelector(`[data-option-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function choose(index) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setActiveIndex(index);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function moveActive(offset) {
    const startIndex = open ? activeIndex : selectedIndex;
    setActiveIndex(
      (startIndex + offset + options.length) % options.length
    );
    setOpen(true);
  }

  function handleKeyDown(event) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
      setOpen(true);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(options.length - 1);
      setOpen(true);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (open) choose(activeIndex);
      else {
        setActiveIndex(selectedIndex);
        setOpen(true);
      }
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    } else if (
      event.key.length === 1 &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey
    ) {
      const search = event.key.toLocaleLowerCase();
      const startIndex = open ? activeIndex : selectedIndex;
      const matchingIndex = options.findIndex(
        (option, index) =>
          index !== startIndex &&
          option.label.toLocaleLowerCase().startsWith(search)
      );
      if (matchingIndex !== -1) {
        event.preventDefault();
        setActiveIndex(matchingIndex);
        setOpen(true);
      }
    }
  }

  return (
    <div
      ref={rootRef}
      className={cx("configuration-icon-select", open && "is-open")}
    >
      <button
        {...props}
        ref={triggerRef}
        type="button"
        className="configuration-icon-select__trigger"
        role="combobox"
        aria-autocomplete="none"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-activedescendant={
          open ? `${listboxId}-option-${activeIndex}` : undefined
        }
        onClick={() => {
          setActiveIndex(selectedIndex);
          setOpen((current) => !current);
        }}
        onKeyDown={handleKeyDown}
      >
        <span className="configuration-icon-select__preview" aria-hidden="true">
          <SelectedIcon size={15} />
        </span>
        <span>{selectedOption?.label}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div
          id={listboxId}
          className="configuration-icon-select__options"
          role="listbox"
        >
          {options.map((option, index) => {
            const OptionIcon = option.value
              ? iconFor(option.value, DefaultIcon)
              : DefaultIcon;
            const selected = index === selectedIndex;
            return (
              <button
                type="button"
                id={`${listboxId}-option-${index}`}
                key={option.value || "default"}
                className={cx(
                  "configuration-icon-select__option",
                  index === activeIndex && "is-active"
                )}
                role="option"
                aria-selected={selected}
                data-option-index={index}
                tabIndex="-1"
                onPointerMove={() => setActiveIndex(index)}
                onPointerDown={(event) => {
                  event.preventDefault();
                  choose(index);
                }}
              >
                <span aria-hidden="true"><OptionIcon size={15} /></span>
                <span>{option.label}</span>
                {selected && <Check size={13} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SectionHeading({ icon: Icon, title, meta, action }) {
  return (
    <div className="configuration-section-heading">
      <span aria-hidden="true"><Icon size={16} /></span>
      <div>
        <h1>{title}</h1>
        {meta && <code>{meta}</code>}
      </div>
      {action}
    </div>
  );
}

function AdvancedSection({ title, children }) {
  return (
    <details className="configuration-advanced">
      <summary>
        <span>
          <SlidersHorizontal size={14} aria-hidden="true" />
          <strong>{title}</strong>
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="configuration-advanced__body">{children}</div>
    </details>
  );
}

function ImageRenderingEditor({ value, onChange, inherited = false }) {
  const mode = value?.flatten ? "flatten" : value === undefined ? "" : "default";
  return (
    <div className="configuration-entry-card__grid">
      <FormField label={t("Image rendering")}>
        <SelectInput
          value={mode}
          onChange={(next) => onChange(next === "flatten"
            ? { flatten: { alpha: "remove", background: "ffffff" } }
            : next === "default" ? {} : undefined)}
        >
          <option value="">{inherited ? t("Use field rendering") : t("Default rendering")}</option>
          {inherited && <option value="default">{t("Default rendering")}</option>}
          <option value="flatten">{t("Flatten transparency")}</option>
        </SelectInput>
      </FormField>
      {mode === "flatten" && (
        <FormField label={t("Background color")} hint={t("Hex color, for example ffffff for white.")}>
          <TextInput
            value={value.flatten.background ?? "ffffff"}
            placeholder="ffffff"
            onChange={(background) => onChange({ flatten: { alpha: "remove", background } })}
          />
        </FormField>
      )}
    </div>
  );
}

function EntryActions({
  count,
  onDuplicate,
  onDelete,
  dragHandleProps,
  dragLabel = "item"
}) {
  return (
    <div className="configuration-entry-actions">
      {dragHandleProps ? (
        <button
          {...dragHandleProps}
          type="button"
          className="configuration-drag-handle"
          title={t("Drag to move {0}", [dragLabel])}
          aria-label={t("Drag to move {0}", [dragLabel])}
          disabled={count < 2}
        >
          <GripVertical size={14} aria-hidden="true" />
        </button>
      ) : (
        <GripVertical size={14} aria-hidden="true" />
      )}
      {onDuplicate && (
        <button
          type="button"
          title={t("Duplicate")}
          aria-label={t("Duplicate")}
          onClick={onDuplicate}
        >
          <Copy size={13} />
        </button>
      )}
      <button
        type="button"
        className="danger"
        title={t("Delete")}
        aria-label={t("Delete")}
        onClick={onDelete}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
}

function ConfigurationDropLine({
  id,
  insertionIndex,
  enabled,
  visible,
  placement = "before"
}) {
  const { isOver, setNodeRef } = useDroppable({
    id,
    data: { insertionIndex },
    disabled: !enabled
  });
  return (
    <div
      className={cx(
        "configuration-drop-anchor",
        placement === "after" && "configuration-drop-anchor--after",
        visible && "is-visible",
        enabled && isOver && "is-over"
      )}
      aria-hidden="true"
    >
      <div ref={setNodeRef} className="configuration-drop-target">
        <span />
      </div>
    </div>
  );
}

function ConfigurationDragPreview({ item }) {
  if (!item) return null;
  return (
    <div className="configuration-drag-preview">
      <GripVertical size={15} aria-hidden="true" />
      <span>
        <small>{t("Moving")}</small>
        <strong>{item.label}</strong>
      </span>
    </div>
  );
}

function ConfigurationDndItem({
  scope,
  item,
  index,
  count,
  activeIndex,
  renderItem
}) {
  const {
    attributes,
    isDragging,
    listeners,
    setActivatorNodeRef,
    setNodeRef
  } = useDraggable({
    id: `${scope}:item:${item.id}`,
    data: { index, item },
    disabled: count < 2
  });
  const beforeEnabled =
    activeIndex !== null &&
    index !== activeIndex &&
    index !== activeIndex + 1;
  const afterIndex = count;
  const afterEnabled =
    activeIndex !== null &&
    index === count - 1 &&
    afterIndex !== activeIndex &&
    afterIndex !== activeIndex + 1;
  const dragHandleProps = {
    ref: setActivatorNodeRef,
    ...attributes,
    ...listeners
  };

  return (
    <div
      ref={setNodeRef}
      role="listitem"
      className={cx(
        "configuration-dnd-item",
        isDragging && "configuration-dnd-item--dragging"
      )}
    >
      <ConfigurationDropLine
        id={`${scope}:drop:${index}`}
        insertionIndex={index}
        enabled={beforeEnabled}
        visible={beforeEnabled}
      />
      {renderItem({ dragHandleProps, isDragging })}
      {index === count - 1 && (
        <ConfigurationDropLine
          id={`${scope}:drop:${afterIndex}`}
          insertionIndex={afterIndex}
          enabled={afterEnabled}
          visible={afterEnabled}
          placement="after"
        />
      )}
    </div>
  );
}

function ConfigurationDndList({
  items,
  onReorder,
  className,
  ariaLabel,
  children
}) {
  const scope = useId();
  const [activeDrag, setActiveDrag] = useState(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor)
  );
  const activeIndex = activeDrag?.index ?? null;

  return (
    <DndContext
      sensors={sensors}
      autoScroll={TREE_AUTO_SCROLL}
      collisionDetection={pointerWithin}
      onDragStart={({ active }) => setActiveDrag(active.data.current)}
      onDragCancel={() => setActiveDrag(null)}
      onDragEnd={({ active, over }) => {
        const sourceIndex = active.data.current?.index;
        const insertionIndex = over?.data.current?.insertionIndex;
        setActiveDrag(null);
        if (
          !Number.isInteger(sourceIndex) ||
          !Number.isInteger(insertionIndex)
        ) {
          return;
        }
        const destinationIndex =
          insertionIndex > sourceIndex
            ? insertionIndex - 1
            : insertionIndex;
        if (destinationIndex !== sourceIndex) {
          onReorder(sourceIndex, destinationIndex);
        }
      }}
    >
      <div className={className} role="list" aria-label={ariaLabel}>
        {items.map((item, index) => (
          <ConfigurationDndItem
            key={item.id}
            scope={scope}
            item={item}
            index={index}
            count={items.length}
            activeIndex={activeIndex}
            renderItem={(dragState) => children(item, index, dragState)}
          />
        ))}
      </div>
      <DragOverlay
        dropAnimation={null}
        modifiers={DRAG_OVERLAY_MODIFIERS}
      >
        <ConfigurationDragPreview item={activeDrag?.item} />
      </DragOverlay>
    </DndContext>
  );
}

function MultiChoice({
  options,
  value = [],
  onChange,
  emptyLabel,
  ...props
}) {
  if (!options.length) {
    return <p className="configuration-muted">{emptyLabel || t("No options available.")}</p>;
  }
  return (
    <div
      {...props}
      className="configuration-choice-grid"
      role="group"
    >
      {options.map(([key, label]) => {
        const selected = value.includes(key);
        return (
          <button
            type="button"
            key={key}
            className={cx(selected && "is-selected")}
            aria-pressed={selected}
            onClick={() =>
              onChange(
                selected
                  ? value.filter((item) => item !== key)
                  : [...value, key]
              )
            }
          >
            <span>{selected && <Check size={11} />}</span>
            {label}
          </button>
        );
      })}
    </div>
  );
}

function useConfigurationDialogFocus(onCancel) {
  const backdropRef = useRef(null);
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(document.activeElement);

  useEffect(() => {
    const previousFocus = previousFocusRef.current;
    const restoreIsolation = isolateFocusSurface(dialogRef.current);
    return () => {
      restoreIsolation();
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event) {
      const backdrops = document.querySelectorAll(".dialog-backdrop");
      if (backdrops[backdrops.length - 1] !== backdropRef.current) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current?.contains(event.target)) {
        return;
      }
      const focusable = focusableElements(dialogRef.current);
      if (!focusable.length) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onCancel]);

  return { backdropRef, dialogRef };
}

function AddEntryDialog({
  title,
  existing,
  reserved = {},
  label = t("Name"),
  connectorOptions = [],
  contentTypeOptions = null,
  onCancel,
  onCreate
}) {
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyEdited, setKeyEdited] = useState(false);
  const [connector, setConnector] = useState("");
  const [contentType, setContentType] = useState("");
  const resolvedKey = slugifyKey(key, "");
  const compatibleTypes = (contentTypeOptions ?? []).filter(
    (option) => option.connector === (connector || "default")
  );
  const resolvedContentType = compatibleTypes.some(
    (option) => option.value === contentType
  )
    ? contentType
    : compatibleTypes[0]?.value ?? "";
  const invalid =
    !name.trim() ||
    !resolvedKey ||
    Object.hasOwn(existing, resolvedKey) ||
    Object.hasOwn(reserved, resolvedKey) ||
    (contentTypeOptions !== null && !resolvedContentType);
  const { backdropRef, dialogRef } = useConfigurationDialogFocus(onCancel);

  return (
    <div
      ref={backdropRef}
      className="dialog-backdrop configuration-dialog-backdrop"
    >
      <form
        ref={dialogRef}
        className="dialog configuration-add-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="configuration-add-dialog-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (!invalid) {
            onCreate({
              key: resolvedKey,
              label: name.trim(),
              connector: connector || "default",
              ...(contentTypeOptions !== null
                ? { nodeType: resolvedContentType }
                : {})
            });
          }
        }}
      >
        <div className="dialog__top">
          <span className="dialog__icon" aria-hidden="true"><Plus size={18} /></span>
          <div>
            <h2 id="configuration-add-dialog-title">{title}</h2>
          </div>
          <button type="button" aria-label={t("Close")} onClick={onCancel}>
            <X size={18} />
          </button>
        </div>
        <div className="dialog__body configuration-add-dialog__body">
          <FormField label={label}>
            <TextInput
              autoFocus
              value={name}
              onChange={(value) => {
                setName(value);
                if (!keyEdited) setKey(slugifyKey(value, ""));
              }}
            />
          </FormField>
          <FormField
            label={t("Key")}
          >
            <TextInput
              value={key}
              onChange={(value) => {
                setKeyEdited(true);
                setKey(value);
              }}
            />
          </FormField>
          {connectorOptions.length > 0 && (
            <FormField label={t("Connector")}>
              <SelectInput
                value={connector}
                onChange={(value) => {
                  setConnector(value);
                  setContentType("");
                }}
              >
                <option value="">{t("This project")}</option>
                {connectorOptions.map(([value, optionLabel]) => (
                  <option key={value} value={value}>{optionLabel}</option>
                ))}
              </SelectInput>
            </FormField>
          )}
          {contentTypeOptions !== null && (
            <FormField label={t("Content type")}>
              <SelectInput
                value={resolvedContentType}
                onChange={setContentType}
                disabled={!compatibleTypes.length}
              >
                {compatibleTypes.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          )}
          {contentTypeOptions !== null && !compatibleTypes.length && (
            <p className="configuration-inline-error">
              <CircleAlert size={14} />{" " + t("Add a content type on this connector first.")}
            </p>
          )}
          {resolvedKey && Object.hasOwn(existing, resolvedKey) && (
            <p className="configuration-inline-error">
              <CircleAlert size={14} /> “{resolvedKey}{t("” already exists.")}
            </p>
          )}
          {resolvedKey && Object.hasOwn(reserved, resolvedKey) && (
            <p className="configuration-inline-error">
              <CircleAlert size={14} /> “{resolvedKey}{t("” is reserved until the pending deletion is saved.")}
            </p>
          )}
        </div>
        <div className="dialog__footer">
          <button type="button" className="button button--secondary" onClick={onCancel}>
            {t("Cancel")}
          </button>
          <button type="submit" className="button button--primary" disabled={invalid}>
            <Plus size={14} />{" " + t("Add")}
          </button>
        </div>
      </form>
    </div>
  );
}

function RenameEntryDialog({
  config,
  operations,
  section,
  currentKey,
  onCancel,
  onRename
}) {
  const [key, setKey] = useState(currentKey);
  const resolvedKey = key.trim();
  const validationError = schemaRenameError(
    config,
    operations,
    section,
    currentKey,
    resolvedKey
  );
  const invalid = resolvedKey === currentKey || Boolean(validationError);
  const kind = section === "collections" ? "collection" : "content type";
  const { backdropRef, dialogRef } = useConfigurationDialogFocus(onCancel);

  return (
    <div
      ref={backdropRef}
      className="dialog-backdrop configuration-dialog-backdrop"
    >
      <form
        ref={dialogRef}
        className="dialog configuration-add-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="configuration-rename-dialog-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (!invalid) onRename(resolvedKey);
        }}
      >
        <div className="dialog__top">
          <span className="dialog__icon" aria-hidden="true">
            <Pencil size={18} />
          </span>
          <div>
            <h2 id="configuration-rename-dialog-title">
              {t("Rename") + " "}{kind}{" " + t("key")}
            </h2>
          </div>
          <button type="button" aria-label={t("Close")} onClick={onCancel}>
            <X size={18} />
          </button>
        </div>
        <div className="dialog__body configuration-add-dialog__body">
          <FormField label={t("Key")}>
            <TextInput autoFocus value={key} onChange={setKey} />
          </FormField>
          {validationError && (
            <p className="configuration-inline-error">
              <CircleAlert size={14} /> {t(validationError)}
            </p>
          )}
        </div>
        <div className="dialog__footer">
          <button
            type="button"
            className="button button--secondary"
            onClick={onCancel}
          >
            {t("Cancel")}
          </button>
          <button
            type="submit"
            className="button button--primary"
            disabled={invalid}
          >
            <Pencil size={14} />{" " + t("Rename")}
          </button>
        </div>
      </form>
    </div>
  );
}

function ConnectorEditor({ connectorKey, connector = {}, used, updateConnector, onDelete }) {
  const connectorName = connector.name || "api";
  const reserved = ["default", "development"].includes(connectorKey);
  const heading = connectorKey === "default"
    ? t("Default connector")
    : connectorKey === "development"
      ? t("Development connector")
      : labelFromKey(connectorKey);

  return (
    <section className="configuration-card configuration-card--form">
      <div className="configuration-subheading">
        <div>
          <strong>{heading}</strong>
          {!reserved && <small><code>{connectorKey}</code></small>}
        </div>
        {connectorKey !== "default" && (
          <button
            type="button"
            className="configuration-small-button danger"
            disabled={used}
            title={used ? t("This connector is used by an imported definition") : t("Delete connector")}
            onClick={onDelete}
          >
            <Trash2 size={13} />{" " + t("Delete")}
          </button>
        )}
      </div>
      <FormField label={t("Adapter")}>
        <SelectInput
          value={connectorName}
          onChange={(value) => updateConnector((next) => {
            const previous = { ...next };
            for (const key of Object.keys(next)) delete next[key];
            Object.assign(
              next,
              value === "github"
                ? {
                    name: "github",
                    repo: previous.repo || "",
                    branch: previous.branch || "main",
                    base_url: previous.base_url || previous.auth_url || ""
                  }
                : {
                    name: "api",
                    ...(previous.api_url ? { api_url: previous.api_url } : {}),
                    ...((previous.auth_url || previous.base_url)
                      ? { auth_url: previous.auth_url || previous.base_url }
                      : {})
                  }
            );
          })}
        >
          <option value="api">miniCMS API</option>
          <option value="github">{t("GitHub repository")}</option>
        </SelectInput>
      </FormField>
      {connectorName === "api" ? (
        <>
          <FormField label={t("API URL")} optional={reserved}>
            <TextInput
              value={connector.api_url}
              placeholder={
                connectorKey === "development"
                  ? t("Local API origin")
                  : connectorKey === "default"
                    ? t("Same origin")
                    : "https://content.example.com"
              }
              onChange={(value) => updateConnector((next) => {
                setOptional(next, "api_url", value);
              })}
            />
          </FormField>
          <FormField label={t("Authentication")}>
            <SelectInput
              value={connector.authentication || "github"}
              onChange={(value) => updateConnector((next) => {
                if (value === "password") {
                  next.authentication = value;
                  delete next.auth_url;
                } else {
                  delete next.authentication;
                }
              })}
            >
              <option value="github">GitHub</option>
              <option value="password">{t("Username and password")}</option>
            </SelectInput>
          </FormField>
          {connector.authentication !== "password" && <FormField
            label={t("Authentication URL")}
            optional={connectorKey === "development"}
          >
            <TextInput
              value={connector.auth_url}
              placeholder="https://auth.example.com"
              onChange={(value) => updateConnector((next) => {
                setOptional(next, "auth_url", value);
              })}
            />
          </FormField>}
        </>
      ) : (
        <>
          <div className="configuration-entry-card__grid">
            <FormField label={t("GitHub repository")}>
              <TextInput
                value={connector.repo}
                placeholder="owner/repository"
                onChange={(value) => updateConnector((next) => {
                  next.repo = value;
                })}
              />
            </FormField>
            <FormField label={t("Branch")}>
              <TextInput
                value={connector.branch}
                placeholder="main"
                onChange={(value) => updateConnector((next) => {
                  next.branch = value;
                })}
              />
            </FormField>
          </div>
          <FormField label={t("Authentication URL")}>
            <TextInput
              value={connector.base_url}
              placeholder="https://auth.example.com"
              onChange={(value) => updateConnector((next) => {
                next.base_url = value;
              })}
            />
          </FormField>
          <FormField label={t("GitHub API URL")} optional>
            <TextInput
              value={connector.api_root}
              placeholder="https://api.github.com"
              onChange={(value) => updateConnector((next) => {
                setOptional(next, "api_root", value);
              })}
            />
          </FormField>
        </>
      )}
    </section>
  );
}

function ReferenceSetEditor({
  setKey,
  referenceSet,
  collections,
  updateReferenceSet,
  updateCollections,
  onDelete
}) {
  const configured = { ...REFERENCE_SET_DEFAULTS, ...referenceSet };
  const collectionOptions = Object.entries(collections).map(
    ([key, collection]) => [key, collection.label || key]
  );

  function setDefaultAware(key, value) {
    updateReferenceSet((nextReferenceSet) => {
      if (value === REFERENCE_SET_DEFAULTS[key]) delete nextReferenceSet[key];
      else nextReferenceSet[key] = value;
    });
  }

  return (
    <section className="configuration-card configuration-card--form">
      <div className="configuration-subheading">
        <div>
          <strong>{t(referenceSet.label || labelFromKey(setKey))}</strong>
          <small><code>{setKey}</code></small>
        </div>
        <button
          type="button"
          className="configuration-small-button danger"
          onClick={onDelete}
        >
          <Trash2 size={13} />{" " + t("Delete")}
        </button>
      </div>
      <div className="configuration-entry-card__grid">
        <FormField label={t("Label")} optional>
          <TextInput
            value={referenceSet.label}
            onChange={(value) => updateReferenceSet((nextReferenceSet) => {
              setOptional(nextReferenceSet, "label", value);
            })}
          />
        </FormField>
        <FormField label={t("Key")}>
          <code>{setKey}</code>
        </FormField>
      </div>
      <FormField label={t("Included collections")}>
        <MultiChoice
          options={collectionOptions}
          value={referenceSet.collections ?? []}
          emptyLabel={t("Add a collection before configuring a reference set.")}
          onChange={(value) => {
            if (value.length) updateCollections(value);
          }}
        />
      </FormField>
      <FormField
        label={t("Item template")}
        hint={t("Use text and safe values such as {{number}}, {{ref}}, or {{record.properties.title}}.")}
      >
        <TextInput
          value={referenceSet.item_template}
          placeholder="{{record.properties.title}}"
          onChange={(value) => updateReferenceSet((nextReferenceSet) => {
            nextReferenceSet.item_template = value;
          })}
        />
      </FormField>
      <div className="configuration-entry-card__grid">
        <FormField label={t("Number style")}>
          <SelectInput
            value={configured.number_style}
            onChange={(value) => setDefaultAware("number_style", value)}
          >
            {REFERENCE_SET_NUMBER_STYLE_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{t(label)}</option>
            ))}
          </SelectInput>
        </FormField>
        <FormField
          label={t("Link field")}
          optional
          hint={t("A safe path such as record.properties.archive.")}
        >
          <TextInput
            value={referenceSet.link_field}
            placeholder="record.properties.archive"
            onChange={(value) => updateReferenceSet((nextReferenceSet) => {
              setOptional(nextReferenceSet, "link_field", value);
            })}
          />
        </FormField>
        <FormField label={t("Backlinks")}>
          <SelectInput
            value={configured.backlinks}
            onChange={(value) => setDefaultAware("backlinks", value)}
          >
            {REFERENCE_SET_BACKLINK_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{t(label)}</option>
            ))}
          </SelectInput>
        </FormField>
      </div>
      <div className="configuration-inline-setting">
        <span><strong>{t("Reuse one number per item")}</strong></span>
        <Switch
          checked={configured.deduplicate}
          label={t("{0} deduplicate references", [referenceSet.label || setKey])}
          onChange={(value) => setDefaultAware("deduplicate", value)}
        />
      </div>
      <div className="configuration-inline-setting">
        <span>
          <strong>{t("Scope and order")}</strong>
          <small>{t("Whole document, by first occurrence")}</small>
        </span>
        <code>{t("document")}</code>
      </div>
    </section>
  );
}

function ReferenceSetsEditor({ site, collections, update, onDelete }) {
  const [newName, setNewName] = useState("");
  const [newKey, setNewKey] = useState("");
  const [keyEdited, setKeyEdited] = useState(false);
  const referenceSets = site.reference_sets ?? {};
  const normalizedKey = slugifyKey(newKey, "");
  const keyTaken = Boolean(
    normalizedKey && Object.hasOwn(referenceSets, normalizedKey)
  );
  const firstCollection = Object.keys(collections)[0] ?? "";

  return (
    <>
      <div className="configuration-subheading configuration-subheading--major">
        <div>
          <strong>{t("Reference sets")}</strong>
          <small>{t("Collect inline references for document-level lists.")}</small>
        </div>
      </div>
      {Object.entries(referenceSets).map(([setKey, referenceSet]) => (
        <ReferenceSetEditor
          key={setKey}
          setKey={setKey}
          referenceSet={referenceSet}
          collections={collections}
          updateReferenceSet={(change) => update((next) => {
            change(next.site.reference_sets[setKey]);
          })}
          updateCollections={(value) => update((next) => {
            setReferenceSetCollections(next, setKey, value);
          })}
          onDelete={() => onDelete(setKey, referenceSet)}
        />
      ))}
      <section className="configuration-card configuration-card--form">
        <div className="configuration-subheading">
          <div><strong>{t("Add reference set")}</strong></div>
        </div>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Name")}>
            <TextInput
              value={newName}
              placeholder={t("Footnotes")}
              onChange={(value) => {
                setNewName(value);
                if (!keyEdited) setNewKey(slugifyKey(value, ""));
              }}
            />
          </FormField>
          <FormField label={t("Key")}>
            <TextInput
              value={newKey}
              placeholder="footnotes"
              onChange={(value) => {
                setKeyEdited(true);
                setNewKey(value);
              }}
            />
          </FormField>
          <button
            type="button"
            className="button button--secondary"
            disabled={
              !newName.trim() || !normalizedKey || keyTaken || !firstCollection
            }
            onClick={() => {
              update((next) => {
                next.site.reference_sets ??= {};
                next.site.reference_sets[normalizedKey] = {
                  label: newName.trim(),
                  collections: [firstCollection],
                  item_template: "{{record.properties.title}}"
                };
              });
              setNewName("");
              setNewKey("");
              setKeyEdited(false);
            }}
          >
            <Plus size={14} />{" " + t("Add reference set")}
          </button>
        </div>
        {keyTaken && (
          <p className="configuration-inline-error">
            <CircleAlert size={14} /> “{normalizedKey}{t("” already exists.")}
          </p>
        )}
      </section>
    </>
  );
}

function EditorLabelTranslations({ labels, update }) {
  const [language, setLanguage] = useState("de");
  const [source, setSource] = useState("");
  const [translation, setTranslation] = useState("");
  const translations = labels?.[language] ?? {};
  const canAdd = source.trim() && translation.trim() && !Object.hasOwn(translations, source);

  function changeTranslation(message, value) {
    update((next) => {
      const nextLabels = { ...next.site.admin_labels };
      const nextTranslations = { ...nextLabels[language], [message]: value };
      if (value === undefined) delete nextTranslations[message];
      if (Object.keys(nextTranslations).length) nextLabels[language] = nextTranslations;
      else delete nextLabels[language];
      setOptional(next.site, "admin_labels", Object.keys(nextLabels).length ? nextLabels : undefined);
    });
  }

  return (
    <AdvancedSection title={t("Editor label translations")}>
      <FormField label={t("Language")}>
        <SelectInput value={language} onChange={setLanguage}>
          <LanguageOptions />
        </SelectInput>
      </FormField>
      {Object.entries(translations).map(([message, value]) => (
        <div className="configuration-entry-card__grid" key={message}>
          <FormField label={message}>
            <TextInput value={value} onChange={(next) => changeTranslation(message, next)} />
          </FormField>
          <button
            type="button"
            className="configuration-small-button"
            aria-label={t("Delete translation for {0}", [message])}
            onClick={() => changeTranslation(message)}
          >
            <Trash2 size={14} />
          </button>
        </div>
      ))}
      <FormField label={t("Source text")} hint={t("Translate a label or help text by entering its exact wording.")}>
        <TextInput value={source} onChange={setSource} />
      </FormField>
      <FormField label={t("Translation")}>
        <TextInput value={translation} onChange={setTranslation} />
      </FormField>
      <button
        type="button"
        className="configuration-small-button"
        disabled={!canAdd}
        onClick={() => {
          changeTranslation(source, translation);
          setSource("");
          setTranslation("");
        }}
      >
        <Plus size={14} />{" " + t("Add translation")}
      </button>
    </AdvancedSection>
  );
}

function SiteEditor({
  site,
  connectors = {},
  connectorUse = [],
  collections = {},
  onDeleteReferenceSet,
  update
}) {
  const [newConnectorKey, setNewConnectorKey] = useState("");
  const normalizedConnectorKey = slugifyKey(newConnectorKey, "");
  const connectorKeyTaken = Boolean(
    normalizedConnectorKey && Object.hasOwn(connectors, normalizedConnectorKey)
  );
  const configuredImageProcessing = site.image_processing ?? {};
  const configuredImageCache = configuredImageProcessing.cache ?? {};
  const imageProcessing = {
    ...DEFAULT_IMAGE_PROCESSING,
    ...configuredImageProcessing,
    format:
      configuredImageProcessing.format ?? DEFAULT_IMAGE_PROCESSING.format,
    cache: {
      schema:
        configuredImageCache.schema ?? DEFAULT_IMAGE_PROCESSING.cache.schema
    }
  };
  function updateImageProcessing(change) {
    update((next) => {
      next.site.image_processing ??= {};
      change(next.site.image_processing);
    });
  }
  return (
    <div className="configuration-editor-pane">
      <SectionHeading
        icon={Settings2}
        title={t("Project settings")}
      />
      <section className="configuration-card configuration-card--form">
        <FormField label={t("Project name")}>
          <TextInput
            value={site.name}
            onChange={(value) => update((next) => {
              next.site.name = value;
            })}
          />
        </FormField>
        <FormField label={t("Content language")}>
          <TextInput
            value={site.locale}
            onChange={(value) => update((next) => {
              next.site.locale = value;
            })}
            placeholder="en"
          />
        </FormField>
        <FormField label={t("Default interface language")}>
          <SelectInput
            value={site.admin_locale || "en"}
            onChange={(value) => update((next) => {
              next.site.admin_locale = value;
            })}
          >
            <LanguageOptions />
          </SelectInput>
        </FormField>
        {connectors.default?.name === "api" && <div className="configuration-inline-setting">
          <span><strong>{t("Site publishing")}</strong></span>
          <Switch
            checked={site.publish === true}
            label={t("Site publishing")}
            onChange={(value) => update((next) => {
              setOptional(next.site, "publish", value ? true : undefined);
            })}
          />
        </div>}
      </section>
      <EditorLabelTranslations labels={site.admin_labels} update={update} />
      <div className="configuration-subheading configuration-subheading--major">
        <div><strong>{t("Connectors")}</strong></div>
      </div>
      {Object.entries(connectors).map(([key, connector]) => (
        <ConnectorEditor
          key={key}
          connectorKey={key}
          connector={connector}
          used={connectorUse.includes(key)}
          updateConnector={(change) => update((next) => {
            next.connectors ??= {};
            next.connectors[key] ??= { name: "api" };
            change(next.connectors[key]);
          })}
          onDelete={() => update((next) => {
            delete next.connectors[key];
          })}
        />
      ))}
      {!connectors.development && (
        <section className="configuration-card configuration-card--form">
          <div className="configuration-subheading">
            <div>
              <strong>{t("Development connector")}</strong>
              <small>{t("Optional storage used only by an explicitly development-mode host.")}</small>
            </div>
            <button
              type="button"
              className="configuration-small-button"
              onClick={() => update((next) => {
                next.connectors ??= {};
                next.connectors.development = { name: "api" };
              })}
            >
              <Plus size={13} />{" " + t("Add")}
            </button>
          </div>
        </section>
      )}
      <section className="configuration-card configuration-card--form">
        <div className="configuration-subheading">
          <div><strong>{t("Add named connector")}</strong></div>
        </div>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Connector key")}>
            <TextInput
              value={newConnectorKey}
              placeholder="central_media"
              onChange={setNewConnectorKey}
            />
          </FormField>
          <button
            type="button"
            className="button button--secondary"
            disabled={
              !normalizedConnectorKey ||
              connectorKeyTaken ||
              ["default", "development"].includes(normalizedConnectorKey)
            }
            onClick={() => {
              update((next) => {
                next.connectors ??= {};
                next.connectors[normalizedConnectorKey] = {
                  name: "api",
                  api_url: "",
                  auth_url: ""
                };
              });
              setNewConnectorKey("");
            }}
          >
            <Plus size={14} />{" " + t("Add connector")}
          </button>
        </div>
        {connectorKeyTaken && (
          <p className="configuration-inline-error">
            <CircleAlert size={14} /> “{normalizedConnectorKey}{t("” already exists.")}
          </p>
        )}
      </section>
      <ReferenceSetsEditor
        site={site}
        collections={collections}
        update={update}
        onDelete={onDeleteReferenceSet}
      />
      <AdvancedSection title={t("Image processing")}>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Maximum width")}>
            <TextInput
              type="number"
              min="1"
              max="8192"
              value={imageProcessing.width}
              onChange={(value) => updateImageProcessing((next) => {
                next.width = Number(value);
              })}
            />
          </FormField>
          <FormField label={t("Maximum height")}>
            <TextInput
              type="number"
              min="1"
              max="8192"
              value={imageProcessing.height}
              onChange={(value) => updateImageProcessing((next) => {
                next.height = Number(value);
              })}
            />
          </FormField>
        </div>
        <FormField label={t("Resize fit")}>
          <SelectInput
            value={imageProcessing.fit}
            onChange={(value) => updateImageProcessing((next) => {
              next.fit = value;
            })}
          >
            {IMAGE_FITS.map((fit) => (
              <option key={fit} value={fit}>{labelFromKey(fit)}</option>
            ))}
          </SelectInput>
        </FormField>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Output format")}>
            <SelectInput
              value={imageProcessing.format}
              onChange={(value) => updateImageProcessing((next) => {
                next.format = value;
              })}
            >
              {IMAGE_FORMATS.map((format) => (
                <option key={format} value={format}>{format.toUpperCase()}</option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label={t("Output quality")}>
            <TextInput
              type="number"
              min="1"
              max="100"
              value={imageProcessing.quality}
              onChange={(value) => updateImageProcessing((next) => {
                next.quality = Number(value);
              })}
            />
          </FormField>
        </div>
        <FormField label={t("Cache schema")}>
          <TextInput
            value={imageProcessing.cache.schema}
            onChange={(value) => updateImageProcessing((next) => {
              next.cache ??= {};
              next.cache.schema = value;
            })}
          />
        </FormField>
      </AdvancedSection>
    </div>
  );
}

function SelectOptionsEditor({ options = [], onChange }) {
  const normalized = options.map((option) =>
    typeof option === "object"
      ? { label: option.label ?? option.value, value: option.value ?? "" }
      : { label: String(option), value: option }
  );
  return (
    <div className="configuration-options">
      <div className="configuration-subheading">
        <div>
          <strong>{t("Dropdown options")}</strong>
        </div>
        <button
          type="button"
          className="configuration-small-button"
          onClick={() =>
            onChange([...normalized, { label: "New option", value: "new_option" }])
          }
        >
          <Plus size={13} />{" " + t("Add option")}
        </button>
      </div>
      <ConfigurationDndList
        className="configuration-option-list"
        ariaLabel={t("Dropdown options")}
        items={normalized.map((option, index) => ({
          id: `option-${index}`,
          label: option.label || option.value || `Option ${index + 1}`
        }))}
        onReorder={(sourceIndex, destinationIndex) =>
          onChange(moveArrayEntry(normalized, sourceIndex, destinationIndex))
        }
      >
        {(_, index, { dragHandleProps }) => {
          const option = normalized[index];
          return (
            <div className="configuration-option-row">
              <TextInput
                value={option.label}
                aria-label={t("Option {0} label", [index + 1])}
                placeholder={t("Editor label")}
                onChange={(value) =>
                  onChange(normalized.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, label: value } : item
                  ))
                }
              />
              <TextInput
                value={option.value}
                aria-label={t("Option {0} value", [index + 1])}
                placeholder="stored_value"
                onChange={(value) =>
                  onChange(normalized.map((item, itemIndex) =>
                    itemIndex === index ? { ...item, value } : item
                  ))
                }
              />
              <EntryActions
                count={normalized.length}
                dragHandleProps={dragHandleProps}
                dragLabel={t(option.label) || t("Option {0}", [index + 1])}
                onDuplicate={() => {
                  const nextOptions = [...normalized];
                  nextOptions.splice(index + 1, 0, {
                    label: `${option.label} copy`,
                    value: uniqueKey(
                      Object.fromEntries(normalized.map((item) => [item.value, true])),
                      `${option.value}_copy`
                    )
                  });
                  onChange(nextOptions);
                }}
                onDelete={() =>
                  onChange(normalized.filter((_, itemIndex) => itemIndex !== index))
                }
              />
            </div>
          );
        }}
      </ConfigurationDndList>
      {!normalized.length && (
        <p className="configuration-muted">{t("No options yet.")}</p>
      )}
    </div>
  );
}

function AcceptedFileTypesEditor({ value, onChange }) {
  const [newType, setNewType] = useState("");
  const accepted = Array.isArray(value)
    ? value.map((token) => String(token))
    : acceptTokens(value);
  const normalizedNewType = acceptTokens([newType])[0] || "";
  const canAdd =
    validateMediaAccept([newType]) &&
    !accepted.some(
      (token) => token.trim().toLowerCase() === normalizedNewType
    );

  return (
    <div className="configuration-options configuration-accept-types">
      <div className="configuration-subheading">
        <div>
          <strong>{t("Accepted file types")}</strong>
        </div>
        <span className="configuration-add-field configuration-accept-types__add">
          <TextInput
            value={newType}
            aria-label={t("File type to add")}
            placeholder={t("image/svg+xml or .svg")}
            onChange={setNewType}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || !canAdd) return;
              event.preventDefault();
              onChange([...accepted, normalizedNewType]);
              setNewType("");
            }}
          />
          <button
            type="button"
            className="configuration-small-button"
            disabled={!canAdd}
            onClick={() => {
              onChange([...accepted, normalizedNewType]);
              setNewType("");
            }}
          >
            <Plus size={13} />{" " + t("Add type")}
          </button>
        </span>
      </div>
      <ConfigurationDndList
        className="configuration-accept-list"
        ariaLabel={t("Accepted file types")}
        items={accepted.map((token, index) => ({
          id: `accepted-type-${index}`,
          label: token || `File type ${index + 1}`
        }))}
        onReorder={(sourceIndex, destinationIndex) =>
          onChange(moveArrayEntry(accepted, sourceIndex, destinationIndex))
        }
      >
        {(_, index, { dragHandleProps }) => (
          <div className="configuration-accept-row">
            <TextInput
              value={accepted[index]}
              aria-label={t("Accepted file type {0}", [index + 1])}
              placeholder={t("image/png or .png")}
              onChange={(token) =>
                onChange(accepted.map((current, itemIndex) =>
                  itemIndex === index ? token : current
                ))
              }
            />
            <EntryActions
              count={accepted.length}
              dragHandleProps={dragHandleProps}
              dragLabel={accepted[index] || t("File type {0}", [index + 1])}
              onDelete={() =>
                onChange(accepted.filter((_, itemIndex) => itemIndex !== index))
              }
            />
          </div>
        )}
      </ConfigurationDndList>
      {!accepted.length && (
        <p className="configuration-muted">{t("No file types yet.")}</p>
      )}
    </div>
  );
}

function FieldEditor({
  fieldKey,
  field,
  fields,
  count,
  collections,
  nodeTypes,
  referenceSets = {},
  onChange,
  onDuplicate,
  onDelete,
  dragHandleProps
}) {
  const widget = field.widget || "string";
  const widgetLabel =
    t(WIDGET_OPTIONS.find(([value]) => value === widget)?.[1]) || widget;
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const targetCollection = collections[field.collection];
  const targetTypeKeys = targetCollection
    ? targetCollection.allowed_types ?? [targetCollection.node_type]
    : [];
  const targetTypeOptions = targetTypeKeys.map((key) => [
    key,
    nodeTypes[key]?.label || key
  ]);
  const targetFieldMap = new Map();
  for (const typeKey of targetTypeKeys) {
    for (const [key, targetField] of Object.entries(
      nodeTypes[typeKey]?.fields ?? {}
    )) {
      if (!targetFieldMap.has(key)) {
        targetFieldMap.set(key, targetField.label || key);
      }
    }
  }
  const targetFields = [...targetFieldMap];
  const targetReferenceSelectionMap =
    targetCollection?.views?.reference?.selections ?? {};
  const targetReferenceSelections = Object.entries(
    targetReferenceSelectionMap
  ).map(([key, selection]) => [
    key,
    selection.label || labelFromKey(key)
  ]);
  const conditionFields = Object.entries(fields).filter(
    ([key]) => key !== fieldKey
  );
  const slugTemplateFields = Object.entries(fields)
    .filter(([key, candidate]) =>
      key !== fieldKey && SLUG_TEMPLATE_WIDGETS.has(candidate.widget)
    );
  const conditionField = fields[field.visible_when?.field];
  const inlineReference = field.blocknote?.inline_reference;
  const internalLinks = field.blocknote?.internal_links;
  const urlInternalLinks = field.internal_links;
  const internalLinkCollectionOptions = internalLinkCollectionEntries({
    collections,
    node_types: nodeTypes
  }).map(
    ([key, collection]) => [key, collection.label || key]
  );
  const inlineReferenceCollection = collections[inlineReference?.collection];
  const inlineReferenceFields = Object.entries(
    nodeTypes[inlineReferenceCollection?.node_type]?.fields ?? {}
  )
    .filter(([, targetField]) =>
      INLINE_REFERENCE_PREVIEW_WIDGETS.has(targetField.widget)
    )
    .map(([key, targetField]) => [key, targetField.label || key]);
  const compatibleReferenceSets = compatibleReferenceSetEntries(
    referenceSets,
    inlineReference?.collection
  );
  const supportsDefault =
    widget !== "tags" &&
    !(["reference", "image"].includes(widget) && field.multiple === true) &&
    widget !== "slug" &&
    !isGeneratedIdWidget(widget);
  const internalUrlDefault = widget === "url"
    ? parsedContentUrl(field.default)
    : null;

  function defaultConditionValue(sourceField) {
    if (sourceField?.default !== undefined) return sourceField.default;
    if (sourceField?.widget === "boolean") return false;
    if (sourceField?.widget === "select") {
      const option = sourceField.options?.[0];
      return typeof option === "object" ? option.value : option ?? "";
    }
    return "";
  }
  return (
    <article
      className={cx(
        "configuration-entry-card",
        "configuration-entry-card--field",
        open && "is-open"
      )}
    >
      <div className="configuration-entry-card__top">
        <button
          type="button"
          className="configuration-entry-card__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={[
            t(field.label || labelFromKey(fieldKey)),
            widgetLabel,
            field.required !== true && t("Optional")
          ].filter(Boolean).join(", ")}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="configuration-entry-card__identity">
            <FileCog size={15} aria-hidden="true" />
            <span>
              <strong>{t(field.label || labelFromKey(fieldKey))}</strong>
              <code>{fieldKey}</code>
            </span>
          </span>
          <span className="configuration-entry-card__badges" aria-hidden="true">
            <i>{widgetLabel}</i>
            {field.required !== true && <i>{t("Optional")}</i>}
          </span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        <EntryActions
          count={count}
          dragHandleProps={dragHandleProps}
          dragLabel={t(field.label || labelFromKey(fieldKey))}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
        />
      </div>
      {open && (
        <div id={bodyId} className="configuration-entry-card__body">
      <div className="configuration-entry-card__grid">
        <FormField label={t("Label")}>
          <TextInput
            value={field.label}
            onChange={(value) => onChange((nextField) => {
              nextField.label = value;
            })}
          />
        </FormField>
        <FormField label={t("Input type")}>
          <SelectInput
            value={widget}
            onChange={(value) => onChange((nextField) => {
              nextField.widget = value;
              if (value === "select" && !Array.isArray(nextField.options)) {
                nextField.options = [];
              } else if (value !== "select") {
                delete nextField.options;
              }
              if (!["reference", "tags"].includes(value)) {
                delete nextField.collection;
              }
              if (value !== "reference") {
                delete nextField.value_field;
                delete nextField.allowed_types;
                delete nextField.selections;
                delete nextField.multiple;
              }
              if (
                value === "tags" ||
                nextField.multiple === true ||
                Array.isArray(nextField.default)
              ) {
                delete nextField.default;
              }
              if (!["image", "file"].includes(value)) {
                delete nextField.accept;
                delete nextField.media_folder;
              } else if (!nextField.media_folder) {
                nextField.media_folder = "content/media";
              }
              if (value !== "image") delete nextField.image_rendering;
              if (value !== "markdown") {
                delete nextField.blocknote;
              }
              if (value !== "url") {
                delete nextField.internal_links;
              }
              if (value === "slug") {
                delete nextField.default;
                const firstSource =
                  slugTemplateFields.find(([name]) => name === "title")?.[0] ??
                  slugTemplateFields[0]?.[0];
                nextField.template = firstSource ? `{{${firstSource}}}` : "";
              } else {
                delete nextField.template;
              }
              if (nextField.sources !== undefined) {
                delete nextField.sources;
              }
            })}
          >
            {WIDGET_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>{t(label)}</option>
            ))}
          </SelectInput>
        </FormField>
      </div>
      <div className="configuration-inline-setting">
        <span>
          <strong>{t("Required")}</strong>
        </span>
        <Switch
          checked={field.required === true}
          label={t("{0} required", [field.label || fieldKey])}
          onChange={(checked) => onChange((nextField) => {
            if (checked) nextField.required = true;
            else delete nextField.required;
          })}
        />
      </div>
      {widget === "select" && (
        <SelectOptionsEditor
          options={field.options}
          onChange={(options) => onChange((nextField) => {
            nextField.options = options;
            if (
              nextField.default !== undefined &&
              !options.some((option) => option.value === nextField.default)
            ) {
              delete nextField.default;
            }
          })}
        />
      )}
      {widget === "slug" && (
        <FormField label={t("Slug pattern")}>
          <TextInput
            value={field.template}
            placeholder="{{title}}-{{field2}}"
            onChange={(value) => onChange((nextField) => {
              nextField.template = value;
            })}
          />
        </FormField>
      )}
      {["image", "file"].includes(widget) && (
        <FormField label={t("Media storage folder")}>
          <TextInput
            value={field.media_folder}
            placeholder="content/media"
            onChange={(value) => onChange((nextField) => {
              nextField.media_folder = value;
            })}
          />
        </FormField>
      )}
      {widget === "url" && (
        <div className="configuration-options">
          <div className="configuration-inline-setting">
            <span>
              <strong>{t("Internal content links")}</strong>
            </span>
            <Switch
              checked={Boolean(urlInternalLinks)}
              disabled={!internalLinkCollectionOptions.length}
              label={t("{0} internal content links", [field.label || fieldKey])}
              onChange={(checked) => onChange((nextField) => {
                if (!checked) {
                  delete nextField.internal_links;
                  return;
                }
                const firstCollection = internalLinkCollectionOptions[0]?.[0];
                if (!firstCollection) return;
                nextField.internal_links = {
                  collections: [firstCollection]
                };
              })}
            />
          </div>
          {urlInternalLinks && (
            <FormField label={t("Linkable collections")}>
              <MultiChoice
                options={internalLinkCollectionOptions}
                value={urlInternalLinks.collections ?? []}
                onChange={(value) => onChange((nextField) => {
                  if (value.length) {
                    nextField.internal_links.collections = [...new Set(value)];
                  } else {
                    delete nextField.internal_links;
                  }
                })}
              />
            </FormField>
          )}
        </div>
      )}
      {widget === "markdown" && (
        <div className="configuration-options">
          <div className="configuration-inline-setting">
            <span>
              <strong>{t("Internal content links")}</strong>
            </span>
            <Switch
              checked={Boolean(internalLinks)}
              disabled={!internalLinkCollectionOptions.length}
              label={t("{0} internal content links", [field.label || fieldKey])}
              onChange={(checked) => onChange((nextField) => {
                if (!checked) {
                  delete nextField.blocknote?.internal_links;
                  if (!Object.keys(nextField.blocknote ?? {}).length) {
                    delete nextField.blocknote;
                  }
                  return;
                }
                const firstCollection = internalLinkCollectionOptions[0]?.[0];
                if (!firstCollection) return;
                nextField.blocknote ??= {};
                nextField.blocknote.internal_links = {
                  collections: [firstCollection]
                };
              })}
            />
          </div>
          {internalLinks && (
            <FormField label={t("Linkable collections")}>
              <MultiChoice
                options={internalLinkCollectionOptions}
                value={internalLinks.collections ?? []}
                onChange={(value) => onChange((nextField) => {
                  if (value.length) {
                    nextField.blocknote.internal_links.collections = [
                      ...new Set(value)
                    ];
                    return;
                  }
                  delete nextField.blocknote.internal_links;
                  if (!Object.keys(nextField.blocknote).length) {
                    delete nextField.blocknote;
                  }
                })}
              />
            </FormField>
          )}
          <div className="configuration-inline-setting">
            <span>
              <strong>{t("Inline collection references")}</strong>
            </span>
            <Switch
              checked={Boolean(inlineReference)}
              label={t("{0} inline collection references", [field.label || fieldKey])}
              onChange={(checked) => onChange((nextField) => {
                if (!checked) {
                  delete nextField.blocknote?.inline_reference;
                  if (!Object.keys(nextField.blocknote ?? {}).length) {
                    delete nextField.blocknote;
                  }
                  return;
                }
                nextField.blocknote ??= {};
                nextField.blocknote.inline_reference = {
                  collection: Object.keys(collections)[0] || ""
                };
              })}
            />
          </div>
          {inlineReference && (
            <div className="configuration-entry-card__grid">
              <FormField label={t("Referenced collection")}>
                <SelectInput
                  value={inlineReference.collection}
                  onChange={(value) => onChange((nextField) => {
                    const referenceSet =
                      nextField.blocknote.inline_reference.reference_set;
                    nextField.blocknote.inline_reference = {
                      collection: value,
                      ...(referenceSet ? { reference_set: referenceSet } : {})
                    };
                    reconcileInlineReferenceSet(
                      nextField.blocknote.inline_reference,
                      referenceSets
                    );
                  })}
                >
                  {Object.entries(collections).map(([key, collection]) => (
                    <option key={key} value={key}>
                      {t(collection.label || key)}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
              {inlineReferenceCollection && (
                <FormField label={t("Displayed text field")} optional>
                  <SelectInput
                    value={inlineReference.preview_field ?? ""}
                    onChange={(value) => onChange((nextField) => {
                      setOptional(
                        nextField.blocknote.inline_reference,
                        "preview_field",
                        value
                      );
                    })}
                  >
                    <option value="">{t("Use the collection title")}</option>
                    {inlineReferenceFields.map(([key, label]) => (
                      <option key={key} value={key}>{t(label)}</option>
                    ))}
                    {SYSTEM_FIELD_OPTIONS.map(([key, label]) => (
                      <option key={key} value={key}>{t(label)}</option>
                    ))}
                  </SelectInput>
                </FormField>
              )}
              <FormField label={t("Reference set")} optional>
                <SelectInput
                  value={inlineReference.reference_set ?? ""}
                  onChange={(value) => onChange((nextField) => {
                    setOptional(
                      nextField.blocknote.inline_reference,
                      "reference_set",
                      value
                    );
                  })}
                >
                  <option value="">{t("No collected list")}</option>
                  {compatibleReferenceSets.map(([key, referenceSet]) => (
                    <option key={key} value={key}>
                      {t(referenceSet.label || labelFromKey(key))}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
            </div>
          )}
        </div>
      )}
      {["reference", "tags"].includes(widget) && (
        <div className="configuration-entry-card__grid">
          <FormField
            label={widget === "tags" ? t("Tag collection") : t("Referenced collection")}
          >
            <SelectInput
              value={field.collection}
              onChange={(value) => onChange((nextField) => {
                nextField.collection = value;
                delete nextField.value_field;
                delete nextField.allowed_types;
                delete nextField.selections;
              })}
            >
              <option value="">{t("Choose a collection…")}</option>
              {Object.entries(collections).map(([key, collection]) => (
                <option key={key} value={key}>{t(collection.label || key)}</option>
              ))}
            </SelectInput>
          </FormField>
          {widget === "reference" && targetCollection && (
            <FormField label={t("Allowed record types")} optional>
              <MultiChoice
                options={targetTypeOptions}
                value={field.allowed_types ?? []}
                onChange={(value) => onChange((nextField) => {
                  if (value.length) nextField.allowed_types = value;
                  else delete nextField.allowed_types;
                })}
              />
            </FormField>
          )}
          {widget === "reference" &&
            field.multiple !== true &&
            targetReferenceSelections.length > 0 && (
              <FormField label={t("Reference selections")} optional>
                <MultiChoice
                  options={targetReferenceSelections}
                  value={field.selections ?? []}
                  onChange={(value) => onChange((nextField) => {
                    const current = field.selections ?? [];
                    const added = value.find((name) => !current.includes(name));
                    const sourceField = targetReferenceSelectionMap[
                      added || value[0]
                    ]?.options?.field;
                    const compatible = sourceField
                      ? value.filter(
                          (name) =>
                            targetReferenceSelectionMap[name]?.options?.field ===
                            sourceField
                        )
                      : value;
                    if (compatible.length) nextField.selections = compatible;
                    else delete nextField.selections;
                  })}
                />
              </FormField>
          )}
        </div>
      )}
      {["reference", "image"].includes(widget) && (
        <div className="configuration-inline-setting">
          <span><strong>{widget === "image" ? t("Allow multiple images") : t("Allow multiple selections")}</strong></span>
          <Switch
            checked={field.multiple === true}
            label={t("{0} allow multiple selections", [field.label || fieldKey])}
            onChange={(checked) => onChange((nextField) => {
              if (checked) {
                nextField.multiple = true;
                delete nextField.default;
                delete nextField.selections;
              } else {
                delete nextField.multiple;
              }
            })}
          />
        </div>
      )}
      <AdvancedSection
        title={t("Advanced field settings")}
      >
        {field.widget === "image" && (
          <ImageRenderingEditor
            value={field.image_rendering}
            onChange={(value) => onChange((nextField) => {
              if (value === undefined) delete nextField.image_rendering;
              else nextField.image_rendering = value;
            })}
          />
        )}
        <FormField label={t("Help text")} optional>
          <TextInput
            value={field.hint}
            onChange={(value) => onChange((nextField) => {
              setOptional(nextField, "hint", value);
            })}
          />
        </FormField>
        {conditionFields.length > 0 && (
          <>
            <div className="configuration-inline-setting">
              <span><strong>{t("Conditional visibility")}</strong></span>
              <Switch
                checked={Boolean(field.visible_when)}
                label={t("{0} conditional visibility", [field.label || fieldKey])}
                onChange={(checked) => onChange((nextField) => {
                  if (!checked) {
                    delete nextField.visible_when;
                    return;
                  }
                  const [sourceKey, sourceField] = conditionFields[0];
                  nextField.visible_when = {
                    field: sourceKey,
                    equals: defaultConditionValue(sourceField)
                  };
                })}
              />
            </div>
            {field.visible_when && (
              <div className="configuration-entry-card__grid">
                <FormField label={t("Show when field")}>
                  <SelectInput
                    value={field.visible_when.field}
                    onChange={(value) => onChange((nextField) => {
                      nextField.visible_when = {
                        field: value,
                        equals: defaultConditionValue(fields[value])
                      };
                    })}
                  >
                    {conditionFields.map(([key, candidate]) => (
                      <option key={key} value={key}>
                        {t(candidate.label || labelFromKey(key))}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>
                <FormField label={t("Required value")}>
                  {conditionField?.widget === "boolean" ? (
                    <SelectInput
                      value={String(field.visible_when.equals)}
                      onChange={(value) => onChange((nextField) => {
                        nextField.visible_when.equals = value === "true";
                      })}
                    >
                      <option value="true">{t("On")}</option>
                      <option value="false">{t("Off")}</option>
                    </SelectInput>
                  ) : conditionField?.widget === "select" ? (
                    <SelectInput
                      value={field.visible_when.equals}
                      onChange={(value) => onChange((nextField) => {
                        nextField.visible_when.equals = value;
                      })}
                    >
                      {(conditionField.options ?? []).map((option) => {
                        const item = typeof option === "object"
                          ? option
                          : { label: option, value: option };
                        return (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        );
                      })}
                    </SelectInput>
                  ) : (
                    <TextInput
                      value={field.visible_when.equals}
                      onChange={(value) => onChange((nextField) => {
                        nextField.visible_when.equals = value;
                      })}
                    />
                  )}
                </FormField>
              </div>
            )}
          </>
        )}
        {widget === "boolean" ? (
          <div className="configuration-inline-setting">
            <span><strong>{t("Default value")}</strong></span>
            <Switch
              checked={Boolean(field.default)}
              label={t("{0} default", [field.label || fieldKey])}
              onChange={(checked) => onChange((nextField) => {
                nextField.default = checked;
              })}
            />
          </div>
        ) : widget === "select" ? (
          <FormField label={t("Default option")} optional>
            <SelectInput
              value={field.default}
              onChange={(value) => onChange((nextField) => {
                setOptional(nextField, "default", value);
              })}
            >
              <option value="">{t("No default")}</option>
              {(field.options ?? []).map((option) => {
                const item = typeof option === "object"
                  ? option
                  : { label: option, value: option };
                return <option key={item.value} value={item.value}>{item.label}</option>;
              })}
            </SelectInput>
          </FormField>
        ) : widget === "url" && internalUrlDefault ? (
          <FormField label={t("Default value")} optional>
            <div className="configuration-inline-setting">
              <span>
                <strong>{resolvedUrlLabel(field.default)}</strong>
                <small>{t("Stable content link")}</small>
              </span>
              <button
                type="button"
                onClick={() => onChange((nextField) => {
                  delete nextField.default;
                })}
              >
                {t("Clear")}
              </button>
            </div>
          </FormField>
        ) : !supportsDefault ? null : (
          <FormField
            label={
              ["image", "file"].includes(widget)
                ? t("Default media path")
                : widget === "reference"
                  ? t("Default reference value")
                  : t("Default value")
            }
            optional
          >
            <TextInput
              type={
                widget === "number"
                  ? "number"
                  : widget === "url"
                    ? "url"
                    : "text"
              }
              value={field.default}
              placeholder={
                ["image", "file"].includes(widget)
                  ? widget === "image"
                    ? "/media/example.jpg"
                    : "/media/example.pdf"
                  : widget === "reference"
                    ? t("Stored reference value")
                    : widget === "url"
                      ? "https://example.com"
                    : undefined
              }
              onChange={(value) => onChange((nextField) => {
                const nextValue =
                  widget === "number" && value !== "" ? Number(value) : value;
                setOptional(nextField, "default", nextValue);
              })}
            />
          </FormField>
        )}
        {["image", "file"].includes(widget) && (
          <AcceptedFileTypesEditor
            value={
              field.accept ||
              (widget === "file" ? DEFAULT_FILE_ACCEPT : DEFAULT_IMAGE_ACCEPT)
            }
            onChange={(accept) => onChange((nextField) => {
              nextField.accept = accept;
            })}
          />
        )}
        {widget === "reference" && (
          <FormField
            label={t("Stored reference field")}
            optional
          >
            <SelectInput
              value={field.value_field}
              onChange={(value) => onChange((nextField) => {
                setOptional(nextField, "value_field", value);
              })}
            >
              <option value="">{t("Use the collection default")}</option>
              {targetFields.map(([key, label]) => (
                <option key={key} value={key}>{t(label)}</option>
              ))}
              {SYSTEM_FIELD_OPTIONS.map(([key, label]) => (
                <option key={key} value={key}>{t(label)}</option>
              ))}
            </SelectInput>
          </FormField>
        )}
        {!isGeneratedIdWidget(widget) && (
          <div className="configuration-inline-setting">
            <span>
              <strong>{t("Read only")}</strong>
            </span>
            <Switch
              checked={field.readonly === true}
              label={t("{0} read only", [field.label || fieldKey])}
              onChange={(checked) => onChange((nextField) => {
                if (checked) nextField.readonly = true;
                else delete nextField.readonly;
              })}
            />
          </div>
        )}
        {isGeneratedIdWidget(widget) && (
          <div className="configuration-inline-setting">
            <span>
              <strong>{t("Read only")}</strong>
            </span>
            <Switch
              checked={field.readonly !== false}
              label={t("{0} read only", [field.label || fieldKey])}
              onChange={(checked) => onChange((nextField) => {
                nextField.readonly = checked;
              })}
            />
          </div>
        )}
      </AdvancedSection>
        </div>
      )}
    </article>
  );
}

const SLOT_DEFAULT_PROPERTY_WIDGETS = new Set([
  "string",
  "text",
  "url",
  "markdown",
  "select",
  "boolean",
  "datetime",
  "number"
]);

function configuredOption(option) {
  return typeof option === "object"
    ? { label: option.label ?? String(option.value ?? ""), value: option.value }
    : { label: String(option), value: option };
}

function initialSlotDefaultValue(field) {
  if (field.default !== undefined) return structuredClone(field.default);
  if (field.widget === "boolean") return false;
  if (field.widget === "number") return 0;
  if (field.widget === "select") {
    return configuredOption(field.options?.[0] ?? "").value;
  }
  return "";
}

function SlotDefaultPropertyEditor({
  fieldKey,
  field,
  template,
  onChange
}) {
  const properties = template.properties ?? {};
  const enabled = Object.hasOwn(properties, fieldKey);
  const value = properties[fieldKey];

  function updateValue(nextValue) {
    onChange((nextTemplate) => {
      nextTemplate.properties ??= {};
      nextTemplate.properties[fieldKey] = nextValue;
    });
  }

  let control = null;
  if (enabled && field.widget === "boolean") {
    control = (
      <Switch
        checked={value === true}
        label={t("{0} initial value", [t(field.label || labelFromKey(fieldKey))])}
        onChange={updateValue}
      />
    );
  } else if (enabled && field.widget === "select") {
    const options = (field.options ?? []).map(configuredOption);
    const selectedIndex = options.findIndex((option) =>
      Object.is(option.value, value)
    );
    control = (
      <SelectInput
        value={String(Math.max(selectedIndex, 0))}
        onChange={(index) =>
          updateValue(structuredClone(options[Number(index)]?.value))
        }
      >
        {options.map((option, index) => (
          <option key={`${index}:${String(option.value)}`} value={String(index)}>
            {t(option.label)}
          </option>
        ))}
      </SelectInput>
    );
  } else if (enabled && field.widget === "url" && parsedContentUrl(value)) {
    control = (
      <div className="configuration-inline-setting">
        <span>
          <strong>{resolvedUrlLabel(value)}</strong>
          <small>{t("Stable content link")}</small>
        </span>
        <button type="button" onClick={() => updateValue("")}>
          {t("Use web URL")}
        </button>
      </div>
    );
  } else if (enabled) {
    control = (
      <TextInput
        type={
          field.widget === "number"
            ? "number"
            : field.widget === "url"
              ? "url"
              : "text"
        }
        value={value}
        onChange={(nextValue) =>
          updateValue(
            field.widget === "number"
              ? Number(nextValue)
              : nextValue
          )
        }
      />
    );
  }

  return (
    <div className="configuration-slot-default__property">
      <div className="configuration-inline-setting">
        <span>
          <strong>{t(field.label || labelFromKey(fieldKey))}</strong>
          <small>{fieldKey}</small>
        </span>
        <Switch
          checked={enabled}
          label={t("Set initial {0}", [t(field.label || labelFromKey(fieldKey))])}
          onChange={(checked) => onChange((nextTemplate) => {
            if (checked) {
              nextTemplate.properties ??= {};
              nextTemplate.properties[fieldKey] = initialSlotDefaultValue(field);
              return;
            }
            delete nextTemplate.properties?.[fieldKey];
            if (!Object.keys(nextTemplate.properties ?? {}).length) {
              delete nextTemplate.properties;
            }
          })}
        />
      </div>
      {control}
    </div>
  );
}

function SlotEditor({
  slotKey,
  slot,
  count,
  nodeTypes,
  onChange,
  onDelete,
  dragHandleProps
}) {
  const defaults = slot.default ?? [];
  const defaultType = (slot.allowed_types ?? [])[0] ?? "";
  const canAddDefault = Boolean(defaultType) &&
    (!Number.isInteger(slot.max) || defaults.length < slot.max);

  function updateDefaults(change) {
    onChange((nextSlot) => {
      const nextDefaults = structuredClone(nextSlot.default ?? []);
      change(nextDefaults);
      if (nextDefaults.length) nextSlot.default = nextDefaults;
      else delete nextSlot.default;
    });
  }

  return (
    <article className="configuration-entry-card configuration-entry-card--compact">
      <div className="configuration-entry-card__top">
        <span className="configuration-entry-card__identity">
          <FolderTree size={15} />
          <span>
            <strong>{t(slot.label || labelFromKey(slotKey))}</strong>
            <code>{slotKey}</code>
          </span>
        </span>
        <EntryActions
          count={count}
          dragHandleProps={dragHandleProps}
          dragLabel={t(slot.label || labelFromKey(slotKey))}
          onDelete={onDelete}
        />
      </div>
      <FormField label={t("Label")}>
        <TextInput
          value={slot.label}
          onChange={(value) => onChange((nextSlot) => {
            nextSlot.label = value;
          })}
        />
      </FormField>
      <FormField label={t("Allowed content types")}>
        <MultiChoice
          options={Object.entries(nodeTypes).map(([key, type]) => [
            key,
            type.label || key
          ])}
          value={slot.allowed_types ?? []}
          onChange={(value) => onChange((nextSlot) => {
            nextSlot.allowed_types = value;
            const allowed = new Set(value);
            nextSlot.default = (nextSlot.default ?? []).filter((template) =>
              allowed.has(template.type)
            );
            if (!nextSlot.default.length) delete nextSlot.default;
          })}
        />
      </FormField>
      <div className="configuration-entry-card__grid">
        <FormField label={t("Minimum items")} optional>
          <TextInput
            type="number"
            min="0"
            value={slot.min}
            onChange={(value) => onChange((nextSlot) => {
              setOptional(nextSlot, "min", value === "" ? "" : Number(value));
            })}
          />
        </FormField>
        <FormField label={t("Maximum items")} optional>
          <TextInput
            type="number"
            min="1"
            value={slot.max}
            onChange={(value) => onChange((nextSlot) => {
              setOptional(nextSlot, "max", value === "" ? "" : Number(value));
              const maximum = Number(value);
              if (
                Number.isInteger(maximum) &&
                maximum >= 1 &&
                nextSlot.default?.length > maximum
              ) {
                nextSlot.default = nextSlot.default.slice(0, maximum);
              }
            })}
          />
        </FormField>
      </div>
      <div className="configuration-slot-defaults">
        <div className="configuration-subheading">
          <div>
            <strong>{t("Initial content")}</strong>
            <small>{t("Created in order whenever this content type is inserted.")}</small>
          </div>
          <button
            type="button"
            className="configuration-small-button"
            disabled={!canAddDefault}
            onClick={() => updateDefaults((nextDefaults) => {
              nextDefaults.push({ type: defaultType });
            })}
          >
            <Plus size={13} />{" " + t("Add item")}
          </button>
        </div>
        <ConfigurationDndList
          className="configuration-slot-default-list"
          ariaLabel={t("{0} initial content", [t(slot.label || labelFromKey(slotKey))])}
          items={defaults.map((template, index) => ({
            id: `default-${index}`,
            label: nodeTypes[template.type]?.label || template.type
          }))}
          onReorder={(sourceIndex, destinationIndex) =>
            updateDefaults((nextDefaults) => {
              const reordered = moveArrayEntry(
                nextDefaults,
                sourceIndex,
                destinationIndex
              );
              nextDefaults.splice(0, nextDefaults.length, ...reordered);
            })
          }
        >
          {(item, index, { dragHandleProps }) => {
            const template = defaults[index];
            const templateType = nodeTypes[template.type];
            const fields = Object.entries(templateType?.fields ?? {}).filter(
              ([, field]) => SLOT_DEFAULT_PROPERTY_WIDGETS.has(field.widget)
            );
            const updateTemplate = (change) => updateDefaults((nextDefaults) => {
              change(nextDefaults[index]);
            });
            return (
              <div className="configuration-slot-default">
                <div className="configuration-slot-default__top">
                  <SelectInput
                    value={template.type}
                    aria-label={t("Initial item {0} content type", [index + 1])}
                    onChange={(type) => updateTemplate((nextTemplate) => {
                      nextTemplate.type = type;
                      delete nextTemplate.properties;
                    })}
                  >
                    {(slot.allowed_types ?? []).map((typeName) => (
                      <option key={typeName} value={typeName}>
                        {nodeTypes[typeName]?.label || typeName}
                      </option>
                    ))}
                  </SelectInput>
                  <EntryActions
                    count={defaults.length}
                    dragHandleProps={dragHandleProps}
                    dragLabel={item.label}
                    onDelete={() => updateDefaults((nextDefaults) => {
                      nextDefaults.splice(index, 1);
                    })}
                  />
                </div>
                {fields.map(([fieldKey, field]) => (
                  <SlotDefaultPropertyEditor
                    key={fieldKey}
                    fieldKey={fieldKey}
                    field={field}
                    template={template}
                    onChange={updateTemplate}
                  />
                ))}
              </div>
            );
          }}
        </ConfigurationDndList>
        {!defaults.length && (
          <p className="configuration-muted">{t("No initial content.")}</p>
        )}
      </div>
    </article>
  );
}

function normalizeFieldReference(reference) {
  return typeof reference === "string"
    ? { field: reference }
    : { ...(reference ?? {}) };
}

function compactFieldReference(reference) {
  const configured = normalizeFieldReference(reference);
  const hasOverrides = Object.entries(configured).some(
    ([key, value]) =>
      key !== "field" &&
      value !== "" &&
      value !== undefined &&
      value !== null
  );
  return hasOverrides ? configured : configured.field;
}

function InspectorFieldsEditor({ references = [], fields, onChange }) {
  const options = [...fields, ...SYSTEM_FIELD_OPTIONS];
  const usedFields = new Set(references.map((reference) =>
    normalizeFieldReference(reference).field
  ));
  const availableOptions = options.filter(([key]) => !usedFields.has(key));
  const [newField, setNewField] = useState("");
  const resolvedNewField = availableOptions.some(([key]) => key === newField)
    ? newField
    : availableOptions[0]?.[0] ?? "";

  function updateReference(index, change) {
    const nextReferences = [...references];
    const nextReference = normalizeFieldReference(nextReferences[index]);
    change(nextReference);
    nextReferences[index] = compactFieldReference(nextReference);
    onChange(nextReferences);
  }

  return (
    <div className="configuration-inspector-fields">
      <div className="configuration-subheading">
        <div>
          <strong>{t("Fields")}</strong>
        </div>
        <span className="configuration-add-field">
          <SelectInput
            value={resolvedNewField}
            aria-label={t("Field to add")}
            disabled={!availableOptions.length}
            onChange={setNewField}
          >
            {availableOptions.map(([key, label]) => (
              <option key={key} value={key}>{key.startsWith("$") ? t(label) : label}</option>
            ))}
          </SelectInput>
          <button
            type="button"
            className="configuration-small-button"
            disabled={!resolvedNewField}
            onClick={() => {
              onChange([...references, resolvedNewField]);
              setNewField("");
            }}
          >
            <Plus size={13} />{" " + t("Add field")}
          </button>
        </span>
      </div>
      <ConfigurationDndList
        className="configuration-inspector-field-list"
        ariaLabel={t("Inspector fields")}
        items={references.map((reference, index) => {
          const configured = normalizeFieldReference(reference);
          return {
            id: `reference-${index}`,
            label:
              configured.label ||
              options.find(([key]) => key === configured.field)?.[1] ||
              labelFromKey(configured.field)
          };
        })}
        onReorder={(sourceIndex, destinationIndex) =>
          onChange(moveArrayEntry(references, sourceIndex, destinationIndex))
        }
      >
        {(_, index, { dragHandleProps }) => {
          const configured = normalizeFieldReference(references[index]);
          const dragLabel =
            configured.label ||
            options.find(([key]) => key === configured.field)?.[1] ||
            labelFromKey(configured.field);
          return (
          <article className="configuration-field-reference">
            <EntryActions
              count={references.length}
              dragHandleProps={dragHandleProps}
              dragLabel={dragLabel}
              onDelete={() =>
                onChange(references.filter((_, itemIndex) => itemIndex !== index))
              }
            />
            <div className="configuration-entry-card__grid">
              <FormField label={t("Field")}>
                <SelectInput
                  value={configured.field}
                  onChange={(value) => updateReference(index, (nextReference) => {
                    nextReference.field = value;
                    if (value.startsWith("$")) nextReference.mode = "read";
                    else delete nextReference.mode;
                  })}
                >
                  <optgroup label={t("Content fields")}>
                    {fields.map(([key, label]) => (
                      <option key={key} value={key}>{t(label)}</option>
                    ))}
                  </optgroup>
                  <optgroup label={t("System information")}>
                    {SYSTEM_FIELD_OPTIONS.map(([key, label]) => (
                      <option key={key} value={key}>{t(label)}</option>
                    ))}
                  </optgroup>
                </SelectInput>
              </FormField>
              <FormField label={t("Custom label")} optional>
                <TextInput
                  value={configured.label}
                  onChange={(value) => updateReference(index, (nextReference) => {
                    setOptional(nextReference, "label", value);
                  })}
                />
              </FormField>
            </div>
            {(fields.find(([key]) => key === configured.field)?.[2] === "image" || configured.image_rendering) && (
              <AdvancedSection title={t("Image rendering")}>
                <ImageRenderingEditor
                  inherited
                  value={configured.image_rendering}
                  onChange={(value) => updateReference(index, (nextReference) => {
                    if (value === undefined) delete nextReference.image_rendering;
                    else nextReference.image_rendering = value;
                  })}
                />
              </AdvancedSection>
            )}
          </article>
          );
        }}
      </ConfigurationDndList>
      {!references.length && (
        <p className="configuration-muted">{t("No fields assigned yet.")}</p>
      )}
    </div>
  );
}

function InspectorPanelEditor({
  panelKey,
  panel,
  panelCount,
  fields,
  updateType,
  onAdd,
  dragHandleProps
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const groupCount = Object.keys(panel.groups ?? {}).length;
  const panelLabel = t(panel.label || labelFromKey(panelKey));

  return (
    <article className={cx("configuration-layout-panel", open && "is-open")}>
      <div className="configuration-entry-card__top">
        <button
          type="button"
          className="configuration-entry-card__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={`${panelLabel}, ${groupCount} ${groupCount === 1 ? t("group") : t("groups")}`}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="configuration-entry-card__identity">
            <Layers3 size={15} aria-hidden="true" />
            <span>
              <strong>{panelLabel}</strong>
              <code>{panelKey}</code>
            </span>
          </span>
          <span className="configuration-entry-card__badges" aria-hidden="true">
            <i>{groupCount} {groupCount === 1 ? t("group") : t("groups")}</i>
          </span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        <EntryActions
          count={panelCount}
          dragHandleProps={dragHandleProps}
          dragLabel={panelLabel}
          onDelete={() => updateType((nextType) => {
            delete nextType.views.detail.panels[panelKey];
          })}
        />
      </div>
      {open && (
        <div id={bodyId} className="configuration-entry-card__body">
          <FormField label={t("Panel label")}>
            <TextInput
              value={panel.label}
              onChange={(value) => updateType((nextType) => {
                nextType.views.detail.panels[panelKey].label = value;
              })}
            />
          </FormField>
          <div className="configuration-subheading">
            <div>
              <strong>{t("Groups")}</strong>
            </div>
            <button
              type="button"
              className="configuration-small-button"
              onClick={() => onAdd({ kind: "group", panelKey })}
            >
              <Plus size={13} />{" " + t("Add group")}
            </button>
          </div>
          <ConfigurationDndList
            className="configuration-group-list"
            ariaLabel={t("{0} groups", [panelLabel])}
            items={Object.entries(panel.groups ?? {}).map(([groupKey, group]) => ({
              id: groupKey,
              label: t(group.label || labelFromKey(groupKey))
            }))}
            onReorder={(sourceIndex, destinationIndex) => updateType((nextType) => {
              const groupKey = Object.keys(panel.groups ?? {})[sourceIndex];
              const groups = nextType.views.detail.panels[panelKey].groups;
              nextType.views.detail.panels[panelKey].groups =
                moveMappingEntryTo(groups, groupKey, destinationIndex);
            })}
          >
            {(groupItem, _groupIndex, { dragHandleProps: groupDragHandleProps }) => {
              const groupKey = groupItem.id;
              const group = panel.groups[groupKey];
              return (
                <div className="configuration-layout-group">
                  <div className="configuration-layout-group__top">
                    <span>
                      <strong>{t(group.label || labelFromKey(groupKey))}</strong>
                      <code>{groupKey}</code>
                    </span>
                    <EntryActions
                      count={groupCount}
                      dragHandleProps={groupDragHandleProps}
                      dragLabel={t(group.label || labelFromKey(groupKey))}
                      onDelete={() => updateType((nextType) => {
                        delete nextType.views.detail.panels[panelKey].groups[groupKey];
                      })}
                    />
                  </div>
                  <div className="configuration-entry-card__grid">
                    <FormField label={t("Group label")}>
                      <TextInput
                        value={group.label}
                        onChange={(value) => updateType((nextType) => {
                          nextType.views.detail.panels[panelKey].groups[groupKey].label = value;
                        })}
                      />
                    </FormField>
                    <FormField label={t("Icon")} optional>
                      <IconSelect
                        value={group.icon}
                        includeDefault
                        defaultIcon={Settings2}
                        onChange={(value) => updateType((nextType) => {
                          setOptional(
                            nextType.views.detail.panels[panelKey].groups[groupKey],
                            "icon",
                            value
                          );
                        })}
                      />
                    </FormField>
                  </div>
                  <FormField label={t("Description")} optional>
                    <TextInput
                      value={group.description}
                      onChange={(value) => updateType((nextType) => {
                        setOptional(
                          nextType.views.detail.panels[panelKey].groups[groupKey],
                          "description",
                          value
                        );
                      })}
                    />
                  </FormField>
                  <InspectorFieldsEditor
                    fields={fields}
                    references={group.fields ?? []}
                    onChange={(value) => updateType((nextType) => {
                      nextType.views.detail.panels[panelKey].groups[groupKey].fields = value;
                    })}
                  />
                </div>
              );
            }}
          </ConfigurationDndList>
        </div>
      )}
    </article>
  );
}

function InspectorLayoutEditor({
  type,
  updateType,
  onAdd
}) {
  const panels = type.views?.detail?.panels ?? {};
  const fields = Object.entries(type.fields ?? {}).map(([key, field]) => [
    key,
    field.label || key,
    field.widget
  ]);
  return (
    <AdvancedSection
      title={t("Inspector layout")}
    >
      <div className="configuration-subheading">
        <div>
          <strong>{t("Inspector panels")}</strong>
        </div>
        <button
          type="button"
          className="configuration-small-button"
          onClick={() => onAdd({ kind: "panel" })}
        >
          <Plus size={13} />{" " + t("Add panel")}
        </button>
      </div>
      <ConfigurationDndList
        className="configuration-panel-list"
        ariaLabel={t("Inspector panels")}
        items={Object.entries(panels).map(([panelKey, panel]) => ({
          id: panelKey,
          label: t(panel.label || labelFromKey(panelKey))
        }))}
        onReorder={(sourceIndex, destinationIndex) => updateType((nextType) => {
          const panelKey = Object.keys(panels)[sourceIndex];
          nextType.views.detail.panels = moveMappingEntryTo(
            nextType.views.detail.panels,
            panelKey,
            destinationIndex
          );
        })}
      >
        {(panelItem, _panelIndex, { dragHandleProps }) => (
          <InspectorPanelEditor
            panelKey={panelItem.id}
            panel={panels[panelItem.id]}
            panelCount={Object.keys(panels).length}
            fields={fields}
            updateType={updateType}
            onAdd={onAdd}
            dragHandleProps={dragHandleProps}
          />
        )}
      </ConfigurationDndList>
      {!Object.keys(panels).length && (
        <p className="configuration-muted">{t("No inspector panels configured.")}</p>
      )}
    </AdvancedSection>
  );
}

function TypeEditor({
  typeKey,
  type,
  heading,
  nodeTypes,
  collections,
  referenceSets,
  updateType,
  onMoveType,
  onRenameType,
  onDuplicateType,
  onDeleteType,
  onAdd
}) {
  const fields = type.fields ?? {};
  const slots = type.slots ?? {};
  const connector = type.connector || "default";
  const connectorLabel = connector === "default"
    ? t("This project")
    : labelFromKey(connector);
  const ownedNodeTypes = Object.fromEntries(
    Object.entries(nodeTypes).filter(
      ([, definition]) => (definition.connector || "default") === connector
    )
  );
  const fieldCollections = connector === "default"
    ? collections
    : Object.fromEntries(
        Object.entries(collections).filter(
          ([, definition]) => definition.connector === connector
        )
      );

  return (
    <div className="configuration-editor-pane">
      <SectionHeading
        icon={Layers3}
        title={heading}
        meta={typeKey}
        action={
          <div className="configuration-heading-actions">
            <button
              type="button"
              title={t("Rename content type key")}
              aria-label={t("Rename content type key")}
              onClick={onRenameType}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              title={t("Duplicate content type")}
              aria-label={t("Duplicate content type")}
              onClick={onDuplicateType}
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              title={t("Move type up")}
              aria-label={t("Move content type up")}
              onClick={() => onMoveType(-1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              title={t("Move type down")}
              aria-label={t("Move content type down")}
              onClick={() => onMoveType(1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              type="button"
              className="danger"
              title={t("Delete type")}
              aria-label={t("Delete content type")}
              onClick={onDeleteType}
            >
              <Trash2 size={14} />
            </button>
          </div>
        }
      />
      <section className="configuration-card configuration-card--form">
        <div className="configuration-inline-setting">
          <span>
            <strong>{t("Connector")}</strong>
            <small>{connectorLabel}</small>
          </span>
          <code>{type.remote_type || typeKey}</code>
        </div>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Type label")}>
            <TextInput
              value={type.label}
              onChange={(value) => updateType((nextType) => {
                nextType.label = value;
              })}
            />
          </FormField>
          <FormField label={t("Purpose")}>
            <SelectInput
              value={type.kind || "content"}
              onChange={(value) => updateType((nextType) => {
                nextType.kind = value;
              })}
            >
              <option value="document">{t("Collection document")}</option>
              <option value="content">{t("Content element")}</option>
              <option value="structure">{t("Layout / structure")}</option>
            </SelectInput>
          </FormField>
          <FormField label={t("Icon")}>
            <IconSelect
              value={type.icon || "file-text"}
              onChange={(value) => updateType((nextType) => {
                nextType.icon = value;
              })}
            />
          </FormField>
          <FormField label={t("Allow new")}>
            <Switch
              label={t("Allow new")}
              checked={type.disabled !== true}
              onChange={(value) => updateType((nextType) => {
                if (value) delete nextType.disabled;
                else nextType.disabled = true;
              })}
            />
          </FormField>
        </div>
      </section>

      <div className="configuration-subheading configuration-subheading--major">
        <div>
          <strong>{t("Fields")}</strong>
        </div>
        <button
          type="button"
          className="configuration-small-button"
          onClick={() => onAdd({ kind: "field" })}
        >
          <Plus size={13} />{" " + t("Add field")}
        </button>
      </div>
      <ConfigurationDndList
        className="configuration-entry-list"
        ariaLabel={t("Content type fields")}
        items={Object.entries(fields).map(([fieldKey, field]) => ({
          id: fieldKey,
          label: t(field.label || labelFromKey(fieldKey))
        }))}
        onReorder={(sourceIndex, destinationIndex) => updateType((nextType) => {
          const fieldKey = Object.keys(fields)[sourceIndex];
          moveTypeFieldTo(
            nextType,
            fieldKey,
            sourceIndex,
            destinationIndex
          );
        })}
      >
        {(fieldItem, _index, { dragHandleProps }) => {
          const fieldKey = fieldItem.id;
          const field = fields[fieldKey];
          return (
          <FieldEditor
            fieldKey={fieldKey}
            field={field}
            fields={fields}
            count={Object.keys(fields).length}
            collections={fieldCollections}
            nodeTypes={nodeTypes}
            referenceSets={connector === "default" ? referenceSets : {}}
            dragHandleProps={dragHandleProps}
            onChange={(change) => updateType((nextType) => {
              change(nextType.fields[fieldKey]);
            })}
            onDuplicate={() => updateType((nextType) => {
              const duplicateKey = uniqueKey(nextType.fields, `${fieldKey}_copy`);
              const entries = Object.entries(nextType.fields);
              const sourceIndex = entries.findIndex(([key]) => key === fieldKey);
              entries.splice(sourceIndex + 1, 0, [
                duplicateKey,
                {
                  ...structuredClone(nextType.fields[fieldKey]),
                  label: `${nextType.fields[fieldKey].label || labelFromKey(fieldKey)} copy`
                }
              ]);
              nextType.fields = Object.fromEntries(entries);
              for (const panel of Object.values(
                nextType.views?.detail?.panels ?? {}
              )) {
                for (const group of Object.values(panel.groups ?? {})) {
                  const referenceIndex = (group.fields ?? []).findIndex(
                    (reference) =>
                      (typeof reference === "string"
                        ? reference
                        : reference.field) === fieldKey
                  );
                  if (referenceIndex !== -1) {
                    group.fields.splice(referenceIndex + 1, 0, duplicateKey);
                    return;
                  }
                }
              }
            })}
            onDelete={() => onAdd({ kind: "delete-field", fieldKey })}
          />
          );
        }}
      </ConfigurationDndList>
      {!Object.keys(fields).length && (
        <div className="configuration-empty-list">
          <FileCog size={20} aria-hidden="true" />
          <strong>{t("No fields yet")}</strong>
        </div>
      )}

      <AdvancedSection
        title={t("Content areas")}
      >
        <div className="configuration-subheading">
          <div>
            <strong>{t("Slots")}</strong>
          </div>
          <button
            type="button"
            className="configuration-small-button"
            onClick={() => onAdd({ kind: "slot" })}
          >
            <Plus size={13} />{" " + t("Add content area")}
          </button>
        </div>
        <ConfigurationDndList
          className="configuration-entry-list"
          ariaLabel={t("Content areas")}
          items={Object.entries(slots).map(([slotKey, slot]) => ({
            id: slotKey,
            label: t(slot.label || labelFromKey(slotKey))
          }))}
          onReorder={(sourceIndex, destinationIndex) => updateType((nextType) => {
            const slotKey = Object.keys(slots)[sourceIndex];
            nextType.slots = moveMappingEntryTo(
              nextType.slots,
              slotKey,
              destinationIndex
            );
          })}
        >
          {(slotItem, _index, { dragHandleProps }) => {
            const slotKey = slotItem.id;
            const slot = slots[slotKey];
            return (
            <SlotEditor
              slotKey={slotKey}
              slot={slot}
              count={Object.keys(slots).length}
              nodeTypes={ownedNodeTypes}
              dragHandleProps={dragHandleProps}
              onChange={(change) => updateType((nextType) => {
                change(nextType.slots[slotKey]);
              })}
              onDelete={() => updateType((nextType) => {
                delete nextType.slots[slotKey];
                if (!Object.keys(nextType.slots).length) delete nextType.slots;
              })}
            />
            );
          }}
        </ConfigurationDndList>
      </AdvancedSection>

      <InspectorLayoutEditor
        type={type}
        updateType={updateType}
        onAdd={onAdd}
      />
    </div>
  );
}

function TableColumnEditor({
  column,
  fields,
  count,
  onChange,
  onDelete,
  dragHandleProps
}) {
  const configured = typeof column === "string" ? { field: column } : column;
  const system = configured.field?.startsWith("$");
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const fieldLabel =
    fields.find(([key]) => key === configured.field)?.[1] ||
    labelFromKey(configured.field);

  return (
    <article className={cx("configuration-table-column", open && "is-open")}>
      <div className="configuration-table-column__top">
        <button
          type="button"
          className="configuration-table-column__toggle"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-label={t("{0}, table column", [t(configured.label || fieldLabel)])}
          onClick={() => setOpen((value) => !value)}
        >
          <span>
            <strong>{t(configured.label || fieldLabel)}</strong>
            <code>{configured.field}</code>
          </span>
          <span className="configuration-entry-card__badges" aria-hidden="true">
            <i>{configured.mode === "edit" && !system ? t("Editable") : t("Read only")}</i>
          </span>
          <ChevronDown size={15} aria-hidden="true" />
        </button>
        <EntryActions
          count={count}
          dragHandleProps={dragHandleProps}
          dragLabel={t(configured.label || fieldLabel)}
          onDelete={onDelete}
        />
      </div>
      {open && (
        <div id={bodyId} className="configuration-table-column__body">
          <div className="configuration-entry-card__grid">
            <FormField label={t("Field")}>
              <SelectInput
                value={configured.field}
                onChange={(value) => onChange({
                  ...configured,
                  field: value,
                  ...(value.startsWith("$") ? { mode: "read" } : {})
                })}
              >
                {fields.map(([key, label]) => (
                  <option key={key} value={key}>{t(label)}</option>
                ))}
              </SelectInput>
            </FormField>
            <FormField label={t("Column label")}>
              <TextInput
                value={configured.label}
                onChange={(value) => onChange({
                  ...configured,
                  label: value
                })}
              />
            </FormField>
          </div>
          <AdvancedSection title={t("Column behavior")}>
            <div className="configuration-entry-card__grid">
              <FormField label={t("Width")}>
                <TextInput
                  value={configured.width}
                  placeholder="minmax(10rem, 1fr)"
                  onChange={(value) => onChange({
                    ...configured,
                    width: value
                  })}
                />
              </FormField>
              <FormField label={t("Mode")}>
                <SelectInput
                  value={system ? "read" : configured.mode || "read"}
                  disabled={system}
                  onChange={(value) => onChange({
                    ...configured,
                    mode: value
                  })}
                >
                  <option value="read">{t("Read only")}</option>
                  <option value="edit">{t("Editable")}</option>
                </SelectInput>
              </FormField>
              <FormField label={t("Display")}>
                <SelectInput
                  value={configured.display || "text"}
                  onChange={(value) => onChange({
                    ...configured,
                    display: value
                  })}
                >
                  {FIELD_DISPLAY_OPTIONS.filter(([value]) => value).map(
                    ([value, label]) => (
                      <option key={value} value={value}>{t(label)}</option>
                    )
                  )}
                </SelectInput>
              </FormField>
              <FormField label={t("Alignment")}>
                <SelectInput
                  value={configured.align || "left"}
                  onChange={(value) => onChange({
                    ...configured,
                    align: value
                  })}
                >
                  <option value="left">{t("Left")}</option>
                  <option value="center">{t("Center")}</option>
                  <option value="right">{t("Right")}</option>
                </SelectInput>
              </FormField>
              <FormField label={t("Appearance")}>
                <SelectInput
                  value={configured.appearance || ""}
                  onChange={(value) => {
                    const nextColumn = { ...configured };
                    setOptional(nextColumn, "appearance", value);
                    onChange(nextColumn);
                  }}
                >
                  {FIELD_APPEARANCE_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>{t(label)}</option>
                  ))}
                </SelectInput>
              </FormField>
            </div>
            {(fields.find(([key]) => key === configured.field)?.[2] === "image" || configured.image_rendering) && (
              <ImageRenderingEditor
                inherited
                value={configured.image_rendering}
                onChange={(value) => {
                  const nextColumn = { ...configured };
                  if (value === undefined) delete nextColumn.image_rendering;
                  else nextColumn.image_rendering = value;
                  onChange(nextColumn);
                }}
              />
            )}
            <div className="configuration-inline-setting">
              <span><strong>{t("Sortable")}</strong></span>
              <Switch
                checked={configured.sortable !== false}
                label={t("{0} sortable", [configured.label || configured.field])}
                onChange={(checked) => onChange({
                  ...configured,
                  sortable: checked
                })}
              />
            </div>
          </AdvancedSection>
        </div>
      )}
    </article>
  );
}

function TableColumnsEditor({ collection, type, updateCollection }) {
  const fields = [
    ...Object.entries(type?.fields ?? {}).map(([key, field]) => [
      key,
      field.label || key,
      field.widget
    ]),
    ...SYSTEM_FIELD_OPTIONS
  ];
  const columns = collection.views?.list?.columns ?? [];
  return (
    <section className="configuration-card">
      <div className="configuration-subheading">
        <div>
          <strong>{t("Table columns")}</strong>
        </div>
        <button
          type="button"
          className="configuration-small-button"
          disabled={!fields.length}
          onClick={() => updateCollection((nextCollection) => {
            const field = fields[0];
            nextCollection.views.list.columns = [
              ...(nextCollection.views.list.columns ?? []),
              {
                field: field[0],
                label: field[1],
                width: "minmax(10rem, 1fr)",
                mode: "read"
              }
            ];
          })}
        >
          <Plus size={13} />{" " + t("Add column")}
        </button>
      </div>
      <ConfigurationDndList
        className="configuration-table-columns"
        ariaLabel={t("Table columns")}
        items={columns.map((column, index) => {
          const configured =
            typeof column === "string" ? { field: column } : column;
          return {
            id: `column-${index}`,
            label:
              configured.label ||
              fields.find(([key]) => key === configured.field)?.[1] ||
              labelFromKey(configured.field)
          };
        })}
        onReorder={(sourceIndex, destinationIndex) =>
          updateCollection((nextCollection) => {
            nextCollection.views.list.columns = moveArrayEntry(
              nextCollection.views.list.columns,
              sourceIndex,
              destinationIndex
            );
          })
        }
      >
        {(_, index, { dragHandleProps }) => (
          <TableColumnEditor
            column={columns[index]}
            fields={fields}
            count={columns.length}
            dragHandleProps={dragHandleProps}
            onChange={(value) => updateCollection((nextCollection) => {
              nextCollection.views.list.columns[index] = value;
            })}
            onDelete={() => updateCollection((nextCollection) => {
              nextCollection.views.list.columns =
                nextCollection.views.list.columns.filter(
                  (_, itemIndex) => itemIndex !== index
                );
            })}
          />
        )}
      </ConfigurationDndList>
    </section>
  );
}

function quickFilterFields(type) {
  return [
    ...Object.entries(type?.fields ?? {}).map(([name, field]) => ({
      ...field,
      name,
      label: t(field.label || labelFromKey(name))
    })),
    ...Object.entries(SYSTEM_FIELD_DEFINITIONS).map(([name, field]) => ({
      ...field,
      name
    }))
  ];
}

function defaultQuickFilterExpression(fields) {
  const field = fields[0];
  if (!field) return { mode: "all", children: [] };
  const operator = filterOperatorsForField(field).find(
    (candidate) => candidate.id === "is_not_null"
  ) ?? filterOperatorsForField(field)[0];
  return {
    mode: "all",
    children: [
      {
        field: field.name,
        operator: operator.id,
        ...(operator.unary ? {} : { value: "" })
      }
    ]
  };
}

function uniqueQuickFilterLabel(filters) {
  const labels = new Set(
    Object.values(filters ?? {}).map((filter) =>
      String(filter?.label || "").trim().toLocaleLowerCase()
    )
  );
  const base = "Quick filter";
  let candidate = base;
  let suffix = 2;
  while (labels.has(candidate.toLocaleLowerCase())) {
    candidate = `${base} ${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function useQuickFilterRelationOptions(fields, collections) {
  const adapter = useAdapter();
  const [optionsByField, setOptionsByField] = useState(() => new Map());
  const targets = [...new Set(
    fields
      .filter((field) => ["reference", "tags"].includes(field.widget))
      .map((field) => field.collection)
      .filter((name) => typeof name === "string" && collections?.[name])
  )];
  const targetKey = targets.join("\u0000");

  useEffect(() => {
    let active = true;
    setOptionsByField(new Map());
    if (!targets.length) return () => {
      active = false;
    };

    Promise.all(
      targets.map(async (name) => {
        try {
          const result = await adapter.list(name);
          return [name, result.items ?? []];
        } catch {
          return [name, []];
        }
      })
    ).then((results) => {
      if (!active) return;
      const itemsByCollection = new Map(results);
      setOptionsByField(new Map(
        fields
          .filter((field) => itemsByCollection.has(field.collection))
          .map((field) => [
            field.name,
            tableRelationOptions(
              field,
              collections[field.collection],
              itemsByCollection.get(field.collection)
            )
          ])
      ));
    });

    return () => {
      active = false;
    };
  // Relation targets are reloaded when their collection identities change.
  // Selecting another Settings section remounts this editor after presentation
  // changes to a target collection.
  }, [adapter, targetKey]);

  return (field) => optionsByField.get(field.name) ?? new Map();
}

function BuiltInQuickFilterEditor({
  filterKey,
  filter,
  fields,
  relationOptionsForField,
  expanded,
  dragHandleProps,
  onToggle,
  onChange,
  onDelete
}) {
  const bodyId = `configuration-quick-filter-${slugifyKey(filterKey)}-body`;
  const label = filter.label || labelFromKey(filterKey);

  return (
    <article
      className={cx(
        "configuration-quick-filter",
        expanded && "is-open"
      )}
    >
      <div className="configuration-quick-filter__top">
        <button
          type="button"
          className="configuration-drag-handle"
          title={t("Reorder {0}", [label])}
          aria-label={t("Reorder {0}", [label])}
          {...dragHandleProps}
        >
          <GripVertical size={15} />
        </button>
        <button
          type="button"
          className="configuration-quick-filter__toggle"
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={onToggle}
        >
          <span>
            <strong>{label}</strong>
            <code>{filterKey}</code>
          </span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="configuration-icon-button danger"
          title={t("Delete {0}", [label])}
          aria-label={t("Delete {0}", [label])}
          onClick={onDelete}
        >
          <Trash2 size={14} />
        </button>
      </div>
      {expanded && (
        <div id={bodyId} className="configuration-quick-filter__body">
          <FormField label={t("Quick filter name")}>
            <TextInput
              value={filter.label}
              onChange={(value) => onChange({ ...filter, label: value })}
            />
          </FormField>
          <FilterExpressionEditor
            expression={filter.expression}
            fields={fields}
            relationOptionsForField={relationOptionsForField}
            showErrors
            idPrefix={`configuration-quick-filter-${slugifyKey(filterKey)}`}
            onChange={(expression) => onChange({ ...filter, expression })}
          />
          {isFilterExpressionEmpty(filter.expression) && (
            <p className="configuration-inline-error" role="alert">
              <CircleAlert size={14} aria-hidden="true" />
              {t("Built-in quick filters must contain at least one rule.")}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function BuiltInQuickFiltersEditor({
  collection,
  collections,
  type,
  updateCollection,
  onRequestDelete
}) {
  const [expandedKey, setExpandedKey] = useState(null);
  const fields = useMemo(() => quickFilterFields(type), [type]);
  const relationOptionsForField = useQuickFilterRelationOptions(
    fields,
    collections
  );
  const filters = collection.views?.list?.quick_filters?.built_in ?? {};
  const userFilters = collection.views?.list?.quick_filters?.user_created ?? {};
  const entries = Object.entries(filters);

  function updateBuiltIn(change) {
    updateCollection((nextCollection) => {
      nextCollection.views ??= {};
      nextCollection.views.list ??= {};
      nextCollection.views.list.quick_filters ??= {};
      const quickFilters = nextCollection.views.list.quick_filters;
      const builtIn = change(quickFilters.built_in ?? {});
      if (Object.keys(builtIn).length) quickFilters.built_in = builtIn;
      else delete quickFilters.built_in;
      if (!Object.keys(quickFilters).length) {
        delete nextCollection.views.list.quick_filters;
      }
    });
  }

  function addFilter() {
    if (!fields.length) return;
    const occupied = { ...userFilters, ...filters };
    const label = uniqueQuickFilterLabel(occupied);
    const createdKey = uniqueKey(occupied, label);
    updateBuiltIn((current) => ({
      ...current,
      [createdKey]: {
        label,
        expression: defaultQuickFilterExpression(fields)
      }
    }));
    setExpandedKey(createdKey);
  }

  return (
    <section className="configuration-card">
      <div className="configuration-subheading">
        <div>
          <strong>{t("Built-in quick filters")}</strong>
        </div>
        <button
          type="button"
          className="configuration-small-button"
          disabled={!fields.length}
          onClick={addFilter}
        >
          <Plus size={13} />{" " + t("Add quick filter")}
        </button>
      </div>
      <ConfigurationDndList
        className="configuration-quick-filters"
        ariaLabel={t("Built-in quick filters")}
        items={entries.map(([key, filter]) => ({
          id: key,
          label: filter.label || labelFromKey(key)
        }))}
        onReorder={(sourceIndex, destinationIndex) =>
          updateBuiltIn((current) => {
            const key = Object.keys(current)[sourceIndex];
            return moveMappingEntryTo(
              current,
              key,
              destinationIndex
            );
          })
        }
      >
        {(item, _, { dragHandleProps }) => {
          const filter = filters[item.id];
          return (
            <BuiltInQuickFilterEditor
              filterKey={item.id}
              filter={filter}
              fields={fields}
              relationOptionsForField={relationOptionsForField}
              expanded={expandedKey === item.id}
              dragHandleProps={dragHandleProps}
              onToggle={() => setExpandedKey((current) =>
                current === item.id ? null : item.id
              )}
              onChange={(value) => updateBuiltIn((current) => ({
                ...current,
                [item.id]: value
              }))}
              onDelete={() => onRequestDelete(item.id, filter)}
            />
          );
        }}
      </ConfigurationDndList>
      {!entries.length && (
        <p className="configuration-muted">{t("No built-in quick filters.")}</p>
      )}
    </section>
  );
}

function ReferenceSelectionsEditor({
  collectionKey,
  collection,
  type,
  updateConfig,
  updateCollection,
  onDeleteSelection
}) {
  const imageFields = Object.entries(type?.fields ?? {})
    .filter(([, field]) => field.widget === "image")
    .map(([key, field]) => [key, field.label || labelFromKey(key)]);
  const selections = collection.views?.reference?.selections ?? {};
  const entries = Object.entries(selections);

  function addSelection(kind) {
    if (!imageFields.length) return;
    updateCollection((nextCollection) => {
      nextCollection.views ??= {};
      nextCollection.views.reference ??= {};
      nextCollection.views.reference.selections ??= {};
      const nextSelections = nextCollection.views.reference.selections;
      const isRegion = kind === "image_region";
      const key = uniqueKey(nextSelections, isRegion ? "crop" : "focus");
      nextSelections[key] = {
        label: isRegion ? "Crop region" : "Focus point",
        kind,
        options: {
          field: imageFields[0][0],
          path: isRegion ? "regions" : "points",
          value: "id",
          label: "label"
        }
      };
    });
  }

  return (
    <div className="configuration-options configuration-reference-selections">
      <div className="configuration-subheading">
        <div>
          <strong>{t("Reference selections")}</strong>
          <small>{t("Optional target-owned values exposed to reference fields.")}</small>
        </div>
        <span className="configuration-reference-selections__actions">
          <button
            type="button"
            className="configuration-small-button"
            disabled={!imageFields.length}
            onClick={() => addSelection("image_region")}
          >
            <Plus size={13} />{" " + t("Region")}
          </button>
          <button
            type="button"
            className="configuration-small-button"
            disabled={!imageFields.length}
            onClick={() => addSelection("image_point")}
          >
            <Plus size={13} />{" " + t("Point")}
          </button>
        </span>
      </div>
      <ConfigurationDndList
        className="configuration-reference-selection-list"
        ariaLabel={t("Reference selections")}
        items={entries.map(([key, selection]) => ({
          id: key,
          label: t(selection.label || labelFromKey(key))
        }))}
        onReorder={(sourceIndex, destinationIndex) =>
          updateCollection((nextCollection) => {
            const mapping = nextCollection.views.reference.selections;
            const key = Object.keys(mapping)[sourceIndex];
            nextCollection.views.reference.selections = moveMappingEntryTo(
              mapping,
              key,
              destinationIndex
            );
          })
        }
      >
        {(_, index, { dragHandleProps }) => {
          const [key, selection] = entries[index];
          return (
            <article className="configuration-reference-selection">
              <div className="configuration-reference-selection__top">
                <span>
                  <strong>{t(selection.label || labelFromKey(key))}</strong>
                  <code>{key}</code>
                </span>
                <EntryActions
                  count={entries.length}
                  dragHandleProps={dragHandleProps}
                  dragLabel={t(selection.label || labelFromKey(key))}
                  onDelete={() => onDeleteSelection(key)}
                />
              </div>
              <div className="configuration-entry-card__grid">
                <FormField label={t("Label")}>
                  <TextInput
                    value={selection.label}
                    onChange={(value) => updateCollection((nextCollection) => {
                      setOptional(
                        nextCollection.views.reference.selections[key],
                        "label",
                        value.trim() ? value : undefined
                      );
                    })}
                  />
                </FormField>
                <FormField label={t("Selection type")}>
                  <SelectInput
                    value={selection.kind}
                    onChange={(value) => updateCollection((nextCollection) => {
                      const nextSelection =
                        nextCollection.views.reference.selections[key];
                      nextSelection.kind = value;
                      nextSelection.options.path =
                        value === "image_region" ? "regions" : "points";
                    })}
                  >
                    {REFERENCE_SELECTION_KIND_OPTIONS.map(([value, label]) => (
                      <option key={value} value={value}>{t(label)}</option>
                    ))}
                  </SelectInput>
                </FormField>
                <FormField label={t("Source image field")}>
                  <SelectInput
                    value={selection.options?.field}
                    onChange={(value) => updateConfig((next) => {
                      const nextSelections =
                        next.collections[collectionKey].views.reference.selections;
                      nextSelections[key].options.field = value;
                      for (const candidateType of Object.values(
                        next.node_types
                      )) {
                        for (const candidateField of Object.values(
                          candidateType.fields ?? {}
                        )) {
                          if (
                            candidateField.widget !== "reference" ||
                            candidateField.collection !== collectionKey ||
                            !candidateField.selections?.includes(key)
                          ) {
                            continue;
                          }
                          const incompatible = candidateField.selections.some(
                            (name) =>
                              name !== key &&
                              nextSelections[name]?.options?.field !== value
                          );
                          if (incompatible) {
                            candidateField.selections =
                              candidateField.selections.filter(
                                (name) => name !== key
                              );
                            if (!candidateField.selections.length) {
                              delete candidateField.selections;
                            }
                          }
                        }
                      }
                    })}
                  >
                    {imageFields.map(([value, label]) => (
                      <option key={value} value={value}>{t(label)}</option>
                    ))}
                  </SelectInput>
                </FormField>
              </div>
            </article>
          );
        }}
      </ConfigurationDndList>
      {!entries.length && (
        <p className="configuration-muted">
          {imageFields.length
            ? t("No reference selections published.")
            : t("This content type has no image field.")}
        </p>
      )}
    </div>
  );
}

function CollectionEditor({
  collectionKey,
  collection,
  heading,
  collections,
  nodeTypes,
  updateConfig,
  updateCollection,
  onDeleteQuickFilter,
  onMove,
  onRename,
  onDuplicate,
  onDelete
}) {
  const type = nodeTypes[collection.node_type];
  const fields = Object.entries(type?.fields ?? {}).map(([key, field]) => [
    key,
    field.label || key
  ]);
  const viewFields = [...fields, ...SYSTEM_FIELD_OPTIONS];
  const listType = collection.views?.list?.type || "tree";
  const hierarchyEnabled = Boolean(collection.hierarchy?.enabled);
  const connector = collection.connector || "default";
  const connectorLabel = connector === "default"
    ? t("This project")
    : labelFromKey(connector);
  const ownedNodeTypes = Object.fromEntries(
    Object.entries(nodeTypes).filter(
      ([, definition]) => (definition.connector || "default") === connector
    )
  );

  return (
    <div className="configuration-editor-pane">
      <SectionHeading
        icon={Database}
        title={heading}
        meta={collectionKey}
        action={
          <div className="configuration-heading-actions">
            <button
              type="button"
              title={t("Rename collection key")}
              aria-label={t("Rename collection key")}
              onClick={onRename}
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              title={t("Duplicate collection")}
              aria-label={t("Duplicate collection")}
              onClick={onDuplicate}
            >
              <Copy size={14} />
            </button>
            <button
              type="button"
              title={t("Move collection up")}
              aria-label={t("Move collection up")}
              onClick={() => onMove(-1)}
            >
              <ArrowUp size={14} />
            </button>
            <button
              type="button"
              title={t("Move collection down")}
              aria-label={t("Move collection down")}
              onClick={() => onMove(1)}
            >
              <ArrowDown size={14} />
            </button>
            <button
              type="button"
              className="danger"
              title={t("Delete collection")}
              aria-label={t("Delete collection")}
              onClick={onDelete}
            >
              <Trash2 size={14} />
            </button>
          </div>
        }
      />
      <section className="configuration-card configuration-card--form">
        <div className="configuration-inline-setting">
          <span>
            <strong>{t("Connector")}</strong>
            <small>{connectorLabel}</small>
          </span>
          <code>{collection.remote_collection || collectionKey}</code>
        </div>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Collection name")}>
            <TextInput
              value={collection.label}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.label = value;
              })}
            />
          </FormField>
          <FormField label={t("Singular name")}>
            <TextInput
              value={collection.label_singular}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.label_singular = value;
              })}
            />
          </FormField>
          <FormField label={t("Content type")}>
            <SelectInput
              value={collection.node_type}
              onChange={(value) => updateConfig((next) => {
                clearPublishedReferenceSelections(next, collectionKey);
                const nextCollection = next.collections[collectionKey];
                const fieldKeys = Object.keys(ownedNodeTypes[value]?.fields ?? {});
                const identifierField = fieldKeys.includes("title")
                  ? "title"
                  : fieldKeys[0];
                nextCollection.node_type = value;
                setOptional(nextCollection, "identifier_field", identifierField);
                nextCollection.allowed_types = [value];
                nextCollection.views ??= {};
                nextCollection.views.list ??= { type: "tree" };
                delete nextCollection.views.list.search;
                delete nextCollection.views.list.sort;
                delete nextCollection.views.reference;
                if (nextCollection.views.list.type === "table") {
                  nextCollection.views.list.columns = [];
                } else {
                  delete nextCollection.views.list.columns;
                }
                if (nextCollection.hierarchy?.enabled) {
                  const idField =
                    generatedIdFieldName(ownedNodeTypes[value]) || fieldKeys[0];
                  setOptional(nextCollection.hierarchy, "id_field", idField);
                  nextCollection.hierarchy.allowed_child_types = [value];
                }
                reconcileReferenceFieldsForCollection(next, collectionKey);
              })}
            >
              {Object.entries(ownedNodeTypes).map(([key, nodeType]) => (
                <option key={key} value={key}>{t(nodeType.label || key)}</option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label={t("Single document")}>
            <Switch
              label={t("Single document")}
              checked={collection.singleton === true}
              onChange={(value) => updateCollection((nextCollection) => {
                if (value) {
                  nextCollection.singleton = true;
                  delete nextCollection.slug;
                  delete nextCollection.hierarchy;
                  nextCollection.allowed_types = [nextCollection.node_type];
                } else {
                  delete nextCollection.singleton;
                }
              })}
            />
          </FormField>
          {collection.singleton !== true && (
            <FormField label={t("Allow new")}>
              <Switch
                label={t("Allow new")}
                checked={collection.disabled !== true}
                onChange={(value) => updateCollection((nextCollection) => {
                  if (value) delete nextCollection.disabled;
                  else nextCollection.disabled = true;
                })}
              />
            </FormField>
          )}
          <FormField label={t("Editor view")}>
            <SelectInput
              value={listType}
              disabled={collection.singleton === true}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.views ??= {};
                nextCollection.views.list ??= {};
                nextCollection.views.list.type = value;
                if (value === "table") {
                  nextCollection.views.list.columns ??= [];
                  delete nextCollection.hierarchy;
                }
              })}
            >
              <option value="tree">{t("Hierarchy and preview")}</option>
              <option value="table">{t("Sortable table")}</option>
            </SelectInput>
          </FormField>
        </div>
      </section>

      <section className="configuration-card configuration-card--form">
        <div className="configuration-subheading">
          <div>
            <strong>{t("Storage")}</strong>
          </div>
        </div>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Content folder")}>
            <TextInput
              value={collection.folder}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.folder = value;
              })}
            />
          </FormField>
          <FormField label={t("Filename pattern")}>
            <TextInput
              value={collection.slug}
              disabled={collection.singleton === true}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.slug = value;
              })}
              placeholder="{{title}}-{{year}}-{{month}}"
            />
          </FormField>
        </div>
        <div className="configuration-inline-setting">
          <span>
            <strong>{t("Delete uploaded files with record")}</strong>
          </span>
          <Switch
            checked={collection.delete_files_with_record === true}
            label={t("Delete uploaded files with record")}
            onChange={(checked) => updateCollection((nextCollection) => {
              if (checked) nextCollection.delete_files_with_record = true;
              else delete nextCollection.delete_files_with_record;
            })}
          />
        </div>
      </section>

      {listType === "table" && (
        <>
          <TableColumnsEditor
            collection={collection}
            type={type}
            updateCollection={updateCollection}
          />
          <BuiltInQuickFiltersEditor
            collection={collection}
            collections={collections}
            type={type}
            updateCollection={updateCollection}
            onRequestDelete={onDeleteQuickFilter}
          />
        </>
      )}

      {listType === "tree" && (
        <section className="configuration-card">
          <div className="configuration-inline-setting">
            <span>
              <strong>{t("Nested collection items")}</strong>
            </span>
            <Switch
              checked={hierarchyEnabled}
              disabled={collection.singleton === true}
              label={t("Nested collection items")}
              onChange={(checked) => updateCollection((nextCollection) => {
                if (checked) {
                  const fieldKeys = Object.keys(
                    ownedNodeTypes[nextCollection.node_type]?.fields ?? {}
                  );
                  const idField =
                    generatedIdFieldName(
                      ownedNodeTypes[nextCollection.node_type]
                    ) || fieldKeys[0];
                  nextCollection.hierarchy = {
                    enabled: true,
                    ...(idField ? { id_field: idField } : {}),
                    parent_field:
                      nextCollection.hierarchy?.parent_field || "parent_id",
                    allowed_child_types:
                      nextCollection.hierarchy?.allowed_child_types ||
                      [nextCollection.node_type]
                  };
                } else {
                  delete nextCollection.hierarchy;
                }
              })}
            />
          </div>
          {hierarchyEnabled && (
            <div className="configuration-card__nested">
              <FormField label={t("Allowed child types")}>
                <MultiChoice
                  options={Object.entries(ownedNodeTypes).map(([key, nodeType]) => [
                    key,
                    t(nodeType.label || key)
                  ])}
                  value={collection.hierarchy?.allowed_child_types ?? []}
                  onChange={(value) => updateCollection((nextCollection) => {
                    nextCollection.hierarchy.allowed_child_types = value;
                  })}
                />
              </FormField>
            </div>
          )}
        </section>
      )}

      <AdvancedSection
        title={t("Advanced collection settings")}
      >
        <div className="configuration-entry-card__grid">
          <FormField label={t("Icon")} optional>
            <IconSelect
              value={collection.icon}
              includeDefault
              defaultIcon={Files}
              onChange={(value) => updateCollection((nextCollection) => {
                setOptional(nextCollection, "icon", value);
              })}
            />
          </FormField>
          <FormField label={t("File extension")}>
            <SelectInput
              value={collection.extension || "yml"}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.extension = value;
              })}
            >
              <option value="yml">.yml</option>
              <option value="yaml">.yaml</option>
            </SelectInput>
          </FormField>
          <FormField label={t("Title field")}>
            <SelectInput
              value={collection.identifier_field || ""}
              onChange={(value) => updateCollection((nextCollection) => {
                setOptional(nextCollection, "identifier_field", value);
              })}
            >
              <option value="">{t("Use title when available")}</option>
              {fields.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
            </SelectInput>
          </FormField>
          <FormField label={t("Record summary template")} optional>
            <TextInput
              value={collection.summary}
              placeholder="{{properties.title}}"
              onChange={(value) => updateCollection((nextCollection) => {
                setOptional(nextCollection, "summary", value);
              })}
            />
          </FormField>
        </div>
        {!collection.singleton && <FormField label={t("Allowed root types")}>
          <MultiChoice
            options={Object.entries(ownedNodeTypes).map(([key, nodeType]) => [
              key,
              t(nodeType.label || key)
            ])}
            value={collection.allowed_types ?? [collection.node_type]}
            onChange={(value) => updateConfig((next) => {
              setOptional(
                next.collections[collectionKey],
                "allowed_types",
                value.length ? value : undefined
              );
              reconcileReferenceFieldsForCollection(next, collectionKey);
            })}
          />
        </FormField>}
        {hierarchyEnabled && (
          <div className="configuration-entry-card__grid">
            <FormField label={t("Hierarchy ID field")}>
              <SelectInput
                value={collection.hierarchy?.id_field || ""}
                onChange={(value) => updateCollection((nextCollection) => {
                  setOptional(nextCollection.hierarchy, "id_field", value);
                })}
              >
                <option value="">{t("Use record ID")}</option>
                {fields.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
              </SelectInput>
            </FormField>
            <FormField label={t("Parent field")}>
              <TextInput
                value={collection.hierarchy?.parent_field}
                onChange={(value) => updateCollection((nextCollection) => {
                  nextCollection.hierarchy.parent_field = value;
                })}
              />
            </FormField>
          </div>
        )}
        <FormField label={t("Search fields")}>
          <MultiChoice
            options={viewFields}
            value={collection.views?.list?.search?.fields ?? []}
            onChange={(value) => updateCollection((nextCollection) => {
              nextCollection.views.list.search ??= {};
              nextCollection.views.list.search.fields = value;
            })}
          />
        </FormField>
        <div className="configuration-entry-card__grid">
          <FormField label={t("Default sort field")} optional>
            <SelectInput
              value={collection.views?.list?.sort?.field}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.views.list.sort ??= {};
                setOptional(nextCollection.views.list.sort, "field", value);
              })}
            >
              <option value="">{t("No default sort")}</option>
              {viewFields.map(([key, label]) => (
                <option key={key} value={key}>{t(label)}</option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label={t("Sort direction")}>
            <SelectInput
              value={collection.views?.list?.sort?.direction || "asc"}
              onChange={(value) => updateCollection((nextCollection) => {
                nextCollection.views.list.sort ??= {};
                nextCollection.views.list.sort.direction = value;
              })}
            >
              <option value="asc">{t("Ascending")}</option>
              <option value="desc">{t("Descending")}</option>
            </SelectInput>
          </FormField>
        </div>
        <div className="configuration-subheading">
          <div>
            <strong>{t("Reference card")}</strong>
          </div>
        </div>
        <div className="configuration-entry-card__grid">
          {["value", "image", "title"].map((name) => (
            <FormField key={name} label={t("{0} field", [labelFromKey(name)])} optional>
              <SelectInput
                value={collection.views?.reference?.[name]}
                onChange={(value) => updateCollection((nextCollection) => {
                  nextCollection.views.reference ??= {};
                  setOptional(nextCollection.views.reference, name, value);
                })}
              >
                <option value="">{t("Not configured")}</option>
                {viewFields.map(([key, label]) => (
                  <option key={key} value={key}>{t(label)}</option>
                ))}
              </SelectInput>
            </FormField>
          ))}
        </div>
        <FormField label={t("Reference description fields")} optional>
          <MultiChoice
            options={viewFields}
            value={
              Array.isArray(collection.views?.reference?.description)
                ? collection.views.reference.description
                : collection.views?.reference?.description
                  ? [collection.views.reference.description]
                  : []
            }
            onChange={(value) => updateCollection((nextCollection) => {
              nextCollection.views.reference ??= {};
              if (value.length) nextCollection.views.reference.description = value;
              else delete nextCollection.views.reference.description;
            })}
          />
        </FormField>
        <ReferenceSelectionsEditor
          collectionKey={collectionKey}
          collection={collection}
          type={type}
          updateConfig={updateConfig}
          updateCollection={updateCollection}
          onDeleteSelection={(selectionKey) => updateConfig((next) => {
            removePublishedReferenceSelection(
              next,
              collectionKey,
              selectionKey
            );
          })}
        />
      </AdvancedSection>
    </div>
  );
}

export default function ConfigurationEditor({
  config,
  onClose,
  onSave,
  deploymentControl = null
}) {
  const interfaceLanguage = useInterfaceLanguage();
  const [draft, setDraft] = useState(() => structuredClone(config));
  const [savedDraft, setSavedDraft] = useState(() => structuredClone(config));
  const [selection, setSelection] = useState({ section: "site", key: null });
  const [search, setSearch] = useState("");
  const [entryDialog, setEntryDialog] = useState(null);
  const [renameDialog, setRenameDialog] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [schemaOperations, setSchemaOperations] = useState(
    createSchemaOperations
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [authenticateConnector, setAuthenticateConnector] = useState("");
  const overlayRef = useRef(null);
  const trustedConnectorsRef = useRef(structuredClone(config.connectors ?? {}));
  const modalOpen = Boolean(entryDialog || renameDialog || confirmation);
  const dirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(savedDraft),
    [draft, savedDraft]
  );
  const collectionEntries = Object.entries(draft.collections ?? {});
  const typeEntries = Object.entries(draft.node_types ?? {});
  const display = (label) => editorLabel(draft.site, interfaceLanguage, label);
  const viewLabel = (collection) => collection.singleton
    ? t("Singleton")
    : collection.views?.list?.type === "table"
      ? t("Table view")
      : t("Tree view");
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const visibleCollections = collectionEntries.filter(([key, collection]) =>
    !normalizedSearch ||
    [key, collection.label, collection.label_singular, display(collection.label), viewLabel(collection)].some((value) =>
      String(value || "").toLocaleLowerCase().includes(normalizedSearch)
    )
  );
  const visibleTypes = typeEntries.filter(([key, type]) =>
    !normalizedSearch ||
    [key, type.label, display(type.label), type.kind, t(type.kind)].some((value) =>
      String(value || "").toLocaleLowerCase().includes(normalizedSearch)
    )
  );

  function update(change) {
    setDraft((current) => {
      const next = structuredClone(current);
      next.site ??= {};
      next.collections ??= {};
      next.node_types ??= {};
      change(next);
      reconcileMarkdownInternalLinks(next);
      reconcileSlotDefaultTemplates(next);
      return next;
    });
  }

  function updateCollection(key, change) {
    update((next) => change(next.collections[key]));
  }

  function updateType(key, change) {
    update((next) => {
      next.node_types[key].fields ??= {};
      change(next.node_types[key]);
      for (const [collectionKey, collection] of Object.entries(
        next.collections
      )) {
        if (collection.node_type !== key) continue;
        const invalidSelections = Object.entries(
          collection.views?.reference?.selections ?? {}
        )
          .filter(([, referenceSelection]) =>
            next.node_types[key].fields[
              referenceSelection.options?.field
            ]?.widget !== "image"
          )
          .map(([name]) => name);
        for (const selectionName of invalidSelections) {
          removePublishedReferenceSelection(
            next,
            collectionKey,
            selectionName
          );
        }
      }
    });
  }

  function requestClose() {
    if (!dirty) {
      onClose();
      return;
    }
    setConfirmation({
      title: t("Discard configuration changes?"),
      description: t("The Settings draft contains changes that have not been saved."),
      confirmLabel: "Discard changes",
      discard: true,
      danger: true,
      onConfirm: onClose
    });
  }

  async function saveDraft() {
    if (!dirty || saving || modalOpen) return false;
    setSaving(true);
    setError("");
    try {
      const saved = await onSave(draft, {
        authenticateConnector,
        schemaRenames: structuredClone(schemaOperations.schemaRenames)
      });
      setDraft(structuredClone(saved));
      setSavedDraft(structuredClone(saved));
      setSchemaOperations(createSchemaOperations());
      setAuthenticateConnector("");
      return true;
    } catch (saveError) {
      if (
        saveError.code === "MINICMS_CONNECTOR_AUTHENTICATION_REQUIRED" &&
        typeof saveError.connector === "string"
      ) {
        setAuthenticateConnector(saveError.connector);
      }
      setError(saveError.message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    const previousFocus = document.activeElement;
    overlayRef.current?.focus();
    return () => {
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    function handleKeyboard(event) {
      if (isSaveShortcut(event)) {
        event.preventDefault();
        void saveDraft();
        return;
      }
      if (event.defaultPrevented) return;
      if (event.key === "Tab") {
        const overlay = overlayRef.current;
        if (!overlay) return;
        const focusable = [...overlay.querySelectorAll(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [tabindex]:not([tabindex="-1"])'
        )].filter((element) =>
          !element.closest("[inert]") &&
          element.getAttribute("aria-hidden") !== "true" &&
          element.getClientRects().length > 0
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        } else if (!overlay.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (
        event.key !== "Escape" ||
        entryDialog ||
        renameDialog ||
        confirmation ||
        saving
      ) return;
      event.preventDefault();
      requestClose();
    }
    document.addEventListener("keydown", handleKeyboard);
    return () => document.removeEventListener("keydown", handleKeyboard);
  });

  function createEntry({ key, label, connector = "default", nodeType }) {
    const dialog = entryDialog;
    update((next) => {
      if (dialog.kind === "collection") {
        const fieldKeys = Object.keys(next.node_types[nodeType]?.fields ?? {});
        const identifierField = fieldKeys.includes("title")
          ? "title"
          : fieldKeys[0];
        next.collections[key] = {
          ...(connector !== "default"
            ? { connector, remote_collection: key }
            : {}),
          label,
          label_singular: label.replace(/s$/i, "") || label,
          icon: "files",
          folder: `content/${key}`,
          extension: "yml",
          slug: "{{title}}-{{year}}-{{month}}",
          ...(identifierField ? { identifier_field: identifierField } : {}),
          node_type: nodeType,
          allowed_types: nodeType ? [nodeType] : [],
          views: { list: { type: "tree" } }
        };
        setSelection({ section: "collections", key });
      } else if (dialog.kind === "type") {
        next.node_types[key] = createContentTypeDefinition({
          key,
          label,
          connector
        });
        setSelection({ section: "types", key });
      } else {
        const type = next.node_types[selection.key];
        if (dialog.kind === "field") {
          type.fields[key] = {
            label,
            widget: "string"
          };
          type.views ??= {};
          type.views.detail ??= {};
          type.views.detail.panels ??= {};
          if (!Object.keys(type.views.detail.panels).length) {
            type.views.detail.panels.inspector = {
              label: "Inspector",
              groups: {
                content: {
                  label: "Content",
                  fields: []
                }
              }
            };
          }
          const firstPanel = Object.values(type.views.detail.panels)[0];
          firstPanel.groups ??= {};
          if (!Object.keys(firstPanel.groups).length) {
            firstPanel.groups.content = { label: "Content", fields: [] };
          }
          const firstGroup = Object.values(firstPanel.groups)[0];
          firstGroup.fields ??= [];
          firstGroup.fields.push(key);
        } else if (dialog.kind === "slot") {
          type.slots ??= {};
          type.slots[key] = { label, allowed_types: [] };
        } else if (dialog.kind === "panel") {
          type.views ??= {};
          type.views.detail ??= {};
          type.views.detail.panels ??= {};
          type.views.detail.panels[key] = { label, groups: {} };
        } else if (dialog.kind === "group") {
          const panel = type.views.detail.panels[dialog.panelKey];
          panel.groups ??= {};
          panel.groups[key] = { label, fields: [] };
        }
      }
    });
    if (["collection", "type"].includes(dialog.kind)) {
      setSchemaOperations((current) =>
        markSchemaEntryFresh(
          current,
          dialog.kind === "collection" ? "collections" : "node_types",
          key
        )
      );
    }
    setEntryDialog(null);
  }

  function duplicateEntry(section, key) {
    setError("");
    try {
      const result = duplicateSchemaEntry(
        draft,
        schemaOperations,
        section,
        key
      );
      setDraft(result.config);
      setSchemaOperations(result.operations);
      setSelection({
        section: section === "collections" ? "collections" : "types",
        key: result.key
      });
    } catch (duplicateError) {
      setError(duplicateError.message);
    }
  }

  function renameEntry(nextKey) {
    if (!renameDialog) return;
    setError("");
    try {
      const result = renameSchemaEntry(
        draft,
        schemaOperations,
        renameDialog.section,
        renameDialog.key,
        nextKey
      );
      setDraft(result.config);
      setSchemaOperations(result.operations);
      setSelection({
        section:
          renameDialog.section === "collections" ? "collections" : "types",
        key: result.key
      });
      setRenameDialog(null);
    } catch (renameError) {
      setError(renameError.message);
    }
  }

  function entryDialogMapping() {
    if (!entryDialog) return {};
    if (entryDialog.kind === "collection") return draft.collections;
    if (entryDialog.kind === "type") return draft.node_types;
    const type = draft.node_types[selection.key];
    if (entryDialog.kind === "field") return type.fields;
    if (entryDialog.kind === "slot") return type.slots ?? {};
    if (entryDialog.kind === "panel") return type.views?.detail?.panels ?? {};
    if (entryDialog.kind === "group") {
      return type.views?.detail?.panels?.[entryDialog.panelKey]?.groups ?? {};
    }
    return {};
  }

  function requestDeleteType(typeKey) {
    if (typeEntries.length === 1) {
      setError(t("A project must keep at least one content type."));
      return;
    }
    const collectionUse = collectionEntries.find(
      ([, collection]) =>
        collection.node_type === typeKey ||
        collection.allowed_types?.includes(typeKey) ||
        collection.hierarchy?.allowed_child_types?.includes(typeKey)
    );
    const slotUse = typeEntries.find(([, type]) =>
      Object.values(type.slots ?? {}).some((slot) =>
        slot.allowed_types?.includes(typeKey)
      )
    );
    if (collectionUse || slotUse) {
      setError(
        t("“{0}” is still used by {1}. Remove that connection first.", [draft.node_types[typeKey].label || typeKey, collectionUse
            ? `the ${collectionUse[1].label || collectionUse[0]} collection`
            : `the ${slotUse[1].label || slotUse[0]} content type`])
      );
      return;
    }
    setConfirmation({
      title: t("Delete {0}?", [draft.node_types[typeKey].label || typeKey]),
      description: t("This removes the type definition. Existing content records are not changed."),
      confirmLabel: "Delete content type",
      danger: true,
      onConfirm: () => {
        update((next) => {
          delete next.node_types[typeKey];
        });
        setSchemaOperations((current) =>
          deleteSchemaEntryOperation(current, "node_types", typeKey)
        );
        setSelection({ section: "types", key: Object.keys(draft.node_types).find((key) => key !== typeKey) || null });
      }
    });
  }

  function requestDeleteCollection(collectionKey) {
    if (collectionEntries.length === 1) {
      setError(t("A project must keep at least one collection."));
      return;
    }
    const referenceUse = typeEntries.find(([, type]) =>
      Object.values(type.fields ?? {}).some(
        (field) =>
          (["reference", "tags"].includes(field.widget) &&
            field.collection === collectionKey) ||
          (field.widget === "markdown" &&
            field.blocknote?.inline_reference?.collection === collectionKey)
      )
    );
    const internalLinkUse = typeEntries.find(([, type]) =>
      Object.values(type.fields ?? {}).some(
        (field) =>
          (field.widget === "markdown" &&
            field.blocknote?.internal_links?.collections?.includes(collectionKey)) ||
          (field.widget === "url" &&
            field.internal_links?.collections?.includes(collectionKey))
      )
    );
    const referenceSetUse = Object.entries(
      draft.site?.reference_sets ?? {}
    ).find(([, referenceSet]) =>
      referenceSet.collections?.includes(collectionKey)
    );
    if (referenceUse || internalLinkUse || referenceSetUse) {
      setError(
        referenceUse
          ? t("This collection is used by {0}. Remove that relation field first.", [referenceUse[1].label || referenceUse[0]])
          : internalLinkUse
            ? t("This collection is available for internal links in {0}. Remove that connection first.", [internalLinkUse[1].label || internalLinkUse[0]])
          : t("This collection is used by the {0} reference set. Remove that connection first.", [referenceSetUse[1].label || referenceSetUse[0]])
      );
      return;
    }
    setConfirmation({
      title: t("Delete {0}?", [draft.collections[collectionKey].label || collectionKey]),
      description: t("This removes only the collection configuration. Content files are not deleted."),
      confirmLabel: "Delete collection",
      danger: true,
      onConfirm: () => {
        update((next) => {
          delete next.collections[collectionKey];
        });
        setSchemaOperations((current) =>
          deleteSchemaEntryOperation(current, "collections", collectionKey)
        );
        setSelection({
          section: "collections",
          key: Object.keys(draft.collections).find((key) => key !== collectionKey) || null
        });
      }
    });
  }

  function requestDeleteField(fieldKey) {
    const typeKey = selection.key;
    const field = draft.node_types[typeKey].fields[fieldKey];
    setConfirmation({
      title: t("Delete {0}?", [field.label || fieldKey]),
      description:
        t("The field is also removed from inspector groups and collection lists. Saved quick filters that use it are retained and disabled until repaired."),
      confirmLabel: "Delete field",
      danger: true,
      onConfirm: () => update((next) => {
        const type = next.node_types[typeKey];
        delete type.fields[fieldKey];
        for (const panel of Object.values(type.views?.detail?.panels ?? {})) {
          for (const group of Object.values(panel.groups ?? {})) {
            group.fields = (group.fields ?? []).filter((reference) =>
              (typeof reference === "string" ? reference : reference.field) !== fieldKey
            );
          }
        }
        for (const candidateField of Object.values(type.fields ?? {})) {
          if (candidateField.visible_when?.field === fieldKey) {
            delete candidateField.visible_when;
          }
          if (candidateField.widget === "slug") {
            candidateField.template = withoutSlugTemplateField(
              candidateField.template,
              fieldKey
            );
            if (!slugWidgetTemplateFieldNames(candidateField.template).length) {
              const fallback = Object.entries(type.fields ?? {}).find(
                ([, fallbackField]) =>
                  fallbackField !== candidateField &&
                  SLUG_TEMPLATE_WIDGETS.has(fallbackField.widget)
              )?.[0];
              candidateField.template = fallback ? `{{${fallback}}}` : "";
            }
          }
        }
        for (const [collectionKey, collection] of Object.entries(
          next.collections
        )) {
          if (collection.node_type !== typeKey) continue;
          if (collection.identifier_field === fieldKey) {
            delete collection.identifier_field;
          }
          if (collection.hierarchy?.id_field === fieldKey) {
            delete collection.hierarchy.id_field;
          }
          const list = collection.views?.list;
          if (list?.columns) {
            list.columns = list.columns.filter((column) =>
              (typeof column === "string" ? column : column.field) !== fieldKey
            );
          }
          if (list?.search?.fields) {
            list.search.fields = list.search.fields.filter((name) => name !== fieldKey);
          }
          if (list?.sort?.field === fieldKey) delete list.sort.field;
          for (const name of ["value", "image", "title"]) {
            if (collection.views?.reference?.[name] === fieldKey) {
              delete collection.views.reference[name];
            }
          }
          const descriptions = collection.views?.reference?.description;
          if (Array.isArray(descriptions)) {
            collection.views.reference.description = descriptions.filter(
              (name) => name !== fieldKey
            );
            if (!collection.views.reference.description.length) {
              delete collection.views.reference.description;
            }
          } else if (descriptions === fieldKey) {
            delete collection.views.reference.description;
          }
          const selectionNames = Object.entries(
            collection.views?.reference?.selections ?? {}
          )
            .filter(([, referenceSelection]) =>
              referenceSelection.options?.field === fieldKey
            )
            .map(([name]) => name);
          for (const selectionName of selectionNames) {
            removePublishedReferenceSelection(
              next,
              collectionKey,
              selectionName
            );
          }
        }
        for (const candidateType of Object.values(next.node_types)) {
          for (const candidateField of Object.values(candidateType.fields ?? {})) {
            if (
              candidateField.widget === "reference" &&
              next.collections[candidateField.collection]?.node_type === typeKey &&
              candidateField.value_field === fieldKey
            ) {
              delete candidateField.value_field;
            }
            if (
              candidateField.widget === "markdown" &&
              next.collections[
                candidateField.blocknote?.inline_reference?.collection
              ]?.node_type === typeKey &&
              candidateField.blocknote.inline_reference.preview_field === fieldKey
            ) {
              delete candidateField.blocknote.inline_reference.preview_field;
            }
          }
        }
      })
    });
  }

  const selectedCollection =
    selection.section === "collections"
      ? draft.collections?.[selection.key]
      : null;
  const selectedType =
    selection.section === "types"
      ? draft.node_types?.[selection.key]
      : null;
  const creationConnectors = Object.entries(trustedConnectorsRef.current)
    .filter(
      ([key, connector]) =>
        !["default", "development"].includes(key) &&
        JSON.stringify(connector) === JSON.stringify(draft.connectors?.[key])
    )
    .map(([key]) => [key, labelFromKey(key)]);
  const creationContentTypes = Object.entries(draft.node_types ?? {}).map(
    ([value, type]) => ({
      value,
      label: display(type.label || labelFromKey(value)),
      connector: type.connector || "default"
    })
  );

  return (
    <div
      ref={overlayRef}
      className="configuration-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="configuration-settings-title"
      tabIndex="-1"
    >
      <header className="configuration-overlay__topbar">
        <span className="configuration-overlay__title">
          <span aria-hidden="true"><Settings2 size={17} /></span>
          <span>
            <strong id="configuration-settings-title">{t("Settings")}</strong>
          </span>
        </span>
        <span
          className={cx("save-state", dirty && "save-state--dirty")}
          role="status"
          aria-live="polite"
        >
          <i aria-hidden="true" />
          {dirty ? t("Unsaved configuration") : t("Configuration saved")}
        </span>
        <div className="save-actions">
          <button
            type="button"
            className="button button--save"
            aria-keyshortcuts="Control+S Meta+S"
            title={t("{0} (Command/Ctrl+S)", [authenticateConnector ? t("Sign in and save") : t("Save settings")])}
            disabled={!dirty || saving}
            onClick={saveDraft}
          >
            {saving ? <Spinner small /> : <Save size={14} />}
            {saving
              ? authenticateConnector
                ? t("Signing in and saving")
                : t("Saving")
              : authenticateConnector
                ? t("Sign in and save")
                : t("Save settings")}
          </button>
          {deploymentControl && (
            <DeploymentControl
              active={deploymentControl.active}
              onChange={deploymentControl.onChange}
            />
          )}
        </div>
        <button
          type="button"
          className="configuration-overlay__close"
          title={t("Close Settings")}
          aria-label={t("Close Settings")}
          onClick={requestClose}
          disabled={saving}
        >
          <X size={18} />
        </button>
      </header>

      <div className="configuration-overlay__workspace">
        <aside className="configuration-navigation">
          <div className="configuration-navigation__search">
            <Search size={14} aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t("Filter settings")}
              placeholder={t("Filter…")}
            />
            {search && (
              <button
                type="button"
                aria-label={t("Clear filter")}
                onClick={() => setSearch("")}
              >
                <X size={12} />
              </button>
            )}
          </div>
          <nav aria-label={t("Project settings")}>
            <button
              type="button"
              className={cx(selection.section === "site" && "is-active")}
              aria-current={selection.section === "site" ? "page" : undefined}
              onClick={() => setSelection({ section: "site", key: null })}
            >
              <Settings2 size={15} aria-hidden="true" />
              <span><strong>{t("Project")}</strong></span>
            </button>
          </nav>
          <div className="configuration-navigation__group">
            <div className="configuration-navigation__heading">
              <span>{t("Collections") + " "}<small>{collectionEntries.length}</small></span>
              <button
                type="button"
                title={t("Add collection")}
                aria-label={t("Add collection")}
                onClick={() => setEntryDialog({ kind: "collection" })}
              >
                <Plus size={14} />
              </button>
            </div>
            <nav aria-label={t("Collections")}>
              {visibleCollections.map(([key, collection]) => (
                <button
                  type="button"
                  key={key}
                  className={cx(
                    selection.section === "collections" &&
                    selection.key === key &&
                    "is-active"
                  )}
                  aria-current={
                    selection.section === "collections" && selection.key === key
                      ? "page"
                      : undefined
                  }
                  onClick={() => setSelection({ section: "collections", key })}
                >
                  <Database size={15} aria-hidden="true" />
                  <span>
                    <strong>{display(collection.label || labelFromKey(key))}</strong>
                    <small>{viewLabel(collection)}</small>
                  </span>
                </button>
              ))}
            </nav>
          </div>
          <div className="configuration-navigation__group">
            <div className="configuration-navigation__heading">
              <span>{t("Content types") + " "}<small>{typeEntries.length}</small></span>
              <button
                type="button"
                title={t("Add content type")}
                aria-label={t("Add content type")}
                onClick={() => setEntryDialog({ kind: "type" })}
              >
                <Plus size={14} />
              </button>
            </div>
            <nav aria-label={t("Content types")}>
              {visibleTypes.map(([key, type]) => (
                <button
                  type="button"
                  key={key}
                  className={cx(
                    selection.section === "types" &&
                    selection.key === key &&
                    "is-active"
                  )}
                  aria-current={
                    selection.section === "types" && selection.key === key
                      ? "page"
                      : undefined
                  }
                  onClick={() => setSelection({ section: "types", key })}
                >
                  <Layers3 size={15} aria-hidden="true" />
                  <span>
                    <strong>{display(type.label || labelFromKey(key))}</strong>
                    <small>{Object.keys(type.fields ?? {}).length}{" " + t("fields")}</small>
                  </span>
                </button>
              ))}
            </nav>
          </div>
        </aside>

        <main className="configuration-overlay__content">
          {selection.section === "site" && (
            <SiteEditor
              site={draft.site ?? {}}
              connectors={draft.connectors ?? {}}
              collections={draft.collections ?? {}}
              onDeleteReferenceSet={(setKey, referenceSet) => {
                setConfirmation({
                  title: t("Delete {0}?", [referenceSet.label || labelFromKey(setKey)]),
                  description:
                    t("This clears its Markdown field bindings. Existing content values are not rewritten and must be removed or reassigned separately."),
                  confirmLabel: "Delete reference set",
                  danger: true,
                  onConfirm: () => update((next) => {
                    removeReferenceSet(next, setKey);
                  })
                });
              }}
              connectorUse={[
                ...Object.values(draft.collections ?? {}),
                ...Object.values(draft.node_types ?? {})
              ].flatMap((definition) =>
                typeof definition.connector === "string"
                  ? [definition.connector]
                  : []
              )}
              update={update}
            />
          )}
          {selectedCollection && (
            <CollectionEditor
              collectionKey={selection.key}
              collection={selectedCollection}
              heading={display(selectedCollection.label || labelFromKey(selection.key))}
              collections={draft.collections}
              nodeTypes={draft.node_types}
              updateConfig={update}
              updateCollection={(change) => updateCollection(selection.key, change)}
              onDeleteQuickFilter={(filterKey, filter) => {
                const label = filter.label || labelFromKey(filterKey);
                setConfirmation({
                  title: t("Delete “{0}”?", [label]),
                  description:
                    t("This removes the built-in quick filter from the configuration. User-created quick filters are not changed."),
                  confirmLabel: "Delete quick filter",
                  danger: true,
                  onConfirm: () => updateCollection(selection.key, (nextCollection) => {
                    const quickFilters = nextCollection.views?.list?.quick_filters;
                    if (!quickFilters?.built_in) return;
                    delete quickFilters.built_in[filterKey];
                    if (!Object.keys(quickFilters.built_in).length) {
                      delete quickFilters.built_in;
                    }
                    if (!Object.keys(quickFilters).length) {
                      delete nextCollection.views.list.quick_filters;
                    }
                  })
                });
              }}
              onMove={(direction) => update((next) => {
                next.collections = moveMappingEntry(next.collections, selection.key, direction);
              })}
              onRename={() => setRenameDialog({
                section: "collections",
                key: selection.key
              })}
              onDuplicate={() =>
                duplicateEntry("collections", selection.key)
              }
              onDelete={() => requestDeleteCollection(selection.key)}
            />
          )}
          {selectedType && (
            <TypeEditor
              typeKey={selection.key}
              type={selectedType}
              heading={display(selectedType.label || labelFromKey(selection.key))}
              nodeTypes={draft.node_types}
              collections={draft.collections}
              referenceSets={draft.site?.reference_sets ?? {}}
              updateType={(change) => updateType(selection.key, change)}
              onMoveType={(direction) => update((next) => {
                next.node_types = moveMappingEntry(next.node_types, selection.key, direction);
              })}
              onRenameType={() => setRenameDialog({
                section: "node_types",
                key: selection.key
              })}
              onDuplicateType={() =>
                duplicateEntry("node_types", selection.key)
              }
              onDeleteType={() => requestDeleteType(selection.key)}
              onAdd={(dialog) => {
                if (dialog.kind === "delete-field") {
                  requestDeleteField(dialog.fieldKey);
                } else {
                  setEntryDialog(dialog);
                }
              }}
            />
          )}
          {(
            (selection.section === "collections" && !selectedCollection) ||
            (selection.section === "types" && !selectedType)
          ) && (
            <div className="configuration-empty-selection">
              <FileText size={22} aria-hidden="true" />
              <strong>{t("Choose an item")}</strong>
            </div>
          )}
        </main>
      </div>

      {error && (
        <div
          className="error-banner configuration-error-banner"
          role="alert"
          aria-live="assertive"
        >
          <CircleAlert size={15} aria-hidden="true" />
          <span>{t(error)}</span>
          <button
            type="button"
            aria-label={t("Dismiss error")}
            onClick={() => setError("")}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {entryDialog && (
        <AddEntryDialog
          title={
            entryDialog.kind === "collection"
              ? t("Add collection")
              : entryDialog.kind === "type"
                ? t("Add content type")
                : entryDialog.kind === "field"
                  ? t("Add field")
                  : entryDialog.kind === "slot"
                    ? t("Add content area")
                    : entryDialog.kind === "panel"
                      ? t("Add inspector panel")
                      : t("Add inspector group")
          }
          existing={entryDialogMapping()}
          reserved={
            entryDialog.kind === "collection"
              ? schemaOperations.retiredEntries.collections
              : entryDialog.kind === "type"
                ? schemaOperations.retiredEntries.node_types
                : {}
          }
          connectorOptions={
            ["collection", "type"].includes(entryDialog.kind)
              ? creationConnectors
              : []
          }
          contentTypeOptions={
            entryDialog.kind === "collection"
              ? creationContentTypes
              : null
          }
          onCancel={() => setEntryDialog(null)}
          onCreate={createEntry}
        />
      )}
      {renameDialog && (
        <RenameEntryDialog
          config={draft}
          operations={schemaOperations}
          section={renameDialog.section}
          currentKey={renameDialog.key}
          onCancel={() => setRenameDialog(null)}
          onRename={renameEntry}
        />
      )}
      {confirmation && (
        <ConfirmationDialog
          {...confirmation}
          onCancel={() => setConfirmation(null)}
        />
      )}
    </div>
  );
}
