import { useSyncExternalStore } from "react";
import { INTERFACE_LANGUAGES } from "../../../core/interface-language.js";
import { getInterfaceLanguage, subscribeLanguage } from "./messages.js";

function useInterfaceLanguage() {
  return useSyncExternalStore(subscribeLanguage, getInterfaceLanguage);
}

function LanguageOptions() {
  return Object.entries(INTERFACE_LANGUAGES).map(([language, label]) => (
    <option key={language} value={language} lang={language}>{label}</option>
  ));
}

export { LanguageOptions, useInterfaceLanguage };
