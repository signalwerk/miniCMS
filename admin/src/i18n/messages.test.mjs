import assert from "node:assert/strict";
import test from "node:test";
import { validateSourceConfig } from "../../../core/content.js";
import german from "./de.json" with { type: "json" };
import { localizeEditorSchema } from "./schema.js";
import {
  getInterfaceLanguage,
  initializeLanguage,
  setInterfaceLanguage,
  t
} from "./messages.js";

test("startup uses English and the editor uses the configured interface language", () => {
  const root = {};
  initializeLanguage(root);
  assert.equal(root.lang, "en");

  setInterfaceLanguage("de");
  assert.equal(getInterfaceLanguage(), "de");
  assert.equal(root.lang, "de");
  assert.equal(t("Save"), "Speichern");
  assert.equal(t("{0} saved", ["Studio"]), "Studio gespeichert");
  assert.equal(t("Project-defined label"), "Project-defined label");

  setInterfaceLanguage("en");
  assert.equal(root.lang, "en");
  assert.equal(t("Save"), "Save");

  setInterfaceLanguage("de");
  setInterfaceLanguage(undefined);
  assert.equal(getInterfaceLanguage(), "en");
  assert.equal(root.lang, "en");
});

test("the admin language setting is independent of the website locale", () => {
  const config = {
    connectors: { default: { name: "api", authentication: "password" } },
    site: { locale: "de-CH", admin_locale: "en", admin_labels: { de: { Notes: "Notizen" } } },
    node_types: {
      note: { kind: "document", fields: { title: { widget: "string" } } }
    },
    collections: { notes: { folder: "content/notes", node_type: "note" } }
  };
  assert.deepEqual(validateSourceConfig(config).site, config.site);
  assert.throws(() => validateSourceConfig({ ...config, site: { admin_locale: "fr" } }), /site\.admin_locale/);
  assert.throws(
    () => validateSourceConfig({ ...config, site: { admin_labels: { de: { Notes: false } } } }),
    /site\.admin_labels/
  );
});

test("translations preserve interpolation placeholders", () => {
  const placeholders = (message) => (message.match(/\{\d+\}/g) ?? []).sort();
  for (const [source, translation] of Object.entries(german)) {
    assert.deepEqual(placeholders(translation), placeholders(source), source);
  }
});

test("German schema labels are displayed without changing stored values or paths", () => {
  const source = {
    site: { locale: "en", admin_labels: { de: { Portfolio: "Projekte", "Custom help": "Eigener Hinweis" } } },
    collections: {
      images: {
        label: "Images",
        label_singular: "Image",
        views: {
          list: { columns: [{ field: "title", label: "Title" }] },
          reference: {
            selections: {
              crop: { label: "Crop region", options: { field: "file", label: "label" } }
            }
          }
        }
      }
    },
    node_types: {
      page: {
        label: "Portfolio",
        fields: {
          layout: {
            label: "Page layout",
            hint: "Custom help",
            options: [{ value: "wide", label: "Wide" }, "Default"],
            default: "wide"
          }
        },
        slots: {
          content: { label: "Page content", default: [{ type: "text", properties: { title: "Page" } }] }
        },
        views: {
          detail: {
            panels: {
              inspector: {
                label: "Inspector",
                groups: {
                  navigation: { label: "Navigation & visibility", fields: ["layout", { field: "slug", label: "URL segment" }] }
                }
              }
            }
          }
        }
      }
    }
  };
  const original = structuredClone(source);
  const german = localizeEditorSchema(source, "de");
  assert.equal(german.site.locale, "en");
  assert.equal(german.collections.images.label, "Bilder");
  assert.equal(german.collections.images.label_singular, "Bild");
  assert.deepEqual(german.collections.images.views.list.columns, [{ field: "title", label: "Titel" }]);
  assert.deepEqual(german.collections.images.views.reference.selections.crop, {
    label: "Bildausschnitt", options: { field: "file", label: "label" }
  });
  const page = german.node_types.page;
  assert.equal(page.label, "Projekte");
  assert.deepEqual(page.fields.layout, {
    label: "Seitenlayout",
    hint: "Eigener Hinweis",
    options: [{ value: "wide", label: "Breit" }, { value: "Default", label: "Standard" }],
    default: "wide"
  });
  assert.equal(page.slots.content.label, "Seiteninhalt");
  assert.equal(page.slots.content.default[0].properties.title, "Page");
  const panel = page.views.detail.panels.inspector;
  assert.equal(panel.label, "Inspektor");
  assert.deepEqual(panel.groups.navigation, {
    label: "Navigation und Sichtbarkeit",
    fields: ["layout", { field: "slug", label: "URL-Segment" }]
  });
  assert.equal(localizeEditorSchema(source, "en"), source);
  assert.deepEqual(source, original);
});
