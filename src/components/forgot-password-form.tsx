"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@/components/ui/icon";
import { api, messageOf } from "@/lib/client-api";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ForgotPasswordForm() {
  const params = useSearchParams();
  const initialEmail = (params.get("email") ?? "").trim().slice(0, 254);

  const [email, setEmail] = useState(initialEmail);
  const [fieldError, setFieldError] = useState("");
  const [serverError, setServerError] = useState("");
  const [submittedMessage, setSubmittedMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setServerError("");

    const normalized = email.trim();
    if (!normalized || !EMAIL_PATTERN.test(normalized) || normalized.length > 254) {
      setFieldError("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    setFieldError("");
    setBusy(true);
    try {
      const result = await api<{ accepted: boolean; message: string }>(
        "/api/auth/forgot-password",
        {
          method: "POST",
          body: JSON.stringify({ email: normalized }),
        },
      );
      setSubmittedMessage(
        result.message ||
          "Nếu email này đã được đăng ký, chúng tôi sẽ gửi hướng dẫn đặt lại mật khẩu.",
      );
    } catch (err) {
      setServerError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="auth-page">
      <section className="auth-page-card" aria-labelledby="forgot-title">
        <div className="auth-page-head">
          <span className="auth-page-badge">
            <Icon name="mail" size={18} />
            Khôi phục tài khoản
          </span>
          <h1 id="forgot-title">Quên mật khẩu?</h1>
          <p>
            Nhập địa chỉ email đã đăng ký với TripMate. Chúng tôi sẽ gửi hướng
            dẫn đặt lại mật khẩu an toàn qua email.
          </p>
        </div>

        {submittedMessage ? (
          <div className="auth-page-state">
            <div className="auth-page-alert is-success" role="status">
              <Icon name="verified" size={20} />
              <div>
                <strong>Đã tiếp nhận yêu cầu</strong>
                <p>{submittedMessage}</p>
              </div>
            </div>
            <p className="auth-page-hint">
              Kiểm tra cả hộp thư đến và thư mục Spam/Quảng cáo. Nếu tài khoản
              của bạn đăng nhập trực tiếp qua Google hoặc Facebook, hãy dùng nút
              tiếp tục với nhà cung cấp OAuth tương ứng.
            </p>
            <div className="auth-page-actions">
              <Link href="/?openAuth=1" className="button primary">
                Mở đăng nhập
              </Link>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setSubmittedMessage("");
                  setServerError("");
                }}
              >
                Gửi lại bằng email khác
              </button>
            </div>
          </div>
        ) : (
          <form className="auth-page-form" onSubmit={handleSubmit} noValidate>
            {serverError && (
              <div className="auth-page-alert is-error" role="alert">
                <Icon name="info" size={18} />
                <span>{serverError}</span>
              </div>
            )}

            <div className="pw-field">
              <label className="pw-label" htmlFor="forgot-email">
                Địa chỉ email
              </label>
              <div className={`pw-input-wrap${fieldError ? " is-invalid" : ""}`}>
                <input
                  id="forgot-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  spellCheck={false}
                  value={email}
                  disabled={busy}
                  placeholder="name@example.com"
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldError) setFieldError("");
                  }}
                  aria-invalid={Boolean(fieldError)}
                  aria-describedby={fieldError ? "forgot-email-error" : undefined}
                />
              </div>
              {fieldError && (
                <span id="forgot-email-error" className="field-error" role="alert">
                  {fieldError}
                </span>
              )}
            </div>

            <button
              type="submit"
              className="button primary auth-page-submit"
              disabled={busy}
            >
              {busy ? "Đang gửi yêu cầu…" : "Gửi hướng dẫn đặt lại mật khẩu"}
            </button>

            <div className="auth-page-footer-links">
              <Link href="/" className="text-link">
                <Icon name="previous" size={16} />
                Về trang chủ
              </Link>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
