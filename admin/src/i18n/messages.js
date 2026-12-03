import { isInterfaceLanguage } from "../../../core/interface-language.js";
import german from "./de.json" with { type: "json" };

const catalogs = { de: german };
const listeners = new Set();
let storageKey;
let languageRoot;
let defaultLanguage = "en";
let state = Object.freeze({ language: "en", preference: "" });

function update(preference) {
  const language = preference || defaultLanguage;
  if (languageRoot) languageRoot.lang = language;
  if (state.language === language && state.preference === preference) return;
  state = Object.freeze({ language, preference });
  for (const listener of listeners) listener();
}

function initializeLanguage(root, projectUrl, language) {
  languageRoot = root;
  storageKey = "minicms:interface-language:" + projectUrl;
  defaultLanguage = isInterfaceLanguage(language) ? language : "en";
  let stored;
  try { stored = globalThis.localStorage?.getItem(storageKey); } catch {}
  update(isInterfaceLanguage(stored) ? stored : "");
}

function setDefaultLanguage(language) {
  defaultLanguage = isInterfaceLanguage(language) ? language : "en";
  update(state.preference);
}

function setLanguagePreference(language) {
  const preference = isInterfaceLanguage(language) ? language : "";
  try {
    if (preference) globalThis.localStorage?.setItem(storageKey, preference);
    else globalThis.localStorage?.removeItem(storageKey);
  } catch {}
  update(preference);
}

function subscribeLanguage(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function languageState() {
  return state;
}

function translateMessage(language, message, values = []) {
  if (typeof message !== "string") return message;
  const catalog = catalogs[language];
  const localized = catalog && Object.hasOwn(catalog, message)
    ? catalog[message]
    : message;
  return values.length ? localized.replace(/\{(\d+)\}/g, (token, index) => values[index] ?? token) : localized;
}

function t(message, values) {
  return translateMessage(state.language, message, values);
}

function sentenceLabel(label) {
  return state.language === "en" ? label.toLocaleLowerCase("en") : label;
}

export {
  initializeLanguage,
  languageState,
  sentenceLabel,
  setDefaultLanguage,
  setLanguagePreference,
  subscribeLanguage,
  t,
  translateMessage
};
