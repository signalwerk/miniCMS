import { useSyncExternalStore } from "react";
import { INTERFACE_LANGUAGES } from "../../../core/interface-language.js";
import { languageState, setLanguagePreference, subscribeLanguage, t } from "./messages.js";
import "./LanguageSelect.scss";

function useInterfaceLanguage() {
  return useSyncExternalStore(subscribeLanguage, languageState).language;
}

function LanguageOptions() {
  return Object.entries(INTERFACE_LANGUAGES).map(([language, label]) => (
    <option key={language} value={language} lang={language}>{label}</option>
  ));
}

function LanguageSelect() {
  const { preference } = useSyncExternalStore(subscribeLanguage, languageState);
  return (
    <select
      className="interface-language"
      aria-label={t("Interface language")}
      value={preference}
      onChange={(event) => setLanguagePreference(event.target.value)}
    >
      <option value="">{t("Project default")}</option>
      <LanguageOptions />
    </select>
  );
}

export { LanguageOptions, LanguageSelect, useInterfaceLanguage };
