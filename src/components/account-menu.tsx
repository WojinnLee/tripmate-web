"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AuthEntry } from "./auth-entry";
import {
  UserRound,
  LogIn,
  UserPlus,
  Map,
  ChevronDown,
  LogOut,
} from "lucide-react";
type User = { full_name: string; email: string; role: string };
export function AccountMenu() {
  const [user, setUser] = useState<User | null>(null),
    [mode, setMode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setExpanded(false);
    }
    function key(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setExpanded(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [expanded]);
  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((b) => {
        if (b.success) setUser(b.data);
      })
      .catch(() => {});
  }, []);
  function open(next: string) {
    setExpanded(false);
    setMode(next);
    setError("");
    dialog.current?.showModal();
  }
  return (
    <>
      <div
        className="account-navigation"
        ref={root}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
        }}
      >
        <button
          ref={trigger}
          className="account-trigger"
          aria-label="Tài khoản"
          aria-expanded={expanded}
          aria-controls="account-dropdown"
          onClick={() => setExpanded((x) => !x)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setExpanded(true);
              requestAnimationFrame(() =>
                root.current
                  ?.querySelector<HTMLButtonElement>(".account-dropdown button")
                  ?.focus(),
              );
            }
          }}
        >
          <span className="account-avatar">
            <UserRound size={21} aria-hidden="true" />
          </span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        {expanded && (
          <nav
            id="account-dropdown"
            className="account-dropdown"
            aria-label="Tài khoản người dùng"
          >
            <div className="account-summary">
              <span className="account-avatar">
                <UserRound size={22} />
              </span>
              <div>
                <strong>{user?.full_name ?? "Chào mừng đến TripMate"}</strong>
                <span>{user?.email ?? "Cùng bạn trên mỗi hành trình"}</span>
              </div>
            </div>
            {user ? (
              <button onClick={() => open("account")}>
                <UserRound size={17} />
                Thông tin tài khoản
              </button>
            ) : (
              <>
                <button onClick={() => open("login")}>
                  <LogIn size={17} />
                  Đăng nhập
                </button>
                <button onClick={() => open("register")}>
                  <UserPlus size={17} />
                  Tạo tài khoản
                </button>
              </>
            )}
            <a href="#planner" onClick={() => setExpanded(false)}>
              <Map size={17} />
              Lập kế hoạch chuyến đi
            </a>
            {user && (
              <button
                className="account-signout"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const r = await fetch("/api/auth/logout", {
                      method: "POST",
                      headers: { "X-TripMate-CSRF": "1" },
                    });
                    if (!r.ok) throw Error();
                    setUser(null);
                    setExpanded(false);
                  } catch {
                    setError("Không thể đăng xuất. Hãy thử lại.");
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <LogOut size={17} />
                {busy ? "Đang đăng xuất…" : "Đăng xuất"}
              </button>
            )}
            {error && <p role="status">{error}</p>}
          </nav>
        )}
      </div>
      <dialog
        ref={dialog}
        className={`tm-dialog ${mode !== "account" ? "auth-dialog" : ""}`}
        aria-label={
          mode === "register"
            ? "Đăng ký"
            : mode === "account"
              ? "Tài khoản"
              : "Đăng nhập"
        }
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        {mode === "account" ? (
          <>
            <button
              className="button secondary"
              onClick={() => dialog.current?.close()}
            >
              Đóng
            </button>
            <h2>Tài khoản</h2>
            <p>{user?.full_name}</p>
            <p>{user?.email}</p>
            <p>Thông tin cá nhân · {user?.role}</p>
            <Link href="#planner" onClick={() => dialog.current?.close()}>
              Lập chuyến đi
            </Link>
            <button
              className="button secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await fetch("/api/auth/logout", {
                    method: "POST",
                    headers: { "X-TripMate-CSRF": "1" },
                  });
                  if (!r.ok) throw Error("Đăng xuất thất bại");
                  setUser(null);
                  dialog.current?.close();
                } catch {
                  setError("Không thể đăng xuất. Hãy thử lại.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Đăng xuất
            </button>
          </>
        ) : (
          <AuthEntry onClose={() => dialog.current?.close()} />
        )}
        <p role="status">{error}</p>
      </dialog>
    </>
  );
}
