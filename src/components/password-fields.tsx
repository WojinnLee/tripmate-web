"use client";

import { useState, type ChangeEvent } from "react";
import { Icon } from "@/components/ui/icon";
import {
  evaluatePasswordStrength,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from "@/lib/password-policy";

export function PasswordInput({
  id,
  name,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  disabled,
  error,
  required = true,
  maxLength = 128,
}: {
  id: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  disabled?: boolean;
  error?: string;
  required?: boolean;
  maxLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  const errorId = `${id}-error`;

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    onChange(e.target.value);
  }

  return (
    <div className="pw-field">
      <label className="pw-label" htmlFor={id}>
        {label}
      </label>
      <div className={`pw-input-wrap${error ? " is-invalid" : ""}`}>
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          value={value}
          onChange={handleChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          disabled={disabled}
          required={required}
          maxLength={maxLength}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
        />
        <button
          type="button"
          className="pw-toggle-btn"
          aria-label={visible ? `Ẩn ${label.toLowerCase()}` : `Hiện ${label.toLowerCase()}`}
          aria-pressed={visible}
          disabled={disabled}
          onClick={() => setVisible((v) => !v)}
        >
          <Icon name={visible ? "eyeOff" : "eye"} size={16} />
        </button>
      </div>
      {error && (
        <span id={errorId} className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function PasswordStrengthMeter({ password }: { password: string }) {
  const strength = evaluatePasswordStrength(password);
  const rules = [
    {
      key: "length",
      ok: strength.checks.length,
      text: `${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} ký tự`,
    },
    { key: "upper", ok: strength.checks.hasUpper, text: "Ít nhất 1 chữ hoa (A–Z)" },
    { key: "lower", ok: strength.checks.hasLower, text: "Ít nhất 1 chữ thường (a–z)" },
    { key: "digit", ok: strength.checks.hasDigit, text: "Ít nhất 1 chữ số (0–9)" },
    { key: "spaces", ok: strength.checks.noSpaces, text: "Không chứa khoảng trắng" },
  ];

  return (
    <div className="pw-strength-box" aria-live="polite">
      <div className="pw-strength-head">
        <span>Độ mạnh mật khẩu</span>
        <strong className={`pw-strength-label is-${strength.tone}`}>
          {strength.label}
        </strong>
      </div>
      <div className="pw-strength-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={`pw-strength-bar${
              strength.score >= step ? ` is-active is-${strength.tone}` : ""
            }`}
          />
        ))}
      </div>
      <ul className="pw-rules">
        {rules.map((rule) => (
          <li key={rule.key} className={rule.ok ? "is-met" : ""}>
            <Icon name={rule.ok ? "done" : "info"} size={16} />
            <span>{rule.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
