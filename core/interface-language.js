const INTERFACE_LANGUAGES = Object.freeze({ en: "English", de: "Deutsch" });

function isInterfaceLanguage(value) {
  return typeof value === "string" && Object.hasOwn(INTERFACE_LANGUAGES, value);
}

export { INTERFACE_LANGUAGES, isInterfaceLanguage };
