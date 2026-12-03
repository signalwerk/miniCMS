import { translateMessage } from "./messages.js";

function editorLabel(site, language, message) {
  const overrides = site?.admin_labels?.[language];
  return overrides && Object.hasOwn(overrides, message)
    ? overrides[message]
    : translateMessage(language, message);
}

function mapDefinitions(definitions, present) {
  return Object.fromEntries(
    Object.entries(definitions).map(([key, definition]) => [key, present(definition)])
  );
}

/** Present schema labels in the editor while retaining the source for writes. */
function localizeEditorSchema(config, language) {
  if (!config) return config;
  const overrides = config.site?.admin_labels?.[language];
  if (language === "en" && !overrides) return config;

  function localize(entry) {
    if (!entry || typeof entry !== "object") return entry;
    const localized = { ...entry };
    for (const key of ["label", "label_singular", "description", "hint", "placeholder"]) {
      const message = entry[key];
      if (typeof message !== "string") continue;
      localized[key] = editorLabel(config.site, language, message);
    }
    return localized;
  }

  function localizeField(field) {
    return {
      ...localize(field),
      ...(Array.isArray(field.options) && {
        options: field.options.map((option) => {
          if (typeof option !== "string") return localize(option);
          const label = editorLabel(config.site, language, option);
          return label === option ? option : { value: option, label };
        })
      })
    };
  }

  function localizePanel(panel) {
    return {
      ...localize(panel),
      ...(panel.groups && {
        groups: mapDefinitions(panel.groups, (group) => ({
          ...localize(group),
          ...(group.fields && { fields: group.fields.map(localize) })
        }))
      })
    };
  }

  function localizeType(type) {
    const panels = type.views?.detail?.panels;
    return {
      ...localize(type),
      ...(type.fields && { fields: mapDefinitions(type.fields, localizeField) }),
      ...(type.slots && { slots: mapDefinitions(type.slots, localize) }),
      ...(panels && {
        views: {
          ...type.views,
          detail: { ...type.views.detail, panels: mapDefinitions(panels, localizePanel) }
        }
      })
    };
  }

  function localizeCollection(collection) {
    const { list, reference } = collection.views ?? {};
    return {
      ...localize(collection),
      ...(collection.views && {
        views: {
          ...collection.views,
          ...(list && {
            list: {
              ...localize(list),
              ...(list.columns && { columns: list.columns.map(localize) })
            }
          }),
          ...(reference && {
            reference: {
              ...localize(reference),
              ...(reference.selections && {
                selections: mapDefinitions(reference.selections, localize)
              })
            }
          })
        }
      })
    };
  }

  return {
    ...config,
    node_types: mapDefinitions(config.node_types ?? {}, localizeType),
    collections: mapDefinitions(config.collections ?? {}, localizeCollection)
  };
}

export { editorLabel, localizeEditorSchema };
