"use client";
import { useState } from "react";
import { X, CalendarCheck, Map, Apple } from "lucide-react";

export function AuthEntry({ onClose }: { onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const ready = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  function preview() {
    setNotice("Phương thức đăng nhập này sẽ được bổ sung sau.");
  }
  return (
    <div className="auth-entry">
      <button
        type="button"
        className="auth-close"
        aria-label="Đóng đăng nhập"
        onClick={onClose}
      >
        <X size={22} />
      </button>
      <h2>Đăng nhập / Đăng ký</h2>
      <div className="auth-benefits">
        <span>
          <Map size={15} />
          Lưu kế hoạch chuyến đi
        </span>
        <span>
          <CalendarCheck size={15} />
          Dễ dàng quản lý đặt chỗ
        </span>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          preview();
        }}
      >
        <label className="auth-email">
          <span>Email</span>
          <input
            autoFocus
            name="email"
            type="email"
            autoComplete="email"
            placeholder="Vui lòng nhập địa chỉ email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setNotice("");
            }}
            required
          />
        </label>
        <button
          type="submit"
          className="auth-action auth-email-action"
          disabled={!ready}
        >
          Tiếp tục với Email
        </button>
      </form>
      <div className="auth-divider">
        <span>hoặc</span>
      </div>
      <div className="auth-providers">
        <button
          type="button"
          className="auth-action auth-google"
          onClick={preview}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.23c1.89-1.74 2.99-4.3 2.99-7.36Z"
            />
            <path
              fill="#34A853"
              d="M12 22c2.7 0 4.96-.9 6.61-2.41l-3.23-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.81-1.76-5.6-4.13H3.06v2.59A10 10 0 0 0 12 22Z"
            />
            <path
              fill="#FBBC05"
              d="M6.4 13.91a6 6 0 0 1 0-3.82V7.5H3.06a10 10 0 0 0 0 9l3.34-2.59Z"
            />
            <path
              fill="#EA4335"
              d="M12 5.96c1.47 0 2.79.51 3.82 1.51l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.5l3.34 2.59C7.19 7.72 9.4 5.96 12 5.96Z"
            />
          </svg>
          Tiếp tục với Google
        </button>
        <button type="button" className="auth-action" onClick={preview}>
          <Apple size={21} fill="currentColor" />
          Tiếp tục với Apple
        </button>
        <button type="button" className="auth-action" onClick={preview}>
          <span className="facebook-mark" aria-hidden="true">
            f
          </span>
          Tiếp tục với Facebook
        </button>
      </div>
      {notice && (
        <p className="auth-notice" role="status">
          {notice}
        </p>
      )}
      <p className="auth-footnote">
        Đăng nhập hoặc tạo tài khoản để lưu những hành trình yêu thích và tiếp
        tục lên kế hoạch cùng TripMate.
      </p>
    </div>
  );
}
