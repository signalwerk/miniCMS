import { t } from "../../i18n/messages.js";
import { LanguageSelect, useInterfaceLanguage } from "../../i18n/LanguageSelect.jsx";
import { Github, LockKeyhole } from "lucide-react";
import { useState } from "react";
import { useAdapterContext } from "../../adapters/AdapterContext.jsx";
import { requiresAdapterLogin } from "../../model/auth.js";
import { Spinner } from "../Common/Common.jsx";
import "./AuthenticationGate.scss";

function AuthenticationGate({ children }) {
  useInterfaceLanguage();
  const { adapter, session, login } = useAdapterContext();
  const [authenticating, setAuthenticating] = useState(false);
  const [error, setError] = useState("");
  const passwordLogin = session.provider === "password";

  if (!requiresAdapterLogin(adapter, session)) return children;

  async function signIn(event) {
    event.preventDefault();
    if (authenticating) return;
    const form = new FormData(event.currentTarget);
    if (passwordLogin) event.currentTarget.elements.namedItem("password").value = "";
    setAuthenticating(true);
    setError("");
    try {
      await login(passwordLogin ? {
        username: form.get("username"),
        password: form.get("password")
      } : undefined);
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setAuthenticating(false);
    }
  }

  return (
    <main className="authentication-gate">
      <form className="authentication-gate__form" onSubmit={signIn}>
        <LanguageSelect />
        {passwordLogin && <>
          <label>{t("Username")}<input name="username" autoComplete="username" required /></label>
          <label>{t("Password")}<input name="password" type="password" autoComplete="current-password" required /></label>
        </>}
        <button type="submit" className="authentication-gate__button" disabled={authenticating}>
          {authenticating ? <Spinner small /> : passwordLogin ? <LockKeyhole size={17} /> : <Github size={17} />}
          <span>{authenticating ? t("Signing in…") : passwordLogin ? t("Sign in") : t("Sign in with GitHub")}</span>
        </button>
        {error && <p className="authentication-gate__error" role="alert">{t(error)}</p>}
      </form>
    </main>
  );
}

export { AuthenticationGate };
