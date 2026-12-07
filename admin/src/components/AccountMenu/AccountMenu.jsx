import { HardDrive, LogOut } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useAdapterContext } from "../../adapters/AdapterContext.jsx";
import { t } from "../../i18n/messages.js";
import "./AccountMenu.scss";

function AccountMenu({ onError }) {
  const { session, logout } = useAdapterContext();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const signOutRef = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    signOutRef.current?.focus();

    function handlePointerDown(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [open]);

  if (!session.authenticationRequired) {
    const label = t(session.label);
    return (
      <div className="account-menu__local" title={label}>
        <HardDrive size={15} aria-hidden="true" />
        <span>{label}</span>
      </div>
    );
  }

  const name = session.login?.trim() || session.label?.trim() || t("Account");
  const [initial] = name;

  function closeMenu() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  async function signOut() {
    if (signingOut) return;
    closeMenu();
    setSigningOut(true);
    onError("");
    try {
      await logout();
    } catch (error) {
      onError(error.message);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div
      ref={rootRef}
      className="account-menu"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          closeMenu();
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="account-menu__trigger"
        title={name}
        aria-label={t("Account for {0}", [name])}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-disabled={signingOut}
        onClick={() => {
          if (signingOut) return;
          if (open) closeMenu();
          else setOpen(true);
        }}
        onKeyDown={(event) => {
          if (signingOut || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
          event.preventDefault();
          setOpen(true);
        }}
      >
        {initial}
      </button>
      {open && (
        <div id={menuId} className="account-menu__flyout" role="menu" aria-label={t("Account")}>
          <button
            ref={signOutRef}
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={signOut}
          >
            <LogOut size={15} aria-hidden="true" />
            {t("Sign out")}
          </button>
        </div>
      )}
    </div>
  );
}

export { AccountMenu };
