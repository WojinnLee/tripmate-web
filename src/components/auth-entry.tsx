"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/icon";
import { api, messageOf, RequestError } from "@/lib/client-api";
import { useSession, type SessionUser } from "./session-provider";

type NoticeTone = "info" | "success" | "error";
type OAuthProviderKey = "google" | "apple" | "facebook";
type ProviderStatusMap = Record<
  OAuthProviderKey,
  { configured: boolean; label: string; missingEnv: string[] }
>;

const SOCIAL_PROVIDERS: ReadonlyArray<{
  key: OAuthProviderKey;
  label: "Google" | "Apple" | "Facebook";
}> = [
  { key: "google", label: "Google" },
  { key: "apple", label: "Apple" },
  { key: "facebook", label: "Facebook" },
];

const INVALID_INPUT_STYLE: CSSProperties = {
  borderColor: "var(--error)",
  boxShadow: "0 0 0 1px var(--error)",
};

const BASE_NOTICE_STYLE: CSSProperties = {
  margin: 0,
  display: "flex",
  alignItems: "flex-start",
  gap: "8px",
  padding: "10px 12px",
  borderRadius: "8px",
  fontSize: "13px",
  lineHeight: 1.45,
};

const NOTICE_STYLES: Record<NoticeTone, CSSProperties> = {
  info: {
    ...BASE_NOTICE_STYLE,
    background: "#f8fafc",
    border: "1px solid var(--border)",
    color: "var(--muted)",
  },
  error: {
    ...BASE_NOTICE_STYLE,
    background: "#fef2f2",
    border: "1px solid #fca5a5",
    color: "#b42318",
    fontWeight: 500,
  },
  success: {
    ...BASE_NOTICE_STYLE,
    background: "#f0fdf4",
    border: "1px solid #bbf7d0",
    color: "#166534",
    fontWeight: 500,
  },
};

export function AuthEntry({ onClose }: { onClose: () => void }) {
  const { setUser, refresh } = useSession();
  const [stage, setStage] = useState<
    "email" | "unregistered" | "login" | "register"
  >("email");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({}),
    [notice, setNotice] = useState(""),
    [noticeTone, setNoticeTone] = useState<NoticeTone>("info"),
    [credentialError, setCredentialError] = useState(false),
    [busy, setBusy] = useState(false),
    [oauthProviderBusy, setOauthProviderBusy] =
      useState<OAuthProviderKey | null>(null);

  const showNotice = useCallback((text: string, tone: NoticeTone = "info") => {
    setNotice(text);
    setNoticeTone(tone);
  }, []);

  const clearNotice = useCallback(() => {
    setNotice("");
    setNoticeTone("info");
  }, []);
  const [providerStatuses, setProviderStatuses] =
    useState<ProviderStatusMap | null>(null);
  const pending = useRef(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<ProviderStatusMap>("/api/auth/oauth/providers", {
      signal: controller.signal,
    })
      .then(setProviderStatuses)
      .catch(() => {});
    return () => controller.abort();
  }, []);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      const data = event.data as {
        type?: string;
        success?: boolean;
        provider?: OAuthProviderKey;
        message?: string;
      } | null;
      if (!data || data.type !== "tripmate:oauth-result") return;

      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      pending.current = false;
      setBusy(false);
      setOauthProviderBusy(null);

      if (data.success) {
        refresh()
          .then(() => {
            onClose();
          })
          .catch(() => {
            onClose();
          });
      } else {
        showNotice(
          data.message || "Đăng nhập không thành công. Vui lòng thử lại.",
          "error",
        );
      }
    }

    window.addEventListener("message", handleMessage);
    return () => {
      window.removeEventListener("message", handleMessage);
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, [onClose, refresh, showNotice]);

  async function startOAuth(
    provider: OAuthProviderKey,
    label: "Google" | "Apple" | "Facebook",
  ) {
    if (pending.current || busy) return;
    setErrors({});
    setCredentialError(false);
    clearNotice();

    if (provider === "apple") {
      showNotice("Đăng nhập bằng Apple hiện đang phát triển.", "info");
      return;
    }

    let currentStatus = providerStatuses?.[provider];
    if (!currentStatus) {
      try {
        const fetched = await api<ProviderStatusMap>(
          "/api/auth/oauth/providers",
        );
        setProviderStatuses(fetched);
        currentStatus = fetched[provider];
      } catch {
        // Fallback if endpoint unreachable
      }
    }

    if (currentStatus && !currentStatus.configured) {
      showNotice(
        `Đăng nhập bằng ${label} chưa được cấu hình (${currentStatus.missingEnv.join(", ")}). Vui lòng thêm khóa OAuth vào .env.local hoặc tiếp tục với Email.`,
        "info",
      );
      return;
    }

    const returnTo =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search}`
        : "/";
    const authUrl = `/api/auth/oauth/${provider}?mode=popup&returnTo=${encodeURIComponent(returnTo)}`;

    const width = 520;
    const height = 640;
    const left = Math.max(
      0,
      Math.round(window.screenX + (window.outerWidth - width) / 2),
    );
    const top = Math.max(
      0,
      Math.round(window.screenY + (window.outerHeight - height) / 2),
    );

    const popup = window.open(
      authUrl,
      `tripmate_oauth_${provider}`,
      `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`,
    );

    if (!popup) {
      // Popup blocked by browser: fall back to full-page redirect
      window.open(
        `/api/auth/oauth/${provider}?mode=redirect&returnTo=${encodeURIComponent(returnTo)}`,
        "_self",
      );
      return;
    }

    popupRef.current = popup;
    pending.current = true;
    setBusy(true);
    setOauthProviderBusy(provider);
    showNotice(`Đang mở cửa sổ đăng nhập ${label}…`, "info");

    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
    }
    pollTimerRef.current = window.setInterval(() => {
      if (!popupRef.current || popupRef.current.closed) {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        pending.current = false;
        setBusy(false);
        setOauthProviderBusy(null);
        // Check if session was established before popup closed
        api<SessionUser>("/api/auth/me")
          .then((u) => {
            setUser(u);
            onClose();
          })
          .catch(() => {});
      }
    }, 500);
  }

  const ready =
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) &&
    email.trim().length <= 254;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current || stage === "unregistered") return;
    const next: Record<string, string> = {};
    if (!ready) next.email = "Nhập địa chỉ email hợp lệ.";
    if (
      (stage === "login" || stage === "register") &&
      (password.length < (stage === "register" ? 8 : 1) ||
        password.length > (stage === "register" ? 12 : 128))
    )
      next.password =
        stage === "register"
          ? "Mật khẩu cần từ 8 đến 12 ký tự."
          : "Vui lòng nhập mật khẩu (tối đa 128 ký tự).";
    setErrors(next);
    setCredentialError(false);
    clearNotice();
    if (Object.keys(next).length) {
      e.currentTarget
        .querySelector<HTMLInputElement>(`[name="${Object.keys(next)[0]}"]`)
        ?.focus();
      return;
    }
    pending.current = true;
    setBusy(true);
    try {
      if (stage === "email") {
        const result = await api<{ exists: boolean }>("/api/auth/email", {
          method: "POST",
          body: JSON.stringify({ email: email.trim() }),
        });
        setStage(result.exists ? "login" : "unregistered");
        if (result.exists) {
          showNotice("Nhập mật khẩu để đăng nhập.", "info");
        } else {
          clearNotice();
        }
        requestAnimationFrame(() =>
          document.getElementById("entry-password")?.focus(),
        );
      } else {
        const user = await api<SessionUser>(`/api/auth/${stage}`, {
          method: "POST",
          body: JSON.stringify({
            email: email.trim(),
            password,
          }),
        });
        setPassword("");
        if (stage === "register") {
          setStage("login");
          showNotice("Đăng ký thành công. Nhập mật khẩu để đăng nhập.", "success");
        } else {
          setUser(user);
          onClose();
        }
      }
    } catch (error) {
      if (
        stage === "register" &&
        error instanceof RequestError &&
        error.status === 409
      ) {
        setStage("login");
        setPassword("");
        showNotice("Email đã có tài khoản. Hãy đăng nhập.", "info");
      } else if (
        stage === "login" &&
        error instanceof RequestError &&
        (error.status === 401 || error.code === "INVALID_CREDENTIALS")
      ) {
        setCredentialError(true);
        showNotice(
          messageOf(error) || "Email hoặc mật khẩu không đúng.",
          "error",
        );
        requestAnimationFrame(() => {
          const input = document.getElementById(
            "entry-password",
          ) as HTMLInputElement | null;
          input?.focus();
          input?.select();
        });
      } else {
        showNotice(messageOf(error), "error");
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="auth-entry unified-auth">
      <button
        type="button"
        className="auth-close"
        aria-label="Đóng đăng nhập"
        onClick={onClose}
        disabled={busy}
      >
        <Icon name="close" size={20} />
      </button>
      <h2>{stage === "register" ? "Đăng Ký" : "Đăng Nhập / Đăng Ký"}</h2>
      <p className="auth-subtitle">
        {stage === "register"
          ? "Bắt đầu hành trình cùng TripMate. Hồ sơ có thể bổ sung sau."
          : "Lưu hành trình và quản lý đặt chỗ của bạn."}
      </p>
      <form onSubmit={submit} noValidate>
        <label className="auth-email">
          <span className="sr-only">Email</span>
          <input
            name="email"
            type="email"
            autoComplete="email"
            spellCheck={false}
            placeholder="Vui lòng nhập địa chỉ email"
            value={email}
            disabled={busy}
            onChange={(e) => {
              setEmail(e.target.value);
              if (stage !== "register") setStage("email");
              setPassword("");
              setErrors({});
              setCredentialError(false);
              clearNotice();
            }}
            aria-invalid={!!errors.email}
            aria-describedby="auth-email-error"
            style={errors.email ? INVALID_INPUT_STYLE : undefined}
          />
          <span id="auth-email-error" className="field-error">
            {errors.email}
          </span>
        </label>
        {(stage === "login" || stage === "register") && (
          <>
            <label className="auth-email">
              {stage === "register" ? "Tạo mật khẩu" : "Mật khẩu"}
              <input
                id="entry-password"
                name="password"
                type="password"
                disabled={busy}
                autoComplete={
                  stage === "register" ? "new-password" : "current-password"
                }
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) {
                    setErrors((prev) => {
                      const next = { ...prev };
                      delete next.password;
                      return next;
                    });
                  }
                  setCredentialError(false);
                  if (noticeTone === "error") clearNotice();
                }}
                aria-invalid={!!errors.password || credentialError}
                aria-describedby={
                  credentialError && !errors.password
                    ? "auth-form-notice"
                    : "auth-password-error"
                }
                style={
                  errors.password || credentialError
                    ? INVALID_INPUT_STYLE
                    : undefined
                }
              />
              <span id="auth-password-error" className="field-error">
                {errors.password}
              </span>
            </label>
          </>
        )}
        {(stage === "login" || stage === "email") && (
          <div className="auth-forgot-row">
            <Link
              href={
                ready
                  ? `/forgot-password?email=${encodeURIComponent(email.trim())}`
                  : "/forgot-password"
              }
              className="auth-forgot-link"
              onClick={onClose}
            >
              Quên mật khẩu?
            </Link>
          </div>
        )}
        {stage === "unregistered" && (
          <div className="auth-registration-prompt" role="status">
            <p>Bạn chưa đăng ký tài khoản với email này.</p>
            <button
              type="button"
              className="text-link"
              onClick={() => {
                setStage("register");
                setCredentialError(false);
                clearNotice();
                requestAnimationFrame(() =>
                  document.getElementById("entry-password")?.focus(),
                );
              }}
            >
              Đăng ký tại đây
            </button>
          </div>
        )}
        <p
          id="auth-form-notice"
          className={`auth-notice${notice ? ` is-${noticeTone}` : ""}`}
          role={noticeTone === "error" ? "alert" : "status"}
          aria-live={noticeTone === "error" ? "assertive" : "polite"}
          style={notice ? NOTICE_STYLES[noticeTone] : undefined}
        >
          {notice ? (
            <>
              <span
                style={{
                  flexShrink: 0,
                  marginTop: "2px",
                  display: "inline-flex",
                }}
              >
                <Icon
                  name={noticeTone === "success" ? "verified" : "info"}
                  size={16}
                />
              </span>
              <span>{notice}</span>
            </>
          ) : null}
        </p>
        {stage !== "unregistered" && (
          <button
            className="auth-action auth-email-action"
            disabled={busy || !ready}
          >
            {busy
              ? "Đang xử lý…"
              : stage === "email"
                ? "Tiếp tục với Email"
                : stage === "register"
                  ? "Tạo tài khoản"
                  : "Đăng nhập"}
          </button>
        )}
        {stage === "register" && (
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setStage("email");
              setPassword("");
              setErrors({});
              setCredentialError(false);
              clearNotice();
            }}
          >
            Quay lại đăng nhập
          </button>
        )}
      </form>
      <div className="auth-divider">
        <span>hoặc</span>
      </div>
      <div className="auth-providers">
        {SOCIAL_PROVIDERS.map(({ key, label }) => (
          <button
            type="button"
            key={label}
            className={`auth-action auth-${key}`}
            disabled={busy}
            onClick={() => startOAuth(key, label)}
          >
            {label === "Apple" ? (
              <i
                className="fa-brands fa-apple"
                style={{ fontSize: "21px", width: "22px", textAlign: "center" }}
                aria-hidden="true"
              />
            ) : (
              <span
                className={`provider-mark ${key}`}
                aria-hidden="true"
              >
                <i
                  className={
                    label === "Google"
                      ? "fa-brands fa-google"
                      : "fa-brands fa-facebook-f"
                  }
                />
              </span>
            )}
            {oauthProviderBusy === key
              ? `Đang kết nối ${label}…`
              : `Tiếp tục với ${label}`}
          </button>
        ))}
      </div>
    </div>
  );
}
