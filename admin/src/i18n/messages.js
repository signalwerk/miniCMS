import { isInterfaceLanguage } from "../../../core/interface-language.js";
import german from "./de.json" with { type: "json" };

const catalogs = { de: german };
const listeners = new Set();
let languageRoot;
let interfaceLanguage = "en";

function initializeLanguage(root) {
  languageRoot = root;
  setInterfaceLanguage("en");
}

function setInterfaceLanguage(value) {
  const language = isInterfaceLanguage(value) ? value : "en";
  if (languageRoot) languageRoot.lang = language;
  if (interfaceLanguage === language) return;
  interfaceLanguage = language;
  for (const listener of listeners) listener();
}

function subscribeLanguage(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getInterfaceLanguage() {
  return interfaceLanguage;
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
  return translateMessage(interfaceLanguage, message, values);
}

function sentenceLabel(label) {
  return interfaceLanguage === "en" ? label.toLocaleLowerCase("en") : label;
}

export {
  getInterfaceLanguage,
  initializeLanguage,
  sentenceLabel,
  setInterfaceLanguage,
  subscribeLanguage,
  t,
  translateMessage
};
