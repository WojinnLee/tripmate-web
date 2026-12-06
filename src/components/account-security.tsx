"use client";

import { useState, type FormEvent } from "react";
import { Icon } from "@/components/ui/icon";
import { PasswordInput, PasswordStrengthMeter } from "@/components/password-fields";
import { api, messageOf } from "@/lib/client-api";
import { getPasswordPolicyError } from "@/lib/password-policy";
import type { SessionUser } from "@/components/session-provider";

const PROVIDER_NAMES: Record<string, string> = {
  google: "Google",
  facebook: "Facebook",
  apple: "Apple",
};

function formatTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(dt);
}

export function SecuritySettingsView({
  profile,
  onBack,
  onPasswordChanged,
}: {
  profile: SessionUser;
  onBack: () => void;
  onPasswordChanged: (updatedProfile: SessionUser, successMessage: string) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [busy, setBusy] = useState(false);

  const hasPassword = profile.hasPassword !== false;
  const providers = (profile.oauthProviders ?? []).map(
    (p) => PROVIDER_NAMES[p] ?? p,
  );
  const lastChanged = formatTimestamp(profile.passwordChangedAt);

  function validateClient(): Record<string, string> {
    const next: Record<string, string> = {};
    if (!currentPassword) {
      next.currentPassword = "Vui lòng nhập mật khẩu hiện tại.";
    }
    const policyErr = getPasswordPolicyError(newPassword);
    if (policyErr) {
      next.newPassword = policyErr;
    } else if (currentPassword && newPassword === currentPassword) {
      next.newPassword = "Mật khẩu mới không được trùng với mật khẩu hiện tại.";
    }
    if (!confirmPassword) {
      next.confirmPassword = "Vui lòng nhập lại mật khẩu mới.";
    } else if (newPassword !== confirmPassword) {
      next.confirmPassword = "Mật khẩu xác nhận không khớp.";
    }
    return next;
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setServerError("");
    const next = validateClient();
    setFieldErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const result = await api<{
        changed: boolean;
        passwordChangedAt: string;
        sessionsRotated: boolean;
      }>("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });
      const updated: SessionUser = {
        ...profile,
        hasPassword: true,
        passwordChangedAt: result.passwordChangedAt,
      };
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setFieldErrors({});
      onPasswordChanged(
        updated,
        "Đổi mật khẩu thành công. Các phiên đăng nhập khác đã được thu hồi.",
      );
    } catch (err) {
      setServerError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function handleResetCancel() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setFieldErrors({});
    setServerError("");
    onBack();
  }

  return (
    <div className="pf-sheet sec-sheet">
      <div className="pf-header">
        <div className="pf-header-copy">
          <h2>Cài đặt tài khoản &amp; Bảo mật</h2>
          <p>
            Quản lý mật khẩu đăng nhập và theo dõi các phương thức xác thực tài
            khoản TripMate của bạn.
          </p>
        </div>
        <button
          type="button"
          className="button secondary sec-back-btn"
          onClick={onBack}
          disabled={busy}
        >
          <Icon name="previous" size={16} />
          <span>Quay lại</span>
        </button>
      </div>

      <div className="sec-overview-card">
        <div className="sec-overview-row">
          <span className="sec-overview-label">Phương thức đăng nhập</span>
          <div className="sec-provider-badges">
            {hasPassword && (
              <span className="sec-badge is-primary">
                <Icon name="lock" size={16} /> Email &amp; Mật khẩu
              </span>
            )}
            {providers.map((provider) => (
              <span key={provider} className="sec-badge">
                <Icon name="verified" size={16} /> {provider}
              </span>
            ))}
          </div>
        </div>
        <div className="sec-overview-row">
          <span className="sec-overview-label">Cập nhật mật khẩu gần nhất</span>
          <span className="sec-overview-value">
            {lastChanged ?? (hasPassword ? "Chưa ghi nhận thay đổi" : "Đăng nhập qua OAuth")}
          </span>
        </div>
      </div>

      {!hasPassword ? (
        <div className="sec-oauth-callout" role="status">
          <Icon name="info" size={20} />
          <div>
            <h3>Tài khoản đang sử dụng đăng nhập nhanh ({providers.join(", ") || "OAuth"})</h3>
            <p>
              Tài khoản của bạn được tạo qua nhà cung cấp OAuth và chưa thiết lập
              mật khẩu riêng. Hãy tiếp tục đăng nhập bằng{" "}
              <strong>{providers.join(" hoặc ") || "OAuth"}</strong> để đảm bảo
              an toàn tài khoản.
            </p>
            <button
              type="button"
              className="button secondary"
              onClick={onBack}
            >
              Quay lại thông tin cá nhân
            </button>
          </div>
        </div>
      ) : (
        <form className="sec-form" onSubmit={handleSubmit} noValidate>
          <div className="sec-form-head">
            <h3>
              <Icon name="key" size={18} /> Đổi mật khẩu
            </h3>
            <p>
              Sau khi đổi mật khẩu, phiên hiện tại được làm mới an toàn và mọi
              phiên đăng nhập cũ trên thiết bị khác sẽ bị vô hiệu hóa ngay lập tức.
            </p>
          </div>

          {serverError && (
            <div className="acc-banner is-error" role="alert">
              <Icon name="info" size={18} />
              <span>{serverError}</span>
            </div>
          )}

          <PasswordInput
            id="sec-current-password"
            name="currentPassword"
            label="Mật khẩu hiện tại"
            value={currentPassword}
            onChange={(val) => {
              setCurrentPassword(val);
              if (fieldErrors.currentPassword) {
                setFieldErrors((prev) => ({ ...prev, currentPassword: "" }));
              }
            }}
            placeholder="Nhập mật khẩu hiện tại"
            autoComplete="current-password"
            disabled={busy}
            error={fieldErrors.currentPassword}
          />

          <PasswordStrengthMeter password={newPassword} />

          <PasswordInput
            id="sec-new-password"
            name="newPassword"
            label="Mật khẩu mới"
            value={newPassword}
            onChange={(val) => {
              setNewPassword(val);
              if (fieldErrors.newPassword) {
                setFieldErrors((prev) => ({ ...prev, newPassword: "" }));
              }
            }}
            placeholder="Tạo mật khẩu mới (8–64 ký tự)"
            autoComplete="new-password"
            disabled={busy}
            maxLength={64}
            error={fieldErrors.newPassword}
          />

          <PasswordInput
            id="sec-confirm-password"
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

          <div className="sec-form-actions">
            <button
              type="submit"
              className="button primary"
              disabled={busy}
            >
              {busy ? "Đang cập nhật…" : "Xác nhận đổi mật khẩu"}
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={handleResetCancel}
              disabled={busy}
            >
              Hủy
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
