import assert from "node:assert/strict";
import net from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { mariadb, connectionOptions, snapshot, catalogSnapshot } from "./db-tools.mjs";
import { testEnvironment } from "./with-test-db.mjs";
import {
  Browser,
  sleep,
} from "../.agents/skills/design-taste-frontend/scripts/lib/cdp.mjs";

const env = await testEnvironment();
const port = Number(process.env.UI_FEATURES_PORT || 3119);
const base = `http://localhost:${port}`;
env.APP_ORIGIN = base;
env.NODE_ENV = "production";
env.SESSION_SECRET ||= randomBytes(48).toString("base64url");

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
  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    let buffer = "";
    let inData = false;
    let current = { from: "", to: [] };
    socket.write("220 localhost ESMTP TripMateUI\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk;
      while (true) {
        if (inData) {
          const endIdx = buffer.indexOf("\r\n.\r\n");
          if (endIdx === -1) break;
          const rawBody = buffer.slice(0, endIdx);
          buffer = buffer.slice(endIdx + 5);
          inData = false;
          messages.push({
            from: current.from,
            to: [...current.to],
            decoded: decodeQuotedPrintable(rawBody),
          });
          socket.write("250 2.0.0 Ok\r\n");
          continue;
        }
        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) break;
        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO")) socket.write("250-localhost\r\n250 SIZE 10485760\r\n");
        else if (upper.startsWith("MAIL FROM:")) {
          current = { from: line.slice(10).trim(), to: [] };
          socket.write("250 2.1.0 Ok\r\n");
        } else if (upper.startsWith("RCPT TO:")) {
          current.to.push(line.slice(8).trim());
          socket.write("250 2.1.5 Ok\r\n");
        } else if (upper === "DATA") {
          inData = true;
          socket.write("354 Start mail input\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 Bye\r\n");
          socket.end();
        } else {
          socket.write("250 Ok\r\n");
        }
      }
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      resolve({
        port: server.address().port,
        messages,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

let smtp;
let server;
let browser;
let db;
let passed = 0;
const suffix = randomUUID();
const initialPassword = "Ab12" + randomBytes(3).toString("hex");
const changedPassword = "UiChanged#2026A";
const resetPassword = "UiReset#2026B";

async function check(label, cond) {
  assert.ok(cond, label);
  passed++;
  console.log("PASS " + label);
}

try {
  db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  const [selected] = await db.query("SELECT DATABASE() AS name");
  assert.match(selected.name, /^tripmate_test_\d+$/);
  await db.query("DELETE FROM auth_rate_limits");

  const backup = JSON.parse(await readFile(".local/backup.json", "utf8"));
  const expectedV1 = catalogSnapshot(JSON.parse(await readFile(backup.snapshot, "utf8")));

  smtp = await startLocalSmtpServer();
  server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "--port", String(port)],
    {
      env: {
        ...env,
        SMTP_HOST: "127.0.0.1",
        SMTP_PORT: String(smtp.port),
        SMTP_SECURE: "false",
        SMTP_FROM: "TripMate <no-reply@tripmate.local>",
        SMTP_USER: "",
        SMTP_PASS: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("Server exited prematurely");
    try {
      const res = await fetch(base + "/api/places?limit=1", { signal: AbortSignal.timeout(1000) });
      if (res.status === 200) {
        ready = true;
        break;
      }
    } catch {}
    await sleep(200);
  }
  assert.ok(ready, "Test server did not start");

  // Register a clean user via API
  const userEmail = `ui-features-${suffix}@example.test`;
  const regRes = await fetch(base + "/api/auth/register", {
    method: "POST",
    headers: {
      Origin: base,
      "X-TripMate-CSRF": "1",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email: userEmail, password: initialPassword, fullName: "UI Test User" }),
  });
  assert.equal(regRes.status, 201);

  await mkdir("docs/testing/screenshots", { recursive: true });
  browser = await Browser.launch();

  let currentPassword = initialPassword;

  for (const [width, height] of [
    [1440, 900],
    [768, 1024],
    [390, 844],
  ]) {
    const p = await browser.newPage({ width, height });
    const click = async (selector) => {
      await p.eval((s) => {
        const el = document.querySelector(s);
        if (!el) throw Error("Missing selector " + s);
        el.click();
      }, selector);
      await sleep(200);
    };
    const fill = async (selector, value) => {
      await p.eval(
        ({ selector, value }) => {
          const el = document.querySelector(selector);
          if (!el) throw Error("Missing field " + selector);
          const proto =
            el.tagName === "SELECT"
              ? HTMLSelectElement.prototype
              : el.tagName === "TEXTAREA"
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
          el.dispatchEvent(
            new Event(el.tagName === "SELECT" ? "change" : "input", {
              bubbles: true,
            }),
          );
        },
        { selector, value },
      );
    };
    const until = async (fn, label) => {
      for (let i = 0; i < 100; i++) {
        if (await p.eval(fn)) return;
        await sleep(100);
      }
      throw Error("Timeout " + label);
    };

    // 1. Search Sorting UI (TC-B08)
    await p.goto(
      `${base}/?service=hotels&region=${encodeURIComponent("Đà Nẵng")}&page=2#catalog`,
      { settleMs: 1200 },
    );
    await until(
      () =>
        !!document.querySelector("#catalog-sort") &&
        document.querySelectorAll(".catalog-section .place-card").length > 0,
      "catalog sort ready",
    );
    await fill("#catalog-sort", "price_asc");
    await until(
      () =>
        window.location.search.includes("sort=price_asc") &&
        window.location.search.includes("page=1") &&
        document.querySelectorAll(".catalog-section .place-card").length > 0 &&
        !document.querySelector(".catalog-section .skeleton-card"),
      "sorted results loaded",
    );
    await p.eval(() => {
      document.querySelector("#catalog")?.scrollIntoView({ block: "start" });
    });
    await sleep(300);
    const sortCheck = await p.eval(() => ({
      search: window.location.search,
      region: new URLSearchParams(window.location.search).get("region"),
      sort: new URLSearchParams(window.location.search).get("sort"),
      page: new URLSearchParams(window.location.search).get("page"),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    check(
      `${width}: search sorting preserves region & resets to page 1 with 0px overflow (${JSON.stringify(sortCheck)})`,
      sortCheck.sort === "price_asc" &&
        sortCheck.page === "1" &&
        sortCheck.region === "Đà Nẵng" &&
        sortCheck.scrollWidth <= sortCheck.innerWidth,
    );
    await p.screenshot({ path: `docs/testing/screenshots/search-sorting-${width}.png` });

    // 2. Login modal -> Forgot Password link + Change Password UI (TC-A10)
    await click(".account-login-button");
    await until(() => !!document.querySelector("[name=email]"), "auth modal");
    await fill("[name=email]", userEmail);
    await click(".auth-email-action");
    await until(() => !!document.querySelector("[name=password]"), "login password stage");
    check(
      `${width}: login form shows Quên mật khẩu? link`,
      await p.eval(() => !!document.querySelector('a.auth-forgot-link[href*="/forgot-password"]')),
    );
    await fill("[name=password]", currentPassword);
    await click(".auth-email-action");
    await until(() => !document.querySelector(".auth-dialog")?.open, "logged in");

    await click(".account-trigger");
    await until(() => !!document.querySelector(".account-dropdown"), "account dropdown");
    await p.eval(() => {
      const btns = Array.from(document.querySelectorAll(".account-dropdown button"));
      const target = btns.find((b) => b.textContent?.includes("Cài đặt & Bảo mật"));
      if (!target) throw Error("Missing Cài đặt & Bảo mật button");
      target.click();
    });
    await until(() => !!document.querySelector("#sec-current-password"), "security settings view");
    await fill("#sec-current-password", currentPassword);
    await fill("#sec-new-password", changedPassword);
    await fill("#sec-confirm-password", changedPassword);
    await p.eval(() => {
      const toggle = document.querySelector(".pw-toggle-btn");
      if (toggle) toggle.click();
    });
    await sleep(200);
    check(
      `${width}: change password modal fits viewport with 0px overflow & strength meter`,
      await p.eval(() => {
        const dialog = document.querySelector(".account-dialog");
        const strength = document.querySelector(".pw-strength-label")?.textContent ?? "";
        const newType = document.querySelector("#sec-new-password")?.getAttribute("type");
        return (
          dialog &&
          dialog.scrollWidth <= dialog.clientWidth + 1 &&
          document.documentElement.scrollWidth <= window.innerWidth &&
          strength.includes("Mạnh") &&
          newType === "password" // toggled current-password only
        );
      }),
    );
    await p.screenshot({ path: `docs/testing/screenshots/account-security-${width}.png` });

    if (width === 1440) {
      await click(".sec-form button[type=submit]");
      await until(
        () =>
          document.querySelector(".account-panel")?.textContent?.includes("Đổi mật khẩu thành công"),
        "change password success banner",
      );
      currentPassword = changedPassword;
      check("1440: UI change password succeeded", true);
    }

    await click('[aria-label="Đóng tài khoản"]');
    await click(".account-trigger");
    await click(".account-dropdown button:last-of-type");
    await until(() => !!document.querySelector(".account-login-button"), "logged out");

    // 3. Forgot Password & Reset Password UI (TC-A11)
    await p.goto(`${base}/forgot-password`, { settleMs: 800 });
    await until(() => !!document.querySelector("#forgot-email"), "forgot page");
    await fill("#forgot-email", userEmail);
    check(
      `${width}: forgot password page has 0px horizontal overflow`,
      await p.eval(() => document.documentElement.scrollWidth <= window.innerWidth),
    );
    await p.screenshot({ path: `docs/testing/screenshots/forgot-password-${width}.png` });

    const beforeMailCount = smtp.messages.length;
    await db.query("DELETE FROM auth_rate_limits");
    await click(".auth-page-submit");
    await until(
      () =>
        document
          .querySelector(".auth-page-alert.is-success")
          ?.textContent?.includes("Đã tiếp nhận yêu cầu"),
      "forgot password submitted",
    );
    assert.equal(smtp.messages.length, beforeMailCount + 1);
    const match = smtp.messages
      .at(-1)
      .decoded.match(/\/reset-password\?token=([A-Za-z0-9%._-]+)/);
    assert.ok(match, "Reset link missing in email");
    const resetToken = decodeURIComponent(match[1]);

    // Open reset password page with valid token
    await p.goto(`${base}/reset-password?token=${encodeURIComponent(resetToken)}`, {
      settleMs: 1000,
    });
    await until(() => !!document.querySelector("#reset-new-password"), "reset form ready");
    await fill("#reset-new-password", resetPassword);
    await fill("#reset-confirm-password", resetPassword);
    check(
      `${width}: reset password page strips URL token & fits with 0px overflow`,
      await p.eval(
        () =>
          !window.location.search.includes("token=") &&
          document.documentElement.scrollWidth <= window.innerWidth &&
          (document.querySelector(".pw-strength-label")?.textContent ?? "").includes("Mạnh"),
      ),
    );
    await p.screenshot({ path: `docs/testing/screenshots/reset-password-${width}.png` });

    if (width === 1440) {
      await click(".auth-page-submit");
      await until(
        () =>
          document
            .querySelector(".auth-page-alert.is-success")
            ?.textContent?.includes("Đặt lại mật khẩu thành công"),
        "reset password completed",
      );
      currentPassword = resetPassword;
      check("1440: UI reset password completed", true);

      // Verify invalid token state
      await p.goto(`${base}/reset-password?token=invalid_bad_token_1234567890`, {
        settleMs: 800,
      });
      await until(
        () =>
          document
            .querySelector(".auth-page-alert.is-error")
            ?.textContent?.includes("Liên kết không khả dụng"),
        "invalid token screen",
      );
      check("1440: invalid reset token renders error state cleanly", true);
    }

    check(`${width}: zero console/runtime errors`, p.consoleErrors.length === 0);
    await p.close();
  }

  const actualAfter = await snapshot(db);
  for (const name of Object.keys(expectedV1)) {
    assert.deepEqual(actualAfter[name], expectedV1[name], `V1 table changed: ${name}`);
  }
  console.log(`RESULT UI-FEATURES: ${passed} PASS, 0 FAIL`);
} finally {
  if (browser) await browser.close();
  server?.kill();
  await smtp?.close();
  await db?.end();
}
