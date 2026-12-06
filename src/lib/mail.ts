import nodemailer from "nodemailer";

export class MailConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailConfigurationError";
  }
}

export class MailDeliveryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailDeliveryError";
  }
}

export type SmtpConfigStatus = {
  configured: boolean;
  missingEnv: string[];
};

export function getSmtpConfigStatus(): SmtpConfigStatus {
  const missingEnv: string[] = [];
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from = process.env.SMTP_FROM?.trim() || user;

  if (!host) missingEnv.push("SMTP_HOST");
  if (!from) missingEnv.push("SMTP_FROM");
  if (user && !pass) missingEnv.push("SMTP_PASS");

  return {
    configured: missingEnv.length === 0,
    missingEnv,
  };
}

export function getPasswordResetTtlMinutes(): number {
  const raw = Number.parseInt(process.env.PASSWORD_RESET_TTL_MINUTES ?? "20", 10);
  if (!Number.isFinite(raw)) return 20;
  return Math.min(30, Math.max(15, raw));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildTransport() {
  const status = getSmtpConfigStatus();
  if (!status.configured) {
    throw new MailConfigurationError(
      `Dịch vụ gửi email chưa được cấu hình (${status.missingEnv.join(", ")}).`,
    );
  }

  const host = process.env.SMTP_HOST!.trim();
  const portRaw = Number.parseInt(process.env.SMTP_PORT ?? "587", 10);
  const port = Number.isFinite(portRaw) && portRaw > 0 && portRaw <= 65535 ? portRaw : 587;
  const secure = process.env.SMTP_SECURE?.trim().toLowerCase() === "true";
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const from = (process.env.SMTP_FROM?.trim() || user)!;
  const rejectUnauthorized =
    process.env.SMTP_REJECT_UNAUTHORIZED?.trim().toLowerCase() !== "false";

  const transport = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {}),
    tls: { rejectUnauthorized },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  return { transport, from };
}

function wrapEmailLayout(params: {
  title: string;
  preheader: string;
  bodyHtml: string;
}) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(params.preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f6fa;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 8px 24px rgba(15,23,42,0.06);">
          <tr>
            <td style="background-color:#003b95;padding:24px 32px;color:#ffffff;">
              <div style="font-size:22px;font-weight:800;letter-spacing:-0.02em;">TripMate</div>
              <div style="font-size:13px;color:#dbeafe;margin-top:4px;">Khám phá Việt Nam theo cách của bạn</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              ${params.bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6;color:#64748b;">
              Email này được gửi tự động từ hệ thống bảo mật TripMate. Vui lòng không trả lời trực tiếp email này.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendPasswordResetEmail(params: {
  to: string;
  fullName: string;
  resetUrl: string;
  expiresMinutes: number;
}) {
  const { transport, from } = buildTransport();
  const safeName = escapeHtml(params.fullName || "bạn");
  const safeUrl = escapeHtml(params.resetUrl);
  const subject = "[TripMate] Hướng dẫn đặt lại mật khẩu tài khoản";

  const html = wrapEmailLayout({
    title: subject,
    preheader: `Liên kết đặt lại mật khẩu TripMate có hiệu lực trong ${params.expiresMinutes} phút.`,
    bodyHtml: `
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;color:#0f172a;">Yêu cầu đặt lại mật khẩu</h1>
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155;">Xin chào <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;">
        Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản TripMate của bạn. Nhấn vào nút bên dưới để tạo mật khẩu mới:
      </p>
      <p style="margin:0 0 24px;text-align:center;">
        <a href="${safeUrl}" style="display:inline-block;background-color:#006ce4;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:13px 28px;border-radius:10px;">
          Đặt lại mật khẩu
        </a>
      </p>
      <div style="padding:14px 16px;background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;margin-bottom:20px;font-size:13.5px;line-height:1.55;color:#1e3a8a;">
        Liên kết này chỉ sử dụng được <strong>một lần</strong> và sẽ hết hạn sau <strong>${params.expiresMinutes} phút</strong>.
      </div>
      <p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:#64748b;">
        Nếu nút bấm không hoạt động, hãy sao chép và dán liên kết sau vào trình duyệt:
      </p>
      <p style="margin:0 0 20px;font-size:12.5px;line-height:1.5;word-break:break-all;color:#006ce4;">
        <a href="${safeUrl}" style="color:#006ce4;">${safeUrl}</a>
      </p>
      <p style="margin:0;font-size:13.5px;line-height:1.6;color:#475569;">
        Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email — mật khẩu hiện tại của bạn vẫn được giữ nguyên và an toàn.
      </p>
    `,
  });

  const text = [
    `Xin chào ${params.fullName || "bạn"},`,
    "",
    "Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản TripMate của bạn.",
    `Mở liên kết sau để đặt lại mật khẩu (hiệu lực ${params.expiresMinutes} phút, chỉ dùng 1 lần):`,
    params.resetUrl,
    "",
    "Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.",
  ].join("\n");

  try {
    await transport.sendMail({
      from,
      to: params.to,
      subject,
      text,
      html,
    });
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err ? String(err.code) : "SMTP_ERROR";
    throw new MailDeliveryError(`Không thể gửi email (${code}).`);
  }
}

export async function sendOAuthAccountNoticeEmail(params: {
  to: string;
  fullName: string;
  providers: string[];
  loginUrl: string;
}) {
  const { transport, from } = buildTransport();
  const safeName = escapeHtml(params.fullName || "bạn");
  const providerText = params.providers.length > 0 ? params.providers.join(" hoặc ") : "OAuth";
  const safeProviders = escapeHtml(providerText);
  const safeLoginUrl = escapeHtml(params.loginUrl);
  const subject = "[TripMate] Thông tin đăng nhập tài khoản của bạn";

  const html = wrapEmailLayout({
    title: subject,
    preheader: `Tài khoản TripMate của bạn sử dụng đăng nhập qua ${providerText}.`,
    bodyHtml: `
      <h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;color:#0f172a;">Tài khoản đăng nhập qua ${safeProviders}</h1>
      <p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#334155;">Xin chào <strong>${safeName}</strong>,</p>
      <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">
        Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho địa chỉ email này. Tuy nhiên, tài khoản TripMate của bạn hiện được liên kết và đăng nhập trực tiếp qua <strong>${safeProviders}</strong> và chưa thiết lập mật khẩu riêng.
      </p>
      <p style="margin:0 0 24px;text-align:center;">
        <a href="${safeLoginUrl}" style="display:inline-block;background-color:#006ce4;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:13px 28px;border-radius:10px;">
          Đăng nhập bằng ${safeProviders}
        </a>
      </p>
      <p style="margin:0;font-size:13.5px;line-height:1.6;color:#475569;">
        Nếu bạn không yêu cầu khôi phục mật khẩu, bạn có thể yên tâm bỏ qua email này.
      </p>
    `,
  });

  const text = [
    `Xin chào ${params.fullName || "bạn"},`,
    "",
    `Tài khoản TripMate của bạn hiện đăng nhập trực tiếp qua ${providerText} và chưa thiết lập mật khẩu riêng.`,
    `Vui lòng truy cập ${params.loginUrl} và chọn Tiếp tục với ${providerText}.`,
    "",
    "Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.",
  ].join("\n");

  try {
    await transport.sendMail({
      from,
      to: params.to,
      subject,
      text,
      html,
    });
  } catch (err) {
    const code =
      err && typeof err === "object" && "code" in err ? String(err.code) : "SMTP_ERROR";
    throw new MailDeliveryError(`Không thể gửi email (${code}).`);
  }
}
