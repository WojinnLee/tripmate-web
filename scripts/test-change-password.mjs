import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { mariadb, connectionOptions, snapshot, catalogSnapshot } from "./db-tools.mjs";
import { testEnvironment } from "./with-test-db.mjs";

const env = await testEnvironment();
const port = Number(process.env.CHANGE_PW_TEST_PORT || 3115);
const base = `http://localhost:${port}`;
env.APP_ORIGIN = base;
env.NODE_ENV = "production";
env.SESSION_SECRET ||= randomBytes(48).toString("base64url");

let server;
let db;
let passed = 0;
const suffix = randomUUID();
const initialPassword = "Ab12" + randomBytes(3).toString("hex");
const strongNewPassword = "NewPass#2026Ab";

async function check(label, action) {
  await action();
  passed++;
  console.log("PASS " + label);
}

async function call(path, { method = "GET", cookie, input, status = 200, headers = {} } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== "GET" ? { Origin: base, "X-TripMate-CSRF": "1" } : {}),
      ...(input === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body: input === undefined ? undefined : JSON.stringify(input),
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, status, `${method} ${path} expected ${status}, got ${response.status}`);
  assert.match(response.headers.get("content-type") ?? "", /application\/json/);
  const body = await response.json();
  assert.equal(body.success, status >= 200 && status < 300, path);
  assert.equal(
    /password_hash|token_hash|SESSION_SECRET|DATABASE_PASSWORD/.test(JSON.stringify(body)),
    false,
    "Sensitive fields leaked in response",
  );
  return { body, data: body.data, response };
}

function cookieFrom(response) {
  return response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

try {
  db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  const [selected] = await db.query("SELECT DATABASE() AS name");
  assert.match(selected.name, /^tripmate_test_\d+$/);
  await db.query("DELETE FROM auth_rate_limits");

  const backup = JSON.parse(await readFile(".local/backup.json", "utf8"));
  const expectedV1 = catalogSnapshot(JSON.parse(await readFile(backup.snapshot, "utf8")));

  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "--port", String(port)], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("Test server exited prematurely");
    try {
      const res = await fetch(base + "/api/places?limit=1", { signal: AbortSignal.timeout(1000) });
      if (res.status === 200) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(ready, "Test server did not start");

  const emailA = `changepw-a-${suffix}@example.test`;
  const emailB = `changepw-b-${suffix}@example.test`;
  const emailOAuth = `changepw-oauth-${suffix}@example.test`;

  await call("/api/auth/register", {
    method: "POST",
    input: { email: emailA, password: initialPassword, fullName: "User A" },
    status: 201,
  });
  await call("/api/auth/register", {
    method: "POST",
    input: { email: emailB, password: initialPassword, fullName: "User B" },
    status: 201,
  });

  const loginA1 = await call("/api/auth/login", {
    method: "POST",
    input: { email: emailA, password: initialPassword },
  });
  const cookieA1 = cookieFrom(loginA1.response);

  const loginA2 = await call("/api/auth/login", {
    method: "POST",
    input: { email: emailA, password: initialPassword },
  });
  const cookieA2 = cookieFrom(loginA2.response);

  const loginB = await call("/api/auth/login", {
    method: "POST",
    input: { email: emailB, password: initialPassword },
  });
  const cookieB = cookieFrom(loginB.response);

  await check("TC-A10.6 unauthenticated request returns 401", async () => {
    await call("/api/auth/change-password", {
      method: "POST",
      input: {
        currentPassword: initialPassword,
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword,
      },
      status: 401,
    });
  });

  await check("TC-A10.10 CSRF protection enforced on change-password", async () => {
    await call("/api/auth/change-password", {
      method: "POST",
      cookie: cookieA1,
      input: {
        currentPassword: initialPassword,
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword,
      },
      headers: { "X-TripMate-CSRF": "" },
      status: 403,
    });
  });

  await check("TC-A10.7 reject tampering with extra userId/email fields (cannot change another account)", async () => {
    await call("/api/auth/change-password", {
      method: "POST",
      cookie: cookieA1,
      input: {
        userId: loginB.data.id,
        currentPassword: initialPassword,
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword,
      },
      status: 400,
    });
    // User B still logs in with initial password
    await call("/api/auth/login", {
      method: "POST",
      input: { email: emailB, password: initialPassword },
    });
  });

  await check("TC-A10.2 wrong current password rejected", async () => {
    const res = await call("/api/auth/change-password", {
      method: "POST",
      cookie: cookieA1,
      input: {
        currentPassword: "WrongPassword1",
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword,
      },
      status: 400,
    });
    assert.equal(res.body.error.code, "INVALID_CURRENT_PASSWORD");
  });

  await check("TC-A10.3 weak / non-compliant new passwords rejected", async () => {
    for (const bad of ["short1A", "lowercase123", "UPPERCASE123", "NoDigitsHere", "Has Space1A"]) {
      await call("/api/auth/change-password", {
        method: "POST",
        cookie: cookieA1,
        input: {
          currentPassword: initialPassword,
          newPassword: bad,
          confirmPassword: bad,
        },
        status: 400,
      });
    }
  });

  await check("TC-A10.4 mismatched confirmPassword rejected", async () => {
    await call("/api/auth/change-password", {
      method: "POST",
      cookie: cookieA1,
      input: {
        currentPassword: initialPassword,
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword + "x",
      },
      status: 400,
    });
  });

  await check("TC-A10.5 new password matching current password rejected", async () => {
    // Use a compliant initial password on User B to verify same-password rejection too
    await call("/api/auth/change-password", {
      method: "POST",
      cookie: cookieB,
      input: {
        currentPassword: initialPassword,
        newPassword: "CompliantPass1",
        confirmPassword: "CompliantPass1",
      },
      status: 200,
    });
    const loginBNew = await call("/api/auth/login", {
      method: "POST",
      input: { email: emailB, password: "CompliantPass1" },
    });
    await call("/api/auth/change-password", {
      method: "POST",
      cookie: cookieFrom(loginBNew.response),
      input: {
        currentPassword: "CompliantPass1",
        newPassword: "CompliantPass1",
        confirmPassword: "CompliantPass1",
      },
      status: 400,
    });
  });

  await check("TC-A10.1 & TC-A10.8 & TC-A10.10 successful password change rotates session, revokes old sessions, updates audit timestamp, and never leaks password_hash", async () => {
    const res = await call("/api/auth/change-password", {
      method: "POST",
      cookie: cookieA1,
      input: {
        currentPassword: initialPassword,
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword,
      },
      status: 200,
    });
    assert.equal(res.data.changed, true);
    assert.equal(res.data.sessionsRotated, true);
    assert.ok(Date.parse(res.data.passwordChangedAt) > 0);

    const rotatedCookieA1 = cookieFrom(res.response);
    assert.ok(rotatedCookieA1, "Expected rotated session cookie");

    // Pre-change cookies (same session before rotation AND second device session) are both revoked
    await call("/api/auth/me", { cookie: cookieA1, status: 401 });
    await call("/api/auth/me", { cookie: cookieA2, status: 401 });

    // Rotated session stays authenticated
    const me = await call("/api/auth/me", { cookie: rotatedCookieA1, status: 200 });
    assert.equal(me.data.email, emailA);
    assert.equal(me.data.hasPassword, true);
    assert.ok(me.data.passwordChangedAt);

    // Old password rejected, new password accepted
    await call("/api/auth/login", {
      method: "POST",
      input: { email: emailA, password: initialPassword },
      status: 401,
    });
    await call("/api/auth/login", {
      method: "POST",
      input: { email: emailA, password: strongNewPassword },
      status: 200,
    });

    // DB audit timestamp & hash stored
    const [dbRow] = await db.query(
      "SELECT password_hash, password_changed_at FROM users WHERE email = ?",
      [emailA],
    );
    assert.ok(dbRow.password_changed_at);
    assert.ok(dbRow.password_hash.startsWith("$argon2id$"));
  });

  await check("TC-A10.9 consecutive brute-force change-password attempts hit rate limit (429)", async () => {
    const emailRate = `changepw-rate-${suffix}@example.test`;
    await call("/api/auth/register", {
      method: "POST",
      input: { email: emailRate, password: initialPassword, fullName: "Rate User" },
      status: 201,
    });
    const loginRate = await call("/api/auth/login", {
      method: "POST",
      input: { email: emailRate, password: initialPassword },
    });
    const rateCookie = cookieFrom(loginRate.response);
    for (let i = 0; i < 5; i++) {
      await call("/api/auth/change-password", {
        method: "POST",
        cookie: rateCookie,
        input: {
          currentPassword: "WrongCurrent1",
          newPassword: strongNewPassword,
          confirmPassword: strongNewPassword,
        },
        status: 400,
      });
    }
    const limited = await call("/api/auth/change-password", {
      method: "POST",
      cookie: rateCookie,
      input: {
        currentPassword: "WrongCurrent1",
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword,
      },
      status: 429,
    });
    assert.equal(limited.body.error.code, "RATE_LIMITED");
  });

  await check("TC-A10 OAuth-only user (has_password=false) cannot use email login or change-password", async () => {
    await call("/api/auth/register", {
      method: "POST",
      input: { email: emailOAuth, password: initialPassword, fullName: "OAuth User" },
      status: 201,
    });
    const loginOAuth = await call("/api/auth/login", {
      method: "POST",
      input: { email: emailOAuth, password: initialPassword },
    });
    const oauthCookie = cookieFrom(loginOAuth.response);
    await db.query("UPDATE users SET has_password = 0 WHERE email = ?", [emailOAuth]);
    await db.query(
      "INSERT INTO user_oauth_accounts (user_id, provider, provider_account_id, email, created_at, updated_at) VALUES (?, 'google', ?, ?, NOW(3), NOW(3))",
      [loginOAuth.data.id, `g-${suffix}`, emailOAuth],
    );
    await call("/api/auth/login", {
      method: "POST",
      input: { email: emailOAuth, password: initialPassword },
      status: 401,
    });
    const res = await call("/api/auth/change-password", {
      method: "POST",
      cookie: oauthCookie,
      input: {
        currentPassword: initialPassword,
        newPassword: strongNewPassword,
        confirmPassword: strongNewPassword,
      },
      status: 400,
    });
    assert.equal(res.body.error.code, "OAUTH_ONLY_ACCOUNT");
  });

  const actualAfter = await snapshot(db);
  for (const name of Object.keys(expectedV1)) {
    assert.deepEqual(actualAfter[name], expectedV1[name], `V1 table changed: ${name}`);
  }
  console.log(`RESULT TC-A10: ${passed} PASS, 0 FAIL`);
} finally {
  server?.kill();
  await db?.end();
}
