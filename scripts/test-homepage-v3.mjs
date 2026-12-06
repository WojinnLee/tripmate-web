import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import { testEnvironment } from "./with-test-db.mjs";
import {
  mariadb,
  connectionOptions,
  catalogSnapshot,
  snapshot,
} from "./db-tools.mjs";
import {
  Browser,
  sleep,
} from "../.agents/skills/design-taste-frontend/scripts/lib/cdp.mjs";
const env = await testEnvironment();
const base = "http://localhost:3115";
// Never send write tests to an unrelated process already occupying the test port.
await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once("error", () =>
    reject(new Error("Port 3115 is occupied; refusing to run write tests")),
  );
  probe.listen({ port: 3115, host: "::" }, () => probe.close(resolve));
});
const startDate = new Date(Date.now() + 7 * 86400000)
  .toISOString()
  .slice(0, 10);
const endDate = new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10);
env.APP_ORIGIN = base;
env.NODE_ENV = "production";
env.GEMINI_API_KEY = "";
const db = await mariadb.createConnection({
  ...connectionOptions,
  database: env.DATABASE_NAME,
});
assert.equal(
  (await db.query("SELECT DATABASE() name"))[0].name,
  env.TEST_DATABASE_NAME,
);
const before = catalogSnapshot(await snapshot(db));
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-p", "3115"],
  { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
);
let logs = "";
server.stdout.on("data", (b) => (logs += b));
server.stderr.on("data", (b) => (logs += b));
const results = [];
let completed = false;
let browser;
const check = (name, value) => {
  assert.ok(value, name);
  results.push(name);
  console.log("PASS " + name);
};
async function call(path, method = "GET", input, cookie, expected = 200) {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(method !== "GET"
        ? {
          Origin: base,
          "X-TripMate-CSRF": "1",
          "Content-Type": "application/json",
        }
        : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  const body = await r.json();
  assert.equal(r.status, expected, `${method} ${path}: ${body.message}`);
  return { r, body, data: body.data };
}
try {
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch { }
    await sleep(250);
  }
  const email = "v3-" + randomUUID() + "@example.test",
    password = randomBytes(6).toString("hex");
  const registered = await call(
    "/api/auth/register",
    "POST",
    { email, password, fullName: "Homepage V3 Test" },
    undefined,
    201,
  );
  check(
    "register does not create session",
    !registered.r.headers.get("set-cookie"),
  );
  await call(
    "/api/auth/register",
    "POST",
    { email, password, fullName: "Duplicate" },
    undefined,
    409,
  );
  await call(
    "/api/auth/login",
    "POST",
    { email, password: "incorrect-password" },
    undefined,
    401,
  );
  const login = await call("/api/auth/login", "POST", { email, password });
  const cookie = login.r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  check(
    "login cookie HttpOnly",
    login.r.headers.get("set-cookie").includes("HttpOnly"),
  );
  check(
    "session refresh",
    (await call("/api/auth/me", "GET", undefined, cookie)).data.email === email,
  );
  await call("/api/users/me", "GET", undefined, cookie);
  await call(
    "/api/users/me",
    "PATCH",
    { fullName: "Updated V3", phone: "0901234567" },
    cookie,
  );
  await call("/api/users/me", "PATCH", { role: "ADMIN" }, cookie, 400);
  await call("/api/admin/dashboard", "GET", undefined, cookie, 403);
  const csrf = await fetch(base + "/api/auth/logout", {
    method: "POST",
    headers: { Cookie: cookie },
  });
  check("CSRF enforced", csrf.status === 403);
  const input = {
    destinationId: 1,
    startDate: startDate,
    endDate: endDate,
    interests: ["Văn hóa", "Ẩm thực"],
    style: "Cân bằng",
    group: "Cặp đôi",
    adults: 2,
    children: 0,
    budget: "4000000",
    requirements: "Đi lại ít",
    description: "Huế 3 ngày cho 2 người",
  };
  const suggestion = (await call("/api/trips/suggestions", "POST", input)).data;
  const placeIds = suggestion.days.flatMap((d) =>
    d.items.map((i) => i.placeId),
  );
  check(
    "MySQL suggestion: actual places, 3 days, no duplicate places",
    suggestion.days.length === 3 &&
    placeIds.length > 0 &&
    new Set(placeIds).size === placeIds.length,
  );
  const [verified] = await db.query(
    "SELECT COUNT(*) n FROM places WHERE destination_id=1 AND id IN (?)",
    [placeIds],
  );
  check(
    "all suggested IDs belong to destination",
    Number(verified.n) === placeIds.length,
  );
  const payload = {
    requestId: randomUUID(),
    title: "V3 atomic itinerary",
    destinationId: 1,
    startDate: input.startDate,
    endDate: input.endDate,
    estimatedBudget: input.budget,
    itinerary: suggestion.days,
  };
  const parallel = await Promise.all([
    call("/api/trips", "POST", payload, cookie, 201),
    call("/api/trips", "POST", payload, cookie, 201),
  ]);
  check(
    "concurrent save idempotency",
    parallel[0].data.id === parallel[1].data.id,
  );
  check(
    "all days and activities saved atomically",
    parallel[0].data.days.flatMap((d) => d.items).length === placeIds.length,
  );
  await call(
    "/api/trips",
    "POST",
    { ...payload, title: "Changed body" },
    cookie,
    409,
  );
  await call(
    `/api/trips/${parallel[0].data.id}`,
    "PATCH",
    { description: "Updated description" },
    cookie,
  );
  const replay = await call("/api/trips", "POST", payload, cookie, 201);
  check(
    "description edits retain idempotency receipt",
    replay.data.id === parallel[0].data.id,
  );
  const [countBefore] = await db.query(
    "SELECT COUNT(*) n FROM trips WHERE owner_id=?",
    [registered.data.id],
  );
  const invalid = structuredClone(payload);
  invalid.requestId = randomUUID();
  invalid.itinerary[1].items[0].placeId = 2147483647;
  await call("/api/trips", "POST", invalid, cookie, 409);
  const [countAfter] = await db.query(
    "SELECT COUNT(*) n FROM trips WHERE owner_id=?",
    [registered.data.id],
  );
  check(
    "invalid itinerary leaves no partial trip",
    countBefore.n === countAfter.n,
  );
  await call(
    "/api/trips",
    "POST",
    {
      ...payload,
      requestId: randomUUID(),
      itinerary: suggestion.days.slice(1),
    },
    cookie,
    409,
  );
  await call(
    "/api/trips/suggestions",
    "POST",
    { ...input, startDate: "2000-01-01" },
    undefined,
    400,
  );
  await call("/api/bookings", "GET", undefined, cookie);
  await call("/api/trips", "GET", undefined, cookie);
  await call("/api/auth/logout", "POST", undefined, cookie);
  await call("/api/auth/me", "GET", undefined, cookie, 401);
  check("auth/account negative and logout flows", true);
  browser = await Browser.launch();
  await mkdir(".local/homepage-v3", { recursive: true });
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
    await p.goto(base, { settleMs: 1000 });
    await until(
      () => document.querySelectorAll(".discovery-rail article").length > 0,
      "catalog",
    );
    check(
      `${width}: homepage no horizontal overflow`,
      await p.eval(() => document.documentElement.scrollWidth <= innerWidth),
    );
    await p.screenshot({
      path: `.local/homepage-v3/home-${width}.jpg`,
      fullPage: true,
    });
    await click(".account-login-button");
    check(
      `${width}: email-first entry`,
      await p.eval(
        () =>
          !document.querySelector("[name=password]") &&
          !document.querySelector(".account-dropdown") &&
          !document.querySelector(".search-form [name=search]"),
      ),
    );
    {
      await fill("[name=email]", "browser-" + randomUUID() + "@example.test");
      await click(".auth-email-action");
      await until(
        () => !!document.querySelector(".auth-registration-prompt"),
        "new email notice",
      );
      check(
        "new email requires explicit registration click",
        await p.eval(
          () =>
            !document.querySelector("[name=password]") &&
            document
              .querySelector(".auth-registration-prompt")
              .textContent.includes("Bạn chưa đăng ký"),
        ),
      );
      await click(".auth-registration-prompt button");
      await until(
        () =>
          document.querySelector(".auth-entry h2")?.textContent === "Đăng Ký",
        "registration box",
      );
      check(
        "registration retains social buttons",
        await p.eval(
          () =>
            document.querySelectorAll(".auth-providers button").length === 3,
        ),
      );
      await p.screenshot({ path: `.local/homepage-v3/register-compact-${width}.jpg` });
      check(`${width}: compact registration fits without scrolling`, await p.eval(() => { const dialog = document.querySelector('.auth-dialog'); return dialog.scrollHeight <= dialog.clientHeight + 1 && dialog.getBoundingClientRect().height < innerHeight; }));
      await fill("[name=password]", password);
      check(
        "registration requires only email and password",
        await p.eval(() => !document.querySelector("[name=fullName]")),
      );
      await click(".auth-email-action");
      await until(
        () =>
          document
            .querySelector(".auth-notice")
            .textContent.includes("Đăng ký thành công"),
        "inline signup",
      );
      check(
        "inline signup without assumed session",
        await p.eval(
          () =>
            !document.querySelector("[name=fullName]") &&
            document.querySelector(".auth-dialog").open,
        ),
      );
    }
    await fill("[name=email]", email);
    await click(".auth-email-action");
    await until(
      () => !!document.querySelector("[name=password]"),
      "existing email password",
    );
    await fill("[name=password]", password);
    await click(".auth-email-action");
    await until(() => !document.querySelector(".auth-dialog")?.open, "login");
    await p.goto(base);
    await until(
      () =>
        document
          .querySelector(".member-voucher-badge")
          ?.textContent.includes("Giảm Giá 5%"),
      "member voucher badge",
    );
    check(
      `${width}: member voucher badge shown after login`,
      await p.eval(
        () =>
          document
            .querySelector(".member-voucher-badge")
            ?.textContent.includes("Giảm Giá 5%") &&
          !document.querySelector(".catalog-auth-shortcut"),
      ),
    );
    await click(".account-trigger");
    check(
      `${width}: refreshed session + no ADMIN menu`,
      await p.eval(
        () =>
          document
            .querySelector(".account-dropdown")
            .textContent.includes("Updated V3") &&
          !document
            .querySelector(".account-dropdown")
            .textContent.includes("Quản trị hệ thống"),
      ),
    );
    if (width === 1440) {
      await click(".account-dropdown button");
      await until(
        () => !!document.querySelector(".account-panel input[name=fullName]"),
        "profile",
      );
      await fill(".account-panel input[name=phone]", "0901234568");
      await click(".account-panel button");
      await until(
        () =>
          document
            .querySelector(".account-panel")
            .textContent.includes("Đã cập nhật"),
        "profile save",
      );
      await click('[aria-label="Đóng tài khoản"]');
      await click(".account-trigger");
      await click(".account-dropdown button:nth-of-type(2)");
      await until(
        () =>
          document
            .querySelector(".account-panel")
            .textContent.includes("Bạn chưa có"),
        "bookings empty",
      );
      await click('[aria-label="Đóng tài khoản"]');
      await db.query("UPDATE users SET role='ADMIN' WHERE id=?", [
        registered.data.id,
      ]);
      await p.goto(base);
      await click(".account-trigger");
      check(
        "ADMIN-only menu visible",
        await p.eval(() =>
          document
            .querySelector(".account-dropdown")
            .textContent.includes("Quản trị hệ thống"),
        ),
      );
      await click(".account-dropdown button:nth-of-type(4)");
      await until(
        () =>
          document
            .querySelector(".account-panel")
            .textContent.includes("tài khoản"),
        "admin overview",
      );
      await click('[aria-label="Đóng tài khoản"]');
      await db.query("UPDATE users SET role='USER' WHERE id=?", [
        registered.data.id,
      ]);
      await p.goto(base);
      await p.eval(() => document.querySelector(".account-trigger").focus());
      await p.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "ArrowDown",
        code: "ArrowDown",
        windowsVirtualKeyCode: 40,
      });
      await sleep(100);
      check(
        "keyboard ArrowDown enters account menu",
        await p.eval(
          () => document.activeElement.closest(".account-dropdown") !== null,
        ),
      );
      await p.send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "Escape",
        code: "Escape",
        windowsVirtualKeyCode: 27,
      });
      await sleep(100);
      check(
        "Escape closes menu and restores focus",
        await p.eval(
          () =>
            !document.querySelector(".account-dropdown") &&
            document.activeElement.classList.contains("account-trigger"),
        ),
      );
      await click(".account-trigger");
    }
    await click(".account-dropdown button:nth-of-type(3)");
    await until(() => !!document.querySelector(".account-record"), "trip list");
    await click(".account-record button");
    await until(
      () =>
        document
          .querySelector(".account-panel")
          .textContent.includes("Chưa có dự toán"),
      "trip detail",
    );
    await click('[aria-label="Đóng tài khoản"]');
    await click(".planner-invitation button");
    await until(
      () => !!document.querySelector('.planner-group select option[value="1"]'),
      "destinations",
    );
    await fill(".planner-group select", "1");
    await fill(".planner-group input[type=date]", startDate);
    await fill(".planner-group label:last-child input[type=date]", endDate);
    await click(".planner-actions button:not([type])");
    await click(".interest-options button");
    await click(".planner-actions button:not([type])");
    await fill(
      ".planner-group textarea:last-of-type",
      "Tôi muốn đi Huế, thích ẩm thực và đi lại ít.",
    );
    await fill(".planner-group input[placeholder]", "4000000");
    await click(".planner-actions button:not([type])");
    await until(
      () => !!document.querySelector(".itinerary-item"),
      "suggestions",
    );
    await fill(".itinerary-item input", `Hành trình đã chỉnh ${width}`);
    await fill(".itinerary-item input[type=number]", "123456");
    const originalId = await p.eval(
      () => document.querySelector(".itinerary-item input").value,
    );
    await click(".planner-actions button[type=button]");
    await click(".planner-actions button:not([type])");
    check(
      `${width}: back retains edited itinerary`,
      (await p.eval(
        () => document.querySelector(".itinerary-item input").value,
      )) === originalId,
    );
    await click(".itinerary-item .panel-actions button:nth-child(2)");
    check(
      `${width}: reorder changes first activity`,
      (await p.eval(
        () => document.querySelector(".itinerary-item input").value,
      )) !== originalId,
    );
    await click(".itinerary-item .panel-actions button:nth-child(3)");
    await p.screenshot({ path: `.local/homepage-v3/planner-${width}.jpg` });
    check(
      `${width}: modal fits viewport`,
      await p.eval(() => {
        const d = document.querySelector(".planner-dialog");
        return (
          d.scrollWidth <= d.clientWidth &&
          d.getBoundingClientRect().width <= innerWidth
        );
      }),
    );
    await click(".planner-actions button:not([type])");
    await until(
      () =>
        document
          .querySelector(".planner-message")
          ?.textContent.includes("Đã lưu lịch trình"),
      "save",
    );
    check(`${width}: browser saves real itinerary`, true);
    await click('[aria-label="Đóng lập kế hoạch"]');
    await p.eval(() => {
      const original = window.fetch.bind(window);
      window.availabilityMetrics = { active: 0, max: 0, count: 0 };
      window.fetch = async (...args) => {
        const tracked = /\/availability\?|\/tickets$/.test(String(args[0]));
        const m = window.availabilityMetrics;
        if (tracked) {
          m.active++;
          m.count++;
          m.max = Math.max(m.max, m.active);
        }
        try {
          return await original(...args);
        } finally {
          if (tracked) m.active--;
        }
      };
    });
    await fill(".search-form [name=startDate]", startDate);
    await fill(".search-form [name=endDate]", endDate);
    await fill(".search-form [name=rooms]", "2");
    await click(".search-button");
    await until(
      () => !!document.querySelector(".availability strong"),
      "availability",
    );
    check(
      `${width}: availability response displayed`,
      await p.eval(
        () => document.querySelector(".availability").textContent.length > 0,
      ),
    );
    await p.screenshot({
      path: `.local/homepage-v3/search-${width}.jpg`,
      fullPage: true,
    });
    await click(".service-tabs a:nth-child(2)");
    await fill(".search-form [name=startDate]", startDate);
    await click(".search-button");
    await until(
      () => !!document.querySelector(".availability strong"),
      "restaurant availability",
    );
    await click(".service-tabs a:nth-child(3)");
    await click(".search-button");
    await until(
      () => !!document.querySelector(".availability strong"),
      "ticket availability",
    );
    await click(".account-trigger");
    check(
      `${width}: availability concurrency <= 2`,
      await p.eval(
        () =>
          window.availabilityMetrics.count > 0 &&
          window.availabilityMetrics.max <= 2,
      ),
    );
    await click(".account-dropdown button:last-of-type");
    await sleep(300);
    check(
      `${width}: logout refreshes navbar`,
      await p.eval(
        () =>
          !!document.querySelector(".account-login-button") &&
          !document.querySelector(".account-dropdown"),
      ),
    );
    check(`${width}: no browser runtime errors`, p.consoleErrors.length === 0);
    await p.close();
  }
  check(
    "crawler tables unchanged",
    JSON.stringify(catalogSnapshot(await snapshot(db))) ===
    JSON.stringify(before),
  );
  if (process.env.HOMEPAGE_INSPECT === "1") {
    const inspector = spawn(
      process.execPath,
      [
        ".agents/skills/design-taste-frontend/scripts/inspect.mjs",
        base,
        "--out",
        ".local/homepage-v3/inspection",
        "--widths",
        "1440,768,390",
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    let output = "";
    inspector.stdout.on("data", (data) => (output += data));
    inspector.stderr.on("data", (data) => (output += data));
    const [code] = await once(inspector, "exit");
    await writeFile(".local/homepage-v3/inspection.txt", output);
    console.log("Taste inspection exit", code, "(findings saved for review)");
  }
  completed = true;
} finally {
  if (browser) await browser.close();
  server.kill();
  await db.end();
  await writeFile(
    ".local/homepage-v3-results.json",
    JSON.stringify(
      { completed, passed: results.length, checks: results },
      null,
      2,
    ),
  );
  await writeFile(".local/homepage-v3-server.log", logs);
}
