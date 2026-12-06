import assert from "node:assert/strict";
import net from "node:net";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { mariadb, connectionOptions, snapshot, catalogSnapshot } from "./db-tools.mjs";
import { testEnvironment } from "./with-test-db.mjs";

const baseEnv = await testEnvironment();
const port = Number(process.env.FORGOT_PW_TEST_PORT || 3116);
const unconfiguredPort = Number(process.env.FORGOT_PW_UNCONFIG_PORT || 3117);
const base = `http://localhost:${port}`;
const unconfiguredBase = `http://localhost:${unconfiguredPort}`;

function decodeQuotedPrintable(input) {
  const unfolded = input.replace(/=\r?\n/g, "");
  const bytes = [];
  for (let i = 0; i < unfolded.length; i++) {
    if (unfolded[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = unfolded.charCodeAt(i);
      if (code < 128) bytes.push(code);
      else bytes.push(...Buffer.from(unfolded[i], "utf8"));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function startLocalSmtpServer() {
  const messages = [];
  let failMode = false;

  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    let buffer = "";
    let inData = false;
    let current = { from: "", to: [] };

    socket.write("220 localhost ESMTP TripMateTest\r\n");

    socket.on("data", (chunk) => {
      buffer += chunk;
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf("\r\n.\r\n");
          if (endIdx === -1) {
            break;
          }
          const rawBody = buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          messages.push({
            from: current.from,
            to: [...current.to],
            raw: rawBody,
            decoded: decodeQuotedPrintable(rawBody),
          });
          socket.write("250 2.0.0 Ok: queued\r\n");
          continue;
        }

        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();

        if (upper.startsWith("EHLO")) {
          socket.write("250-localhost\r\n250 SIZE 10485760\r\n");
        } else if (upper.startsWith("HELO")) {
          socket.write("250 localhost\r\n");
        } else if (upper.startsWith("MAIL FROM:")) {
          current = { from: line.slice(10).trim(), to: [] };
          socket.write("250 2.1.0 Ok\r\n");
        } else if (upper.startsWith("RCPT TO:")) {
          if (failMode) {
            socket.write("451 4.3.0 Temporary SMTP failure for test\r\n");
          } else {
            current.to.push(line.slice(8).trim());
            socket.write("250 2.1.5 Ok\r\n");
          }
        } else if (upper === "DATA") {
          inData = true;
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper === "RSET") {
          current = { from: "", to: [] };
          socket.write("250 2.0.0 Ok\r\n");
        } else if (upper === "NOOP") {
          socket.write("250 2.0.0 Ok\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 2.0.0 Bye\r\n");
          socket.end();
        } else {
          socket.write("500 5.5.2 Syntax error\r\n");
        }
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        messages,
        setFailMode(flag) {
          failMode = flag;
        },
        close() {
          return new Promise((res) => server.close(() => res()));
        },
      });
    });
  });
}

async function startServer(portNum, envOverrides, logs) {
  const origin = `http://localhost:${portNum}`;
  const child = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--port", String(portNum)],
    {
      env: {
        ...baseEnv,
        APP_ORIGIN: origin,
        NODE_ENV: "production",
        SESSION_SECRET: baseEnv.SESSION_SECRET || randomBytes(48).toString("base64url"),
        ...envOverrides,
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout.on("data", (d) => logs.push(String(d)));
  child.stderr.on("data", (d) => logs.push(String(d)));
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error("Server exited prematurely");
    try {
      const res = await fetch(`${origin}/api/places?limit=1`, { signal: AbortSignal.timeout(1000) });
      if (res.status === 200) return child;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("Server did not become ready");
}

async function call(origin, path, { method = "GET", cookie, input, status = 200, headers = {} } = {}) {
  const response = await fetch(origin + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== "GET" ? { Origin: origin, "X-TripMate-CSRF": "1" } : {}),
      ...(input === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: input === undefined ? undefined : JSON.stringify(input),
    signal: AbortSignal.timeout(20000),
  });
  const body = await response.json();
  if (response.status !== status) {
    console.error("Unexpected response body:", JSON.stringify(body));
  }
  assert.equal(response.status, status, `${method} ${path} expected ${status}, got ${response.status}`);
  assert.equal(body.success, status >= 200 && status < 300, path);
  assert.equal(
    /password_hash|token_hash|SESSION_SECRET|DATABASE_PASSWORD|SMTP_PASS/.test(JSON.stringify(body)),
    false,
    "Sensitive fields leaked in JSON response",
  );
  return { body, data: body.data, response };
}

function cookieFrom(response) {
  return response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

function extractResetToken(decodedEmail) {
  const match = decodedEmail.match(/\/reset-password\?token=([A-Za-z0-9%._-]+)/);
  assert.ok(match, "Reset URL with token not found in email body");
  return decodeURIComponent(match[1]);
}

let smtp;
let server;
let unconfigServer;
let db;
let passed = 0;
const serverLogs = [];
const suffix = randomUUID();
const initialPassword = "Ab12" + randomBytes(3).toString("hex");
const resetNewPassword = "ResetPass#2026A";
const resetSecondPassword = "ResetPass#2026B";
const capturedRawTokens = [];

async function check(label, action) {
  await action();
  passed++;
  console.log("PASS " + label);
}

try {
  db = await mariadb.createConnection({ ...connectionOptions, database: baseEnv.DATABASE_NAME });
  const [selected] = await db.query("SELECT DATABASE() AS name");
  assert.match(selected.name, /^tripmate_test_\d+$/);
  await db.query("DELETE FROM auth_rate_limits");

  const backup = JSON.parse(await readFile(".local/backup.json", "utf8"));
  const expectedV1 = catalogSnapshot(JSON.parse(await readFile(backup.snapshot, "utf8")));

  smtp = await startLocalSmtpServer();

  server = await startServer(
    port,
    {
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: String(smtp.port),
      SMTP_SECURE: "false",
      SMTP_FROM: "TripMate Security <no-reply@tripmate.local>",
      SMTP_USER: "",
      SMTP_PASS: "",
      PASSWORD_RESET_TTL_MINUTES: "20",
    },
    serverLogs,
  );

  const userEmail = `forgot-user-${suffix}@example.test`;
  const missingEmail = `forgot-missing-${suffix}@example.test`;
  const oauthOnlyEmail = `forgot-oauth-${suffix}@example.test`;
  const hybridEmail = `forgot-hybrid-${suffix}@example.test`;
  const rateEmail = `forgot-rate-${suffix}@example.test`;

  await call(base, "/api/auth/register", {
    method: "POST",
    input: { email: userEmail, password: initialPassword, fullName: "Nguyen Van Forgot" },
    status: 201,
  });
  await call(base, "/api/auth/register", {
    method: "POST",
    input: { email: oauthOnlyEmail, password: initialPassword, fullName: "OAuth Only" },
    status: 201,
  });
  await call(base, "/api/auth/register", {
    method: "POST",
    input: { email: hybridEmail, password: initialPassword, fullName: "Hybrid OAuth" },
    status: 201,
  });
  await call(base, "/api/auth/register", {
    method: "POST",
    input: { email: rateEmail, password: initialPassword, fullName: "Rate User" },
    status: 201,
  });

  // Mark oauthOnlyEmail as OAuth-only (has_password=0) + Google link; hybridEmail keeps has_password=1 + Google link
  const [oauthUserRow] = await db.query("SELECT id FROM users WHERE email = ?", [oauthOnlyEmail]);
  await db.query("UPDATE users SET has_password = 0 WHERE id = ?", [oauthUserRow.id]);
  await db.query(
    "INSERT INTO user_oauth_accounts (user_id, provider, provider_account_id, email, created_at, updated_at) VALUES (?, 'google', ?, ?, NOW(3), NOW(3))",
    [oauthUserRow.id, `google-only-${suffix}`, oauthOnlyEmail],
  );
  const [hybridUserRow] = await db.query("SELECT id FROM users WHERE email = ?", [hybridEmail]);
  await db.query(
    "INSERT INTO user_oauth_accounts (user_id, provider, provider_account_id, email, created_at, updated_at) VALUES (?, 'google', ?, ?, NOW(3), NOW(3))",
    [hybridUserRow.id, `google-hybrid-${suffix}`, hybridEmail],
  );

  let validToken1 = "";

  await check("TC-A11.1 & TC-A11.12 registered email receives real SMTP email with branding, and DB stores only SHA-256 token_hash", async () => {
    const beforeCount = smtp.messages.length;
    const res = await call(base, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: userEmail },
      headers: { "X-Forwarded-For": "203.0.113.10" },
    });
    assert.equal(res.data.accepted, true);
    assert.equal(smtp.messages.length, beforeCount + 1);

    const msg = smtp.messages.at(-1);
    assert.ok(msg.to.some((addr) => addr.includes(userEmail)));
    assert.match(msg.decoded, /TripMate/);
    assert.match(msg.decoded, /20 phút/);

    validToken1 = extractResetToken(msg.decoded);
    capturedRawTokens.push(validToken1);
    assert.ok(validToken1.length >= 32);

    const expectedHash = createHash("sha256").update(validToken1).digest("hex");
    const [u] = await db.query("SELECT id FROM users WHERE email = ?", [userEmail]);
    const rows = await db.query(
      "SELECT token_hash, expires_at, used_at, revoked_at FROM password_reset_tokens WHERE user_id = ?",
      [u.id],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].token_hash, expectedHash);
    assert.notEqual(rows[0].token_hash, validToken1);
    assert.equal(rows[0].used_at, null);
    assert.equal(rows[0].revoked_at, null);
  });

  await check("TC-A11.2 non-existent email returns identical generic message and sends 0 emails", async () => {
    const beforeCount = smtp.messages.length;
    const validRes = await call(base, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: missingEmail },
      headers: { "X-Forwarded-For": "203.0.113.11" },
    });
    assert.equal(validRes.data.accepted, true);
    assert.equal(
      validRes.data.message,
      "Nếu email này đã được đăng ký, chúng tôi sẽ gửi hướng dẫn đặt lại mật khẩu.",
    );
    assert.equal(smtp.messages.length, beforeCount);
  });

  await check("TC-A11.6 wrong / forged token rejected (400)", async () => {
    await call(base, "/api/auth/reset-password/verify", {
      method: "POST",
      input: { token: "forged-invalid-token-" + randomBytes(16).toString("hex") },
      status: 400,
    });
    await call(base, "/api/auth/reset-password", {
      method: "POST",
      input: {
        token: "forged-invalid-token-" + randomBytes(16).toString("hex"),
        newPassword: resetNewPassword,
        confirmPassword: resetNewPassword,
      },
      status: 400,
    });
  });

  await check("TC-A11.7 consecutive forgot-password requests revoke old token and issue new valid token", async () => {
    const res = await call(base, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: userEmail },
      headers: { "X-Forwarded-For": "203.0.113.12" },
    });
    assert.equal(res.data.accepted, true);

    const validToken2 = extractResetToken(smtp.messages.at(-1).decoded);
    capturedRawTokens.push(validToken2);
    assert.notEqual(validToken2, validToken1);

    // Token #1 was revoked
    await call(base, "/api/auth/reset-password/verify", {
      method: "POST",
      input: { token: validToken1 },
      status: 400,
    });
    await call(base, "/api/auth/reset-password", {
      method: "POST",
      input: {
        token: validToken1,
        newPassword: resetNewPassword,
        confirmPassword: resetNewPassword,
      },
      status: 400,
    });

    // Token #2 verifies
    const verified = await call(base, "/api/auth/reset-password/verify", {
      method: "POST",
      input: { token: validToken2 },
      status: 200,
    });
    assert.equal(verified.data.valid, true);
    validToken1 = validToken2;
  });

  await check("TC-A11.3 & TC-A11.5 & TC-A11.11 valid token resets password once (race-safe), revokes old sessions, and rejects reuse", async () => {
    // Log in before reset to establish an active session
    const preLogin = await call(base, "/api/auth/login", {
      method: "POST",
      input: { email: userEmail, password: initialPassword },
    });
    const oldSessionCookie = cookieFrom(preLogin.response);
    await call(base, "/api/auth/me", { cookie: oldSessionCookie, status: 200 });

    // Concurrent parallel double-submit: only 1 succeeds (200), 1 rejected (400)
    const [r1, r2] = await Promise.all([
      fetch(base + "/api/auth/reset-password", {
        method: "POST",
        headers: {
          Origin: base,
          "X-TripMate-CSRF": "1",
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.13",
        },
        body: JSON.stringify({
          token: validToken1,
          newPassword: resetNewPassword,
          confirmPassword: resetNewPassword,
        }),
      }),
      fetch(base + "/api/auth/reset-password", {
        method: "POST",
        headers: {
          Origin: base,
          "X-TripMate-CSRF": "1",
          "Content-Type": "application/json",
          "X-Forwarded-For": "203.0.113.14",
        },
        body: JSON.stringify({
          token: validToken1,
          newPassword: resetNewPassword,
          confirmPassword: resetNewPassword,
        }),
      }),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [200, 400]);

    // Old session revoked
    await call(base, "/api/auth/me", { cookie: oldSessionCookie, status: 401 });

    // Reuse of used token rejected
    await call(base, "/api/auth/reset-password/verify", {
      method: "POST",
      input: { token: validToken1 },
      status: 400,
    });
    await call(base, "/api/auth/reset-password", {
      method: "POST",
      input: {
        token: validToken1,
        newPassword: resetSecondPassword,
        confirmPassword: resetSecondPassword,
      },
      status: 400,
    });

    // Old password rejected, new password works
    await call(base, "/api/auth/login", {
      method: "POST",
      input: { email: userEmail, password: initialPassword },
      status: 401,
    });
    await call(base, "/api/auth/login", {
      method: "POST",
      input: { email: userEmail, password: resetNewPassword },
      status: 200,
    });
  });

  await check("TC-A11.4 expired token rejected on verify and reset", async () => {
    await call(base, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: userEmail },
      headers: { "X-Forwarded-For": "203.0.113.15" },
    });
    const expToken = extractResetToken(smtp.messages.at(-1).decoded);
    capturedRawTokens.push(expToken);
    const expHash = createHash("sha256").update(expToken).digest("hex");
    await db.query(
      "UPDATE password_reset_tokens SET expires_at = UTC_TIMESTAMP(3) - INTERVAL 5 MINUTE WHERE token_hash = ?",
      [expHash],
    );
    await call(base, "/api/auth/reset-password/verify", {
      method: "POST",
      input: { token: expToken },
      status: 400,
    });
    await call(base, "/api/auth/reset-password", {
      method: "POST",
      input: {
        token: expToken,
        newPassword: resetSecondPassword,
        confirmPassword: resetSecondPassword,
      },
      status: 400,
    });
  });

  await check("TC-A11.8 rate limit triggers 429 RATE_LIMITED for repeated requests on same email", async () => {
    for (let i = 0; i < 3; i++) {
      await call(base, "/api/auth/forgot-password", {
        method: "POST",
        input: { email: i % 2 === 0 ? rateEmail : `  ${rateEmail.toUpperCase()}  ` },
        headers: { "X-Forwarded-For": `203.0.113.${20 + i}` },
        status: 200,
      });
    }
    const limited = await call(base, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: rateEmail.toUpperCase() },
      headers: { "X-Forwarded-For": "203.0.113.25" },
      status: 429,
    });
    assert.equal(limited.body.error.code, "RATE_LIMITED");
  });

  await check("TC-A11.9 SMTP delivery failure returns 503 EMAIL_DELIVERY_FAILED and removes unused token", async () => {
    const failEmail = `forgot-fail-${suffix}@example.test`;
    await call(base, "/api/auth/register", {
      method: "POST",
      input: { email: failEmail, password: initialPassword, fullName: "Fail Email User" },
      status: 201,
    });
    const [u] = await db.query("SELECT id FROM users WHERE email = ?", [failEmail]);

    smtp.setFailMode(true);
    try {
      const res = await call(base, "/api/auth/forgot-password", {
        method: "POST",
        input: { email: failEmail },
        headers: { "X-Forwarded-For": "203.0.113.30" },
        status: 503,
      });
      assert.equal(res.body.error.code, "EMAIL_DELIVERY_FAILED");
      const rows = await db.query(
        "SELECT id FROM password_reset_tokens WHERE user_id = ? AND used_at IS NULL AND revoked_at IS NULL",
        [u.id],
      );
      assert.equal(rows.length, 0, "Orphan reset token should not remain after failed email delivery");
    } finally {
      smtp.setFailMode(false);
    }
  });

  await check("TC-A11.10 OAuth-only account gets guidance email without reset token; hybrid account resets cleanly preserving OAuth", async () => {
    const beforeCount = smtp.messages.length;
    const oauthRes = await call(base, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: oauthOnlyEmail },
      headers: { "X-Forwarded-For": "203.0.113.31" },
      status: 200,
    });
    assert.equal(
      oauthRes.data.message,
      "Nếu email này đã được đăng ký, chúng tôi sẽ gửi hướng dẫn đặt lại mật khẩu.",
    );
    assert.equal(smtp.messages.length, beforeCount + 1);
    const noticeMsg = smtp.messages.at(-1);
    assert.match(noticeMsg.decoded, /Google/);
    assert.doesNotMatch(noticeMsg.decoded, /\/reset-password\?token=/);

    const oauthTokenRows = await db.query(
      "SELECT id FROM password_reset_tokens WHERE user_id = ?",
      [oauthUserRow.id],
    );
    assert.equal(oauthTokenRows.length, 0);

    // Hybrid account (both password and Google OAuth) resets password and retains OAuth link
    await call(base, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: hybridEmail },
      headers: { "X-Forwarded-For": "203.0.113.32" },
      status: 200,
    });
    const hybridToken = extractResetToken(smtp.messages.at(-1).decoded);
    capturedRawTokens.push(hybridToken);
    await call(base, "/api/auth/reset-password", {
      method: "POST",
      input: {
        token: hybridToken,
        newPassword: resetNewPassword,
        confirmPassword: resetNewPassword,
      },
      status: 200,
    });
    const oauthLinks = await db.query(
      "SELECT provider FROM user_oauth_accounts WHERE user_id = ?",
      [hybridUserRow.id],
    );
    assert.equal(oauthLinks.length, 1);
    assert.equal(oauthLinks[0].provider, "google");
  });

  await check("TC-A11.12 no plaintext reset token or URL appears in server stdout/stderr logs", async () => {
    const joined = serverLogs.join("\n");
    for (const raw of capturedRawTokens) {
      assert.equal(joined.includes(raw), false, "Raw reset token leaked in server logs");
    }
    assert.equal(joined.includes("/reset-password?token="), false, "Reset link leaked in server logs");
  });

  await check("TC-A11 unconfigured SMTP returns 503 EMAIL_SERVICE_UNAVAILABLE without faking success", async () => {
    const unconfigLogs = [];
    unconfigServer = await startServer(
      unconfiguredPort,
      {
        SMTP_HOST: "",
        SMTP_USER: "",
        SMTP_PASS: "",
        SMTP_FROM: "",
      },
      unconfigLogs,
    );
    const res = await call(unconfiguredBase, "/api/auth/forgot-password", {
      method: "POST",
      input: { email: userEmail },
      headers: { "X-Forwarded-For": "203.0.113.40" },
      status: 503,
    });
    assert.equal(res.body.error.code, "EMAIL_SERVICE_UNAVAILABLE");
  });

  const actualAfter = await snapshot(db);
  for (const name of Object.keys(expectedV1)) {
    assert.deepEqual(actualAfter[name], expectedV1[name], `V1 table changed: ${name}`);
  }
  console.log(`RESULT TC-A11: ${passed} PASS, 0 FAIL`);
} finally {
  server?.kill();
  unconfigServer?.kill();
  await smtp?.close();
  await db?.end();
}
