import { Github, LogIn } from "lucide-react";
import { useState } from "react";
import { useAdapterContext } from "../../adapters/AdapterContext.jsx";
import { requiresAdapterLogin } from "../../model/auth.js";
import { Spinner } from "../Common/Common.jsx";
import "./AuthenticationGate.scss";

function AuthenticationGate({ children }) {
  const { adapter, session, login } = useAdapterContext();
  const [authenticating, setAuthenticating] = useState(false);
  const [error, setError] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  if (!requiresAdapterLogin(adapter, session)) return children;

  const passwordLogin = session.provider === "password";

  async function signIn(event) {
    event?.preventDefault();
    if (authenticating) return;
    setAuthenticating(true);
    setError("");
    try {
      await login(passwordLogin ? { username, password } : undefined);
    } catch (loginError) {
      setError(loginError.message);
    } finally {
      setPassword("");
      setAuthenticating(false);
    }
  }

  return (
    <main className="authentication-gate">
      <form className="authentication-gate__form" onSubmit={signIn} aria-label="Sign in">
      {passwordLogin && <>
        <h1>Sign in to miniCMS</h1>
        <label htmlFor="minicms-username">Username</label>
        <input id="minicms-username" name="username" autoComplete="username"
          autoCapitalize="none" spellCheck={false} required maxLength={64}
          value={username} onChange={(event) => setUsername(event.target.value)} disabled={authenticating} />
        <label htmlFor="minicms-password">Password</label>
        <input id="minicms-password" name="password" type="password" autoComplete="current-password"
          required maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} disabled={authenticating} />
      </>}
      <button
        type="submit"
        className="authentication-gate__button"
        disabled={authenticating}
      >
        {authenticating ? <Spinner small /> : passwordLogin ? <LogIn size={17} /> : <Github size={17} />}
        <span>{authenticating ? "Signing in…" : passwordLogin ? "Sign in" : "Sign in with GitHub"}</span>
      </button>
      {error && (
        <p className="authentication-gate__error" role="alert">
          {error}
        </p>
      )}
      </form>
    </main>
  );
}

export { AuthenticationGate };
