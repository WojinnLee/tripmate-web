"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import { PasswordInput, PasswordStrengthMeter } from "@/components/password-fields";
import { api, messageOf } from "@/lib/client-api";
import { getPasswordPolicyError } from "@/lib/password-policy";
import { useSession } from "@/components/session-provider";

type VerifyState =
  | { status: "checking" }
  | { status: "invalid"; message: string }
  | { status: "valid"; expiresAt: string }
  | { status: "completed" };

export function ResetPasswordForm() {
  const params = useSearchParams();
  const { setUser } = useSession();

  const [token] = useState(() => (params.get("token") ?? "").trim());
  const [state, setState] = useState<VerifyState>(() =>
    token
      ? { status: "checking" }
      : {
          status: "invalid",
          message:
            "Liên kết đặt lại mật khẩu bị thiếu hoặc không hợp lệ. Vui lòng yêu cầu liên kết mới.",
        },
  );
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [busy, setBusy] = useState(false);
  const showChecking = useMinLoading(state.status === "checking");

  useEffect(() => {
    if (!token) return;
    // Strip the secret reset token from the browser URL bar immediately once captured in state.
    if (window.location.search) {
      window.history.replaceState({}, "", "/reset-password");
    }

    const controller = new AbortController();
    api<{ valid: boolean; expiresAt: string }>("/api/auth/reset-password/verify", {
      method: "POST",
      body: JSON.stringify({ token }),
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setState({ status: "valid", expiresAt: res.expiresAt });
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setState({ status: "invalid", message: messageOf(err) });
        }
      });

    return () => controller.abort();
  }, [token]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || state.status !== "valid") return;
    setServerError("");

    const next: Record<string, string> = {};
    const policyErr = getPasswordPolicyError(newPassword);
    if (policyErr) {
      next.newPassword = policyErr;
    }
    if (!confirmPassword) {
      next.confirmPassword = "Vui lòng nhập lại mật khẩu mới.";
    } else if (newPassword !== confirmPassword) {
      next.confirmPassword = "Mật khẩu xác nhận không khớp.";
    }

    setFieldErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      await api<{ reset: boolean }>("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          token,
          newPassword,
          confirmPassword,
        }),
      });
      setUser(null);
      setNewPassword("");
      setConfirmPassword("");
      setState({ status: "completed" });
    } catch (err) {
      setServerError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="auth-page">
      <section className="auth-page-card" aria-labelledby="reset-title">
        <div className="auth-page-head">
          <span className="auth-page-badge">
            <Icon name="key" size={18} />
            Bảo mật tài khoản
          </span>
          <h1 id="reset-title">Đặt lại mật khẩu</h1>
          <p>
            Thiết lập mật khẩu mới cho tài khoản TripMate của bạn. Các phiên
            đăng nhập cũ sẽ tự động bị thu hồi sau khi hoàn tất.
          </p>
        </div>

        {showChecking && (
          <CatLoader size={64} label="Đang xác minh liên kết đặt lại mật khẩu…" />
        )}

        {!showChecking && state.status === "invalid" && (
          <div className="auth-page-state">
            <div className="auth-page-alert is-error" role="alert">
              <Icon name="info" size={20} />
              <div>
                <strong>Liên kết không khả dụng</strong>
                <p>{state.message}</p>
              </div>
            </div>
            <div className="auth-page-actions">
              <Link href="/forgot-password" className="button primary">
                Yêu cầu liên kết mới
              </Link>
              <Link href="/" className="button secondary">
                Về trang chủ
              </Link>
            </div>
          </div>
        )}

        {!showChecking && state.status === "completed" && (
          <div className="auth-page-state">
            <div className="auth-page-alert is-success" role="status">
              <Icon name="verified" size={20} />
              <div>
                <strong>Đặt lại mật khẩu thành công</strong>
                <p>
                  Mật khẩu của bạn đã được cập nhật và toàn bộ phiên cũ đã được
                  đăng xuất. Bạn có thể đăng nhập ngay bằng mật khẩu mới.
                </p>
              </div>
            </div>
            <div className="auth-page-actions">
              <Link href="/?openAuth=1" className="button primary">
                Đăng nhập ngay
              </Link>
              <Link href="/" className="button secondary">
                Về trang chủ
              </Link>
            </div>
          </div>
        )}

        {!showChecking && state.status === "valid" && (
          <form className="auth-page-form" onSubmit={handleSubmit} noValidate>
            {serverError && (
              <div className="auth-page-alert is-error" role="alert">
                <Icon name="info" size={18} />
                <span>{serverError}</span>
              </div>
            )}

            <PasswordStrengthMeter password={newPassword} />

            <PasswordInput
              id="reset-new-password"
              name="newPassword"
              label="Mật khẩu mới"
              value={newPassword}
              onChange={(val) => {
                setNewPassword(val);
                if (fieldErrors.newPassword) {
                  setFieldErrors((prev) => ({ ...prev, newPassword: "" }));
                }
              }}
              placeholder="Nhập mật khẩu mới (8–64 ký tự)"
              autoComplete="new-password"
              disabled={busy}
              maxLength={64}
              error={fieldErrors.newPassword}
            />

            <PasswordInput
              id="reset-confirm-password"
              name="confirmPassword"
              label="Nhập lại mật khẩu mới"
              value={confirmPassword}
              onChange={(val) => {
                setConfirmPassword(val);
                if (fieldErrors.confirmPassword) {
                  setFieldErrors((prev) => ({ ...prev, confirmPassword: "" }));
                }
              }}
              placeholder="Nhập lại mật khẩu mới"
              autoComplete="new-password"
              disabled={busy}
              maxLength={64}
              error={
                fieldErrors.confirmPassword ||
                (confirmPassword && newPassword !== confirmPassword
                  ? "Mật khẩu xác nhận chưa trùng khớp."
                  : "")
              }
            />

            <button
              type="submit"
              className="button primary auth-page-submit"
              disabled={busy}
            >
              {busy ? "Đang cập nhật…" : "Xác nhận đặt lại mật khẩu"}
            </button>

            <div className="auth-page-footer-links">
              <Link href="/" className="text-link">
                <Icon name="previous" size={16} />
                Về trang chủ
              </Link>
              <Link href="/forgot-password" className="text-link">
                Yêu cầu liên kết khác
              </Link>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
