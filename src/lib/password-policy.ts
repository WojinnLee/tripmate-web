export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;

export type PasswordChecks = {
  length: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasDigit: boolean;
  noSpaces: boolean;
  hasSpecial: boolean;
};

export type PasswordStrengthTone = "weak" | "fair" | "good" | "strong";

export type PasswordStrength = {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  tone: PasswordStrengthTone;
  valid: boolean;
  checks: PasswordChecks;
};

export function checkPasswordPolicy(password: string): PasswordChecks {
  return {
    length:
      password.length >= PASSWORD_MIN_LENGTH &&
      password.length <= PASSWORD_MAX_LENGTH,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasDigit: /[0-9]/.test(password),
    noSpaces: password.length > 0 && !/\s/.test(password),
    hasSpecial: /[^A-Za-z0-9\s]/.test(password),
  };
}

export function isCompliantPassword(password: string): boolean {
  const c = checkPasswordPolicy(password);
  return c.length && c.hasUpper && c.hasLower && c.hasDigit && c.noSpaces;
}

export function getPasswordPolicyError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Mật khẩu mới cần ít nhất ${PASSWORD_MIN_LENGTH} ký tự`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Mật khẩu mới tối đa ${PASSWORD_MAX_LENGTH} ký tự`;
  }
  if (/\s/.test(password)) {
    return "Mật khẩu mới không được chứa khoảng trắng";
  }
  if (!/[A-Z]/.test(password)) {
    return "Mật khẩu mới cần ít nhất 1 chữ cái in hoa (A–Z)";
  }
  if (!/[a-z]/.test(password)) {
    return "Mật khẩu mới cần ít nhất 1 chữ cái thường (a–z)";
  }
  if (!/[0-9]/.test(password)) {
    return "Mật khẩu mới cần ít nhất 1 chữ số (0–9)";
  }
  return null;
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  const checks = checkPasswordPolicy(password);
  if (!password) {
    return {
      score: 0,
      label: "Chưa nhập",
      tone: "weak",
      valid: false,
      checks,
    };
  }

  const valid =
    checks.length &&
    checks.hasUpper &&
    checks.hasLower &&
    checks.hasDigit &&
    checks.noSpaces;

  if (!valid) {
    const partialScore =
      [
        password.length >= PASSWORD_MIN_LENGTH,
        checks.hasUpper,
        checks.hasLower,
        checks.hasDigit,
      ].filter(Boolean).length >= 3 && checks.noSpaces
        ? 2
        : 1;

    return {
      score: partialScore,
      label: partialScore === 2 ? "Trung bình" : "Yếu",
      tone: partialScore === 2 ? "fair" : "weak",
      valid: false,
      checks,
    };
  }

  if (password.length >= 12 && checks.hasSpecial) {
    return { score: 4, label: "Mạnh", tone: "strong", valid: true, checks };
  }
  if (password.length >= 10 || checks.hasSpecial) {
    return { score: 3, label: "Khá", tone: "good", valid: true, checks };
  }
  return { score: 3, label: "Khá", tone: "good", valid: true, checks };
}
