import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import http from "node:http";
import { createServer } from "node:net";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { mariadb, connectionOptions, mainDatabase } from "./db-tools.mjs";
import { testEnvironment } from "./with-test-db.mjs";
import {
  Browser,
  sleep,
} from "../.agents/skills/design-taste-frontend/scripts/lib/cdp.mjs";

const env = await testEnvironment();
const port = Number(process.env.AI_TEST_PORT || 3116);
const base = `http://127.0.0.1:${port}`;
const hostGeminiKey = process.env.GEMINI_API_KEY?.trim() || "";

async function ensurePortFree(targetPort) {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () =>
      reject(new Error(`Port ${targetPort} is occupied; refusing to run AI tests`)),
    );
    probe.listen({ port: targetPort, host: "127.0.0.1" }, () =>
      probe.close(resolve),
    );
  });
}

async function startNextServer(extraEnv = {}) {
  await ensurePortFree(port);
  const childEnv = {
    ...env,
    APP_ORIGIN: base,
    NODE_ENV: "production",
    SESSION_SECRET: env.SESSION_SECRET || randomBytes(48).toString("base64url"),
    ...extraEnv,
  };
  let logs = "";
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
    { env: childEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  server.stdout.on("data", (d) => {
    logs += String(d);
  });
  server.stderr.on("data", (d) => {
    logs += String(d);
  });

  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) {
      throw new Error(`Next server exited early (${server.exitCode}): ${logs.slice(0, 500)}`);
    }
    try {
      const res = await fetch(`${base}/api/trips/suggestions`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.status === 200) {
        ready = true;
        break;
      }
    } catch { }
    await sleep(200);
  }
  assert.ok(ready, "Test server did not become ready");

  return {
    server,
    getLogs: () => logs,
    async stop() {
      if (server.exitCode === null) {
        server.kill();
        await sleep(300);
      }
    },
  };
}

async function call(
  routePath,
  { method = "GET", user, input, status = 200, headers = {}, rawBody } = {},
) {
  const response = await fetch(base + routePath, {
    method,
    headers: {
      ...(user?.cookie ? { Cookie: user.cookie } : {}),
      ...(method !== "GET"
        ? { Origin: base, "X-TripMate-CSRF": "1" }
        : {}),
      ...(input !== undefined || rawBody !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...headers,
    },
    body: rawBody !== undefined ? rawBody : input === undefined ? undefined : JSON.stringify(input),
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(
    response.status,
    status,
    `${method} ${routePath}: expected ${status}, got ${response.status}`,
  );
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response for ${method} ${routePath}: ${text.slice(0, 200)}`);
  }
  assert.equal(body.success, status >= 200 && status < 300, routePath);
  assert.equal(
    /GEMINI_API_KEY|password_hash|token_hash|SESSION_SECRET|DATABASE_PASSWORD|local-protocol-test-key/.test(
      text,
    ),
    false,
    `Sensitive string leaked in response for ${routePath}`,
  );
  return { body, data: body.data, response };
}

async function createUser(name, password) {
  const email = `${name}-${randomUUID()}@example.test`;
  const { data } = await call("/api/auth/register", {
    method: "POST",
    input: { email, password, fullName: name },
    status: 201,
  });
  const login = await call("/api/auth/login", {
    method: "POST",
    input: { email, password },
  });
  const cookie = login.response.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  assert.ok(cookie, "Login cookie required");
  return { ...data, email, password, cookie };
}

const addDays = (days) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const records = [];
function record(id, category, name, status, detail = "") {
  records.push({ id, category, name, status, detail });
  console.log(`${status} [${id}] ${name}${detail ? " — " + detail : ""}`);
}

async function runCase(id, category, name, fn) {
  try {
    const detail = await fn();
    record(id, category, name, "PASS", typeof detail === "string" ? detail : "");
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    record(id, category, name, "FAIL", msg);
    throw err;
  }
}

async function listFilesRecursive(dir) {
  const out = [];
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFilesRecursive(full)));
    else out.push(full);
  }
  return out;
}

const mainDb = await mariadb.createConnection({
  ...connectionOptions,
  database: mainDatabase,
});
const testDb = await mariadb.createConnection({
  ...connectionOptions,
  database: env.DATABASE_NAME,
});

async function mainSnapshotCounts() {
  const tables = ["users", "bookings", "payments", "trips", "places"];
  const counts = {};
  for (const t of tables) {
    const [row] = await mainDb.query(`SELECT COUNT(*) AS n FROM \`${t}\``);
    counts[t] = Number(row.n);
  }
  return counts;
}

const mainBefore = await mainSnapshotCounts();
const [selectedDb] = await testDb.query("SELECT DATABASE() AS name");
assert.equal(selectedDb.name, env.TEST_DATABASE_NAME);
assert.match(selectedDb.name, /^tripmate_test_\d+$/);
await testDb.query("DELETE FROM auth_rate_limits");

let allLogs = "";
let mockServer;
let browser;

try {
  // PHASE 0: Static security checks
  await runCase("AI-SEC-01", "Security", "No Gemini key or endpoint exposed in client bundle or NEXT_PUBLIC_*", async () => {
    const srcFiles = await listFilesRecursive("src");
    for (const f of srcFiles) {
      if (!/\.(ts|tsx|js|mjs)$/.test(f)) continue;
      const content = await readFile(f, "utf8");
      assert.equal(/NEXT_PUBLIC_GEMINI/.test(content), false, `Forbidden NEXT_PUBLIC_GEMINI in ${f}`);
    }
    const staticDir = ".next/static";
    const staticFiles = await listFilesRecursive(staticDir);
    assert.ok(staticFiles.length > 0, ".next/static must exist (run npm run build first)");
    for (const f of staticFiles) {
      if (!/\.(js|mjs)$/.test(f)) continue;
      const content = await readFile(f, "utf8");
      assert.equal(
        /generativelanguage\.googleapis\.com|x-goog-api-key|GEMINI_API_KEY/.test(content),
        false,
        `Client bundle leaked server Gemini marker in ${f}`,
      );
    }
    return `Checked ${srcFiles.length} src files & ${staticFiles.length} client bundle chunks`;
  });

  // PHASE 1A: Live Google Gemini API + Live Browser Proof (when GEMINI_API_KEY is configured)
  await mkdir(".local/ai-planner-test", { recursive: true });
  if (hostGeminiKey) {
    const phase1Live = await startNextServer({
      AI_RATE_LIMIT_PER_MINUTE: "40",
    });
    let liveBrowser;
    try {
      const start = addDays(7);
      const end3 = addDays(9);
      const end2 = addDays(8);
      const liveInput = {
        destinationId: 1,
        startDate: start,
        endDate: end3,
        interests: ["Văn hóa", "Ẩm thực"],
        style: "Cân bằng",
        group: "Cặp đôi",
        adults: 2,
        children: 0,
        budget: "4000000",
        requirements: "Đi lại ít",
        description: "Huế 3 ngày cho 2 người",
      };

      await runCase("AI-API-01", "Gemini Live", "Live Google Gemini API connection (Suggestions)", async () => {
        let { data } = await call("/api/trips/suggestions", {
          method: "POST",
          input: liveInput,
        });
        if (
          data.source === "TRIPMATE_AI" &&
          (data.fallbackReason === "PROVIDER_ERROR" || data.fallbackReason === "TIMEOUT")
        ) {
          await sleep(2000);
          ({ data } = await call("/api/trips/suggestions", {
            method: "POST",
            input: liveInput,
          }));
        }
        assert.equal(data.source, "GEMINI");
        assert.ok(data.model);
        assert.equal(data.days.length, 3);
        const ids = data.days.flatMap((d) => d.items.map((i) => i.placeId));
        assert.ok(ids.length >= 2);
        assert.equal(new Set(ids).size, ids.length);
        const [dbCount] = await testDb.query(
          "SELECT COUNT(*) AS n FROM places WHERE destination_id=1 AND id IN (?)",
          [ids],
        );
        assert.equal(Number(dbCount.n), ids.length);
        return `model=${data.model}, places=${ids.length}`;
      });

      await runCase("AI-CHAT-LIVE", "Gemini Live", "Live Google Gemini API conversational itinerary", async () => {
        const chatBody = {
          messages: [
            {
              role: "user",
              content:
                "Tôi muốn đi Đà Lạt 2 ngày 1 đêm cùng bạn gái, ngân sách 4 triệu, thích cà phê view hoàng hôn đồi thông",
            },
          ],
        };
        let { data } = await call("/api/trips/chat", {
          method: "POST",
          input: chatBody,
        });
        if (
          data.source === "TRIPMATE_AI" &&
          (data.fallbackReason === "PROVIDER_ERROR" || data.fallbackReason === "TIMEOUT")
        ) {
          await sleep(2000);
          ({ data } = await call("/api/trips/chat", {
            method: "POST",
            input: chatBody,
          }));
        }
        assert.equal(data.source, "GEMINI");
        assert.ok(data.model);
        assert.ok(data.itinerary && data.itinerary.days.length >= 1);
        for (const d of data.itinerary.days) {
          for (const a of d.activities) {
            assert.match(a.startTime, /^([01]\d|2[0-3]):[0-5]\d$/);
            assert.match(a.endTime, /^([01]\d|2[0-3]):[0-5]\d$/);
            assert.ok(a.endTime > a.startTime);
          }
        }
        return `model=${data.model}, days=${data.itinerary.daysCount}`;
      });

      await runCase("AI-UI-GEMINI-1440", "Gemini Live", "Live Gemini AI rendered in Chrome (Chat + 4-step Wizard 1440x900)", async () => {
        liveBrowser = await Browser.launch();
        const p = await liveBrowser.newPage({ width: 1440, height: 900 });
        const click = async (selector) => {
          await p.eval((s) => {
            const el = document.querySelector(s);
            if (!el) throw new Error(`Missing selector ${s}`);
            el.click();
          }, selector);
          await sleep(200);
        };
        const fill = async (selector, value) => {
          await p.eval(
            ({ selector, value }) => {
              const el = document.querySelector(selector);
              if (!el) throw new Error(`Missing field ${selector}`);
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
          for (let i = 0; i < 160; i++) {
            if (await p.eval(fn)) return;
            await sleep(200);
          }
          throw new Error(`Timeout waiting for ${label}`);
        };

        await p.goto(base, { settleMs: 1000 });
        await until(() => !!document.querySelector(".ai-cmd-box textarea"), "planner textarea");
        await fill(
          ".ai-cmd-box textarea",
          "Tôi muốn đi Đà Lạt 2 ngày 1 đêm cùng bạn gái, ngân sách 4 triệu, thích cà phê view hoàng hôn",
        );
        await sleep(100);
        await click(".ai-cmd-submit");
        await until(() => !!document.querySelector(".cmd-itinerary-wrap"), "live gemini chat itinerary");

        const chatBadgeInfo = await p.eval(() => {
          const el = document.querySelector(".ai-cmd-reply-badge");
          return {
            text: el?.textContent || "",
            source: el?.getAttribute("data-ai-source") || "",
            hasAccountIcon: !!el?.querySelector('[data-tripmate-icon="account"]'),
          };
        });
        assert.equal(chatBadgeInfo.source, "GEMINI");
        assert.equal(chatBadgeInfo.hasAccountIcon, true);
        assert.ok(
          chatBadgeInfo.text.includes("Trợ lí TripMate"),
          `Expected Trợ lí TripMate badge, got: ${chatBadgeInfo.text}`,
        );
        await p.screenshot({ path: ".local/ai-planner-test/live-gemini-chat-1440.jpg" });

        await click(".planner-invitation button");
        await until(
          () => !!document.querySelector('.planner-group select option[value="1"]'),
          "wizard destinations",
        );
        await fill(".planner-group select", "1");
        await fill(".planner-group input[type=date]", start);
        await fill(".planner-group label:last-child input[type=date]", end2);
        await click(".planner-actions button:not([type])");
        await click(".interest-options button");
        await click(".planner-actions button:not([type])");
        await fill(".planner-group input[placeholder]", "4000000");
        await click(".planner-actions button:not([type])");
        await until(() => !!document.querySelector(".itinerary-item"), "live gemini wizard suggestion");

        const step4Info = await p.eval(() => {
          const el = document.querySelector(".planner-review strong");
          return {
            text: el?.textContent || "",
            source: el?.getAttribute("data-ai-source") || "",
            hasAccountIcon: !!el?.querySelector('[data-tripmate-icon="account"]'),
          };
        });
        assert.equal(step4Info.source, "GEMINI");
        assert.equal(step4Info.hasAccountIcon, true);
        assert.ok(
          step4Info.text.includes("Trợ lí TripMate"),
          `Expected Trợ lí TripMate heading, got: ${step4Info.text}`,
        );
        await p.screenshot({ path: ".local/ai-planner-test/live-gemini-wizard-1440.jpg" });
        await p.close();
        return `${chatBadgeInfo.text.trim()} | ${step4Info.text.trim()}`;
      });
    } finally {
      if (liveBrowser) await liveBrowser.close();
      allLogs += "\n=== PHASE 1A (LIVE GEMINI) SERVER LOGS ===\n" + phase1Live.getLogs();
      await phase1Live.stop();
    }
  } else {
    record(
      "AI-API-01",
      "Gemini Live",
      "Live Google Gemini API connection",
      "BLOCKED",
      "Chưa cấu hình GEMINI_API_KEY trong môi trường (.env / .env.local / system env)",
    );
  }

  // PHASE 1B: Deterministic Fallback / DB Integration / Edge Cases (with GEMINI_API_KEY cleared)
  await testDb.query("DELETE FROM auth_rate_limits");
  const phase1 = await startNextServer({
    GEMINI_API_KEY: "",
    AI_RATE_LIMIT_PER_MINUTE: "40",
  });
  try {
    const pass = randomBytes(6).toString("hex");
    const userA = await createUser("ai-user-a", pass);
    const userB = await createUser("ai-user-b", pass);
    const rateUser = await createUser("ai-rate", pass);
    const start = addDays(7);
    const end3 = addDays(9);
    const validInput = {
      destinationId: 1, // Huế
      startDate: start,
      endDate: end3,
      interests: ["Văn hóa", "Ẩm thực"],
      style: "Cân bằng",
      group: "Cặp đôi",
      adults: 2,
      children: 0,
      budget: "4000000",
      requirements: "Đi lại ít",
      description: "Huế 3 ngày cho 2 người",
    };

    let hueSuggestion;
    await runCase("AI-API-02", "API", "Valid suggestion request returns structured 3-day itinerary from DB places", async () => {
      const { data } = await call("/api/trips/suggestions", {
        method: "POST",
        input: validInput,
      });
      hueSuggestion = data;
      assert.equal(data.destination.id, 1);
      assert.equal(data.days.length, 3);
      const ids = data.days.flatMap((d) => d.items.map((i) => i.placeId));
      assert.ok(ids.length >= 3);
      assert.equal(new Set(ids).size, ids.length, "No duplicate placeIds across trip");
      const [dbCount] = await testDb.query(
        "SELECT COUNT(*) AS n FROM places WHERE destination_id=1 AND id IN (?)",
        [ids],
      );
      assert.equal(Number(dbCount.n), ids.length, "All placeIds belong to destination 1");
      assert.ok(data.placeMeta && Object.keys(data.placeMeta).length === ids.length);
      return `${ids.length} places across 3 days, source=${data.source}`;
    });

    await runCase("AI-API-03", "Validation", "Missing required fields / malformed JSON rejected with 400", async () => {
      await call("/api/trips/suggestions", { method: "POST", input: {}, status: 400 });
      await call("/api/trips/suggestions", { method: "POST", rawBody: "{bad-json", status: 400 });
      await call("/api/trips/chat", { method: "POST", input: { messages: [] }, status: 400 });
    });

    await runCase("AI-API-04", "Validation", "Invalid budget rejected with 400", async () => {
      for (const badBudget of ["-1000", "abc", "100.123", ""]) {
        await call("/api/trips/suggestions", {
          method: "POST",
          input: { ...validInput, budget: badBudget },
          status: 400,
        });
      }
    });

    await runCase("AI-API-05", "Validation", "Invalid date range (endDate < startDate, past date, >14 days) rejected with 400", async () => {
      await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, startDate: addDays(10), endDate: addDays(8) },
        status: 400,
      });
      await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, startDate: "2020-01-01", endDate: "2020-01-03" },
        status: 400,
      });
      await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, startDate: addDays(5), endDate: addDays(20) },
        status: 400,
      });
    });

    await runCase("AI-API-11", "Fallback", "Fallback Engine active when GEMINI_API_KEY is unset", async () => {
      assert.equal(hueSuggestion.source, "TRIPMATE_AI");
      assert.equal(hueSuggestion.fallbackReason, "NO_API_KEY");
      assert.ok(hueSuggestion.fallbackMessage.includes("TripMate AI Engine (Fallback)"));
      assert.ok(hueSuggestion.aiSummary.includes("Fallback"));
      return `source=${hueSuggestion.source}, reason=${hueSuggestion.fallbackReason}`;
    });

    const reqId = randomUUID();
    const savePayload = {
      requestId: reqId,
      title: "Huế AI Test Trip",
      destinationId: 1,
      startDate: start,
      endDate: end3,
      estimatedBudget: "4000000",
      currency: "VND",
      status: "DRAFT",
      description: "Test save from AI planner",
      itinerary: hueSuggestion.days,
    };

    let savedTrip;
    await runCase("AI-API-13", "Database", "Save AI itinerary atomically to MySQL via Prisma", async () => {
      const { data } = await call("/api/trips", {
        method: "POST",
        user: userA,
        input: savePayload,
        status: 201,
      });
      savedTrip = data;
      const [tRow] = await testDb.query("SELECT id, owner_id, title FROM trips WHERE id=?", [data.id]);
      assert.equal(tRow.owner_id, userA.id);
      const dayRows = await testDb.query("SELECT id FROM trip_days WHERE trip_id=?", [data.id]);
      assert.equal(dayRows.length, 3);
      const [itemCount] = await testDb.query(
        "SELECT COUNT(*) AS n FROM trip_items ti JOIN trip_days td ON ti.trip_day_id=td.id WHERE td.trip_id=?",
        [data.id],
      );
      const expectedItems = hueSuggestion.days.reduce((s, d) => s + d.items.length, 0);
      assert.equal(Number(itemCount.n), expectedItems);
      const [memberRow] = await testDb.query(
        "SELECT role FROM trip_members WHERE trip_id=? AND user_id=?",
        [data.id, userA.id],
      );
      assert.equal(memberRow.role, "OWNER");
      return `tripId=${data.id}, days=3, items=${expectedItems}`;
    });

    await runCase("AI-API-12", "Security", "API auth, CSRF & trip ownership enforcement", async () => {
      await call("/api/trips", { method: "GET", status: 401 });
      await call("/api/trips", { method: "POST", input: savePayload, status: 401 });
      await call("/api/trips", {
        method: "POST",
        user: userA,
        input: savePayload,
        headers: { "X-TripMate-CSRF": "" },
        status: 403,
      });
      await call(`/api/trips/${savedTrip.id}`, { method: "GET", user: userB, status: 403 });
      await call(`/api/trips/${savedTrip.id}`, {
        method: "PATCH",
        user: userB,
        input: { title: "Hijack" },
        status: 403,
      });
      await call(`/api/trips/${savedTrip.id}`, { method: "DELETE", user: userB, status: 403 });
      await call(`/api/trips/${savedTrip.id}/budget`, { method: "GET", user: userB, status: 403 });
    });

    await runCase("AI-API-14", "Database", "Save itinerary failure rolls back transaction with zero partial rows", async () => {
      const [before] = await testDb.query("SELECT COUNT(*) AS n FROM trips WHERE owner_id=?", [userA.id]);
      const badForeign = structuredClone(savePayload);
      badForeign.requestId = randomUUID();
      badForeign.itinerary[0].items[0].placeId = 2147483647;
      await call("/api/trips", { method: "POST", user: userA, input: badForeign, status: 409 });

      const emptyItems = structuredClone(savePayload);
      emptyItems.requestId = randomUUID();
      emptyItems.itinerary = emptyItems.itinerary.map((d) => ({ ...d, items: [] }));
      await call("/api/trips", { method: "POST", user: userA, input: emptyItems, status: 409 });

      const [after] = await testDb.query("SELECT COUNT(*) AS n FROM trips WHERE owner_id=?", [userA.id]);
      assert.equal(Number(before.n), Number(after.n));
    });

    await runCase("AI-API-15", "Database", "Concurrent & repeated requestId prevents duplicate trips", async () => {
      const raceKey = randomUUID();
      const racePayload = { ...savePayload, requestId: raceKey, title: "Race Idempotency Trip" };
      const [r1, r2] = await Promise.all([
        call("/api/trips", { method: "POST", user: userA, input: racePayload, status: 201 }),
        call("/api/trips", { method: "POST", user: userA, input: racePayload, status: 201 }),
      ]);
      assert.equal(r1.data.id, r2.data.id);
      await call("/api/trips", {
        method: "POST",
        user: userA,
        input: { ...racePayload, title: "Tampered Payload" },
        status: 409,
      });
      return `Shared tripId=${r1.data.id}`;
    });

    await runCase("AI-API-16", "Database", "Retrieve saved trip detail, list, and Decimal budget", async () => {
      const { data: detail } = await call(`/api/trips/${savedTrip.id}`, { user: userA });
      assert.equal(detail.days.length, 3);
      assert.ok(detail.days[0].items[0].place.name);
      const { data: list } = await call("/api/trips", { user: userA });
      assert.ok(list.some((t) => t.id === savedTrip.id));
      const { data: budget } = await call(`/api/trips/${savedTrip.id}/budget`, { user: userA });
      assert.equal(budget.currency, "VND");
      assert.equal(Number(budget.budget), 4000000);
    });

    await runCase("AI-CHAT-01", "Chat", "Chat planner asks clarifying question then generates multi-turn itinerary", async () => {
      const turn1 = await call("/api/trips/chat", {
        method: "POST",
        input: { messages: [{ role: "user", content: "Mình muốn đi Đà Lạt 3 ngày 2 đêm" }] },
      });
      assert.equal(turn1.data.needsClarification, true);
      assert.equal(turn1.data.itinerary, null);
      assert.equal(turn1.data.memory.destinationName, "Đà Lạt");
      assert.equal(turn1.data.memory.days, 3);

      const turn2 = await call("/api/trips/chat", {
        method: "POST",
        input: {
          messages: [
            { role: "user", content: "Mình muốn đi Đà Lạt 3 ngày 2 đêm" },
            { role: "assistant", content: turn1.data.reply },
            { role: "user", content: "Ngân sách 4 triệu cùng bạn gái, thích cà phê hoàng hôn, tránh chỗ đông đúc" },
          ],
          memory: turn1.data.memory,
        },
      });
      assert.equal(turn2.data.needsClarification, false);
      assert.ok(turn2.data.itinerary);
      assert.equal(turn2.data.itinerary.daysCount, 3);
      assert.equal(turn2.data.itinerary.userBudgetVnd, 4000000);
    });

    // Edge cases
    await runCase("AI-EDGE-01", "Edge Case", "Very low budget flags overBudget=true and emits warning", async () => {
      const { data } = await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, budget: "10000" },
      });
      assert.equal(data.overBudget, true);
      assert.ok(data.warnings.some((w) => w.includes("vượt ngân sách")));
    });

    await runCase("AI-EDGE-02", "Edge Case", "Very high budget succeeds with overBudget=false", async () => {
      const { data } = await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, budget: "999999999999" },
      });
      assert.equal(data.overBudget, false);
    });

    await runCase("AI-EDGE-03", "Edge Case", "1-day trip & 14-day multi-day trip", async () => {
      const oneDay = await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, startDate: addDays(7), endDate: addDays(7) },
      });
      assert.equal(oneDay.data.days.length, 1);
      assert.ok(oneDay.data.days[0].items.length >= 1);

      const fourteenDays = await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, startDate: addDays(7), endDate: addDays(20) },
      });
      assert.equal(fourteenDays.data.days.length, 14);
      assert.ok(fourteenDays.data.warnings.some((w) => w.includes("Chưa đủ địa điểm")));
    });

    await runCase("AI-EDGE-04", "Edge Case", "Hotel-only destination (Hội An id=5) 1-day trip produces non-empty savable itinerary", async () => {
      const { data } = await call("/api/trips/suggestions", {
        method: "POST",
        input: {
          ...validInput,
          destinationId: 5,
          startDate: addDays(7),
          endDate: addDays(7),
        },
      });
      assert.equal(data.days.length, 1);
      assert.ok(data.days[0].items.length >= 1, "Hotel-only 1-day must include hotel fallback");
    });

    await runCase("AI-EDGE-05", "Edge Case", "1-place destination (Hạ Long id=9), missing destination (404), 0-place destination (409)", async () => {
      const halong = await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, destinationId: 9, startDate: addDays(7), endDate: addDays(8) },
      });
      assert.equal(halong.data.days.length, 2);

      await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...validInput, destinationId: 999999 },
        status: 404,
      });

      const emptyDestRes = await testDb.query(
        "INSERT INTO destinations (name, slug) VALUES (?, ?)",
        ["Empty Test Dest", `empty-test-${randomUUID().slice(0, 8)}`],
      );
      const emptyId = Number(emptyDestRes.insertId);
      try {
        await call("/api/trips/suggestions", {
          method: "POST",
          input: { ...validInput, destinationId: emptyId },
          status: 409,
        });
      } finally {
        await testDb.query("DELETE FROM destinations WHERE id=?", [emptyId]);
      }
    });

    await runCase("AI-EDGE-06", "Edge Case", "Place without coordinates handled safely by Haversine", async () => {
      const [sample] = await testDb.query(
        "SELECT id, latitude, longitude FROM places WHERE destination_id=1 AND kind='ATTRACTION' ORDER BY id ASC LIMIT 1",
      );
      assert.ok(sample);
      await testDb.query("UPDATE places SET latitude=NULL, longitude=NULL WHERE id=?", [sample.id]);
      try {
        const { data } = await call("/api/trips/suggestions", {
          method: "POST",
          input: validInput,
        });
        assert.equal(data.days.length, 3);
      } finally {
        await testDb.query("UPDATE places SET latitude=?, longitude=? WHERE id=?", [
          sample.latitude,
          sample.longitude,
          sample.id,
        ]);
      }
    });

    await runCase("AI-EDGE-07", "Edge Case", "User favorites prioritized in suggestions", async () => {
      const [attr] = await testDb.query(
        "SELECT id FROM places WHERE destination_id=2 AND kind='ATTRACTION' ORDER BY id DESC LIMIT 1",
      );
      assert.ok(attr);
      await testDb.query("INSERT INTO user_favorites (user_id, place_id) VALUES (?, ?)", [
        userA.id,
        attr.id,
      ]);
      try {
        const { data } = await call("/api/trips/suggestions", {
          method: "POST",
          user: userA,
          input: { ...validInput, destinationId: 2, interests: [], requirements: "", description: "" },
        });
        const allIds = data.days.flatMap((d) => d.items.map((i) => i.placeId));
        assert.ok(allIds.includes(attr.id), "Favorite place should be included");
      } finally {
        await testDb.query("DELETE FROM user_favorites WHERE user_id=? AND place_id=?", [
          userA.id,
          attr.id,
        ]);
      }
    });

    await runCase("AI-EDGE-08", "Security", "Rate limiting returns 429 RATE_LIMITED on rapid burst", async () => {
      let limited = false;
      for (let i = 0; i < 45; i++) {
        const res = await fetch(`${base}/api/trips/suggestions`, {
          method: "POST",
          headers: {
            Cookie: rateUser.cookie,
            Origin: base,
            "X-TripMate-CSRF": "1",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(validInput),
        });
        if (res.status === 429) {
          const json = await res.json();
          assert.equal(json.error.code, "RATE_LIMITED");
          limited = true;
          break;
        }
        assert.equal(res.status, 200);
      }
      assert.ok(limited, "Expected 429 RATE_LIMITED within 45 requests");
    });
  } finally {
    allLogs += "\n=== PHASE 1 SERVER LOGS ===\n" + phase1.getLogs();
    await phase1.stop();
  }

  // PHASE 2: Local HTTP Gemini v1beta Protocol Test Server
  let mockMode = "valid";
  const observedRequests = [];
  mockServer = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    observedRequests.push({
      url: req.url,
      method: req.method,
      hasHeaderKey: Boolean(req.headers["x-goog-api-key"]),
      headerKey: req.headers["x-goog-api-key"],
      body: Buffer.concat(chunks).toString("utf8"),
    });

    if (mockMode === "timeout") {
      await sleep(2500);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ candidates: [] }));
      return;
    }
    if (mockMode === "auth_error") {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: 401, message: "API key not valid" } }));
      return;
    }
    if (mockMode === "quota_exceeded") {
      res.writeHead(429, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: 429, message: "Quota exceeded" } }));
      return;
    }
    if (mockMode === "provider_503") {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { code: 503, message: "Service unavailable" } }));
      return;
    }
    if (mockMode === "empty") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ candidates: [] }));
      return;
    }
    if (mockMode === "invalid_json") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "{not valid json!!!" }] } }],
        }),
      );
      return;
    }

    const reqJson = JSON.parse(observedRequests.at(-1).body);
    const userObj = JSON.parse(reqJson.contents[0].parts[0].text);

    // Chat endpoint check
    if (userObj.conversation) {
      const p0 = userObj.dbPlacesForCurrentDestination[0];
      const textPayload =
        mockMode === "chat_reversed_time"
          ? JSON.stringify({
            reply: "Lịch trình đã được làm sạch giờ.",
            needsClarification: false,
            memory: userObj.extractedMemorySoFar,
            itinerary: {
              destinationName: "Đà Lạt",
              companions: "cùng bạn gái",
              userBudgetVnd: 4000000,
              summaryText: "Tóm tắt thử nghiệm",
              days: [
                {
                  dayNumber: 1,
                  label: "Ngày 1",
                  activities: [
                    {
                      period: "Sáng",
                      startTime: "11:00",
                      endTime: "09:00",
                      title: "Hoạt động giờ ngược",
                      note: "Phải bị loại",
                      tags: ["Test"],
                      estimatedCostVnd: 50000,
                      placeId: null,
                    },
                    {
                      period: "Chiều",
                      startTime: "14:00",
                      endTime: "16:00",
                      title: p0 ? p0.name : "Cà phê đồi thông",
                      note: "Hoạt động hợp lệ",
                      tags: ["View đẹp"],
                      estimatedCostVnd: 150000,
                      placeId: p0 ? p0.id : null,
                    },
                  ],
                },
              ],
            },
          })
          : JSON.stringify({
            reply: "Gemini AI đã tạo lịch trình Đà Lạt cho bạn.",
            needsClarification: false,
            memory: userObj.extractedMemorySoFar,
            itinerary: {
              destinationName: "Đà Lạt",
              companions: "cùng bạn gái",
              userBudgetVnd: 4000000,
              summaryText: "Tóm tắt từ Gemini Chat",
              days: [
                {
                  dayNumber: 1,
                  label: "Ngày 1",
                  activities: [
                    {
                      period: "Sáng",
                      startTime: "08:30",
                      endTime: "10:30",
                      title: p0 ? p0.name : "Hồ Xuân Hương",
                      note: "Tham quan buổi sáng",
                      tags: ["Thiên nhiên"],
                      estimatedCostVnd: 999999,
                      placeId: p0 ? p0.id : null,
                    },
                  ],
                },
              ],
            },
          });

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: textPayload }] } }],
        }),
      );
      return;
    }

    const dates = userObj.dates;
    const places = userObj.places;
    if (mockMode === "all_hallucinated") {
      const payload = {
        aiSummary: "Fake places",
        days: dates.map((d) => ({
          date: d,
          items: [
            {
              placeId: 999999,
              title: "Địa điểm bịa",
              startTime: "09:00",
              endTime: "11:00",
              note: "Không tồn tại",
            },
          ],
        })),
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] }));
      return;
    }

    const chosen = places.slice(0, Math.min(places.length, dates.length * 2));
    const days = dates.map((d, i) => {
      const items = [];
      const p = chosen[i];
      if (p) {
        items.push({
          placeId: p.id,
          title: p.name,
          startTime: "09:00",
          endTime: "11:00",
          note: "Đề xuất tối ưu từ Gemini protocol test",
        });
      }
      if (mockMode === "partial_hallucinated" && i === 0) {
        items.push({
          placeId: 999998,
          title: "Địa điểm giả",
          startTime: "14:00",
          endTime: "15:00",
          note: "Phải bị lọc bỏ",
        });
      }
      return { date: d, items };
    });

    const jsonString = JSON.stringify({
      aiSummary: "Gemini 2.5 Flash đã sắp xếp lịch trình hợp lý.",
      days,
    });
    const textOut =
      mockMode === "fenced_valid" ? `\`\`\`json\n${jsonString}\n\`\`\`` : jsonString;

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: textOut }] } }],
      }),
    );
  });

  await new Promise((resolve) => mockServer.listen(0, "127.0.0.1", resolve));
  const mockAddr = mockServer.address();
  const mockBaseUrl = `http://127.0.0.1:${mockAddr.port}/v1beta`;

  const phase2 = await startNextServer({
    ALLOW_LOCAL_GEMINI_TEST_ENDPOINT: "true",
    GEMINI_API_BASE_URL: mockBaseUrl,
    GEMINI_API_KEY: "local-protocol-test-key",
    GEMINI_MODEL: "gemini-3.1-flash-lite",
    GEMINI_TIMEOUT_MS: "1500",
    AI_RATE_LIMIT_PER_MINUTE: "60",
  });

  try {
    const start = addDays(7);
    const end3 = addDays(9);
    const baseInput = {
      destinationId: 1,
      startDate: start,
      endDate: end3,
      interests: ["Văn hóa"],
      style: "Cân bằng",
      group: "Cặp đôi",
      adults: 2,
      children: 0,
      budget: "4000000",
      requirements: "",
      description: "Test protocol",
    };

    await runCase("AI-API-06", "Protocol", "Valid Gemini JSON & markdown-fenced JSON validated by Zod + DB pricing", async () => {
      mockMode = "fenced_valid";
      const sug = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(sug.data.source, "GEMINI");
      assert.equal(sug.data.model, "gemini-3.1-flash-lite");
      assert.equal(sug.data.fallbackReason, null);

      mockMode = "valid";
      const chat = await call("/api/trips/chat", {
        method: "POST",
        input: { messages: [{ role: "user", content: "Đi Đà Lạt 3 ngày ngân sách 4 triệu" }] },
      });
      assert.equal(chat.data.source, "GEMINI");
      assert.equal(chat.data.model, "gemini-3.1-flash-lite");
      assert.ok(chat.data.itinerary);

      // Verify x-goog-api-key header used and NO ?key= in URL
      assert.ok(observedRequests.length >= 2);
      for (const r of observedRequests) {
        assert.equal(r.hasHeaderKey, true);
        assert.equal(r.url.includes("key="), false, "API key must NEVER be in URL");
      }
      return "Header auth verified, both endpoints validated";
    });

    await runCase("AI-API-07", "Protocol", "Invalid Gemini JSON triggers fallback (INVALID_JSON)", async () => {
      mockMode = "invalid_json";
      const res = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(res.data.source, "TRIPMATE_AI");
      assert.equal(res.data.fallbackReason, "INVALID_JSON");
    });

    await runCase("AI-API-08", "Protocol", "Invalid Gemini API Key (401) triggers fallback (AUTH_ERROR) without leaking key", async () => {
      mockMode = "auth_error";
      const res = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(res.data.source, "TRIPMATE_AI");
      assert.equal(res.data.fallbackReason, "AUTH_ERROR");
    });

    await runCase("AI-API-09", "Protocol", "Gemini Quota Exceeded (429) triggers fallback (QUOTA_EXCEEDED)", async () => {
      mockMode = "quota_exceeded";
      const res = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(res.data.source, "TRIPMATE_AI");
      assert.equal(res.data.fallbackReason, "QUOTA_EXCEEDED");
    });

    await runCase("AI-API-10", "Protocol", "Gemini Timeout (>1500ms) triggers fallback (TIMEOUT)", async () => {
      mockMode = "timeout";
      const res = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(res.data.source, "TRIPMATE_AI");
      assert.equal(res.data.fallbackReason, "TIMEOUT");
    });

    await runCase("AI-PROTO-01", "Protocol", "Gemini 503 & empty response trigger PROVIDER_ERROR / EMPTY_RESPONSE fallback", async () => {
      mockMode = "provider_503";
      const r503 = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(r503.data.source, "TRIPMATE_AI");
      assert.equal(r503.data.fallbackReason, "PROVIDER_ERROR");

      mockMode = "empty";
      const rEmpty = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(rEmpty.data.source, "TRIPMATE_AI");
      assert.equal(rEmpty.data.fallbackReason, "EMPTY_RESPONSE");
    });

    await runCase("AI-PROTO-02", "Protocol", "Hallucinated placeIds filtered; all-hallucinated triggers SCHEMA_INVALID fallback", async () => {
      mockMode = "partial_hallucinated";
      const partial = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(partial.data.source, "GEMINI");
      const ids = partial.data.days.flatMap((d) => d.items.map((i) => i.placeId));
      assert.equal(ids.includes(999998), false);

      mockMode = "all_hallucinated";
      const allBad = await call("/api/trips/suggestions", { method: "POST", input: baseInput });
      assert.equal(allBad.data.source, "TRIPMATE_AI");
      assert.equal(allBad.data.fallbackReason, "SCHEMA_INVALID");
    });

    await runCase("AI-PROTO-03", "Protocol", "Gemini over-budget & reversed chat times sanitized", async () => {
      mockMode = "valid";
      const over = await call("/api/trips/suggestions", {
        method: "POST",
        input: { ...baseInput, budget: "1000" },
      });
      assert.equal(over.data.source, "GEMINI");
      assert.equal(over.data.overBudget, true);

      mockMode = "chat_reversed_time";
      const chat = await call("/api/trips/chat", {
        method: "POST",
        input: { messages: [{ role: "user", content: "Đi Đà Lạt 1 ngày ngân sách 4 triệu" }] },
      });
      assert.equal(chat.data.source, "GEMINI");
      const acts = chat.data.itinerary.days[0].activities;
      assert.equal(acts.length, 1);
      assert.ok(acts[0].endTime > acts[0].startTime);
    });
  } finally {
    const phase2Logs = phase2.getLogs();
    assert.equal(
      phase2Logs.includes("local-protocol-test-key"),
      false,
      "Server logs must never contain GEMINI_API_KEY",
    );
    allLogs += "\n=== PHASE 2 SERVER LOGS ===\n" + phase2Logs;
    await phase2.stop();
    await new Promise((resolve) => mockServer.close(resolve));
  }

  // PHASE 3: Real Chrome CDP Frontend & Responsive Tests (1440x900, 768x1024, 390x844)
  await testDb.query("DELETE FROM auth_rate_limits");
  const phase3 = await startNextServer({ GEMINI_API_KEY: "", AI_RATE_LIMIT_PER_MINUTE: "60" });
  try {
    const pass = randomBytes(6).toString("hex");
    const uiUser = await createUser("ai-ui", pass);
    const start = addDays(7);
    const end2 = addDays(8);
    browser = await Browser.launch();

    for (const [width, height] of [
      [1440, 900],
      [768, 1024],
      [390, 844],
    ]) {
      const p = await browser.newPage({ width, height });
      const click = async (selector) => {
        await p.eval((s) => {
          const el = document.querySelector(s);
          if (!el) throw new Error(`Missing selector ${s}`);
          el.click();
        }, selector);
        await sleep(200);
      };
      const fill = async (selector, value) => {
        await p.eval(
          ({ selector, value }) => {
            const el = document.querySelector(selector);
            if (!el) throw new Error(`Missing field ${selector}`);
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
      const until = async (fn, label, arg) => {
        for (let i = 0; i < 120; i++) {
          if (await p.eval(fn, arg)) return;
          await sleep(150);
        }
        throw new Error(`Timeout waiting for ${label} at ${width}x${height}`);
      };

      await runCase(`AI-UI-${width}`, "Frontend", `AI Chat + 4-step Wizard + Save + Responsive (${width}x${height})`, async () => {
        await p.goto(base, { settleMs: 1000 });
        await until(() => !!document.querySelector(".ai-cmd-box textarea"), "planner textarea");

        // Login via UI modal if not already signed in
        const needsLogin = await p.eval(() => !!document.querySelector(".account-login-button"));
        if (needsLogin) {
          await click(".account-login-button");
          await until(() => !!document.querySelector("[name=email]"), "email input");
          await fill("[name=email]", uiUser.email);
          await click(".auth-email-action");
          await until(() => !!document.querySelector("[name=password]"), "password input");
          await fill("[name=password]", uiUser.password);
          await click(".auth-email-action");
          await until(() => !document.querySelector(".auth-dialog")?.open, "login complete");
        }

        // Chat Command Center test
        await fill(
          ".ai-cmd-box textarea",
          "Tôi muốn đi Đà Lạt 2 ngày 1 đêm cùng bạn gái, ngân sách 4 triệu, thích cà phê view hoàng hôn",
        );
        await sleep(100);
        await click(".ai-cmd-submit");
        await until(() => !!document.querySelector(".cmd-itinerary-wrap"), "chat itinerary");

        const badgeText = await p.eval(
          () => document.querySelector(".ai-cmd-reply-badge")?.textContent || "",
        );
        assert.ok(badgeText.includes("TripMate AI (Fallback)"), `Expected fallback badge, got: ${badgeText}`);

        await p.screenshot({ path: `.local/ai-planner-test/chat-${width}.jpg` });

        // Save chat trip on desktop
        if (width === 1440) {
          await click(".cmd-summary-actions button.primary");
          await until(
            () =>
              document
                .querySelector(".cmd-summary-actions button.primary")
                ?.textContent.includes("Mở chuyến đi #"),
            "chat trip saved",
          );
        }

        // Check no horizontal overflow on page
        const noOverflow = await p.eval(
          () => document.documentElement.scrollWidth <= innerWidth,
        );
        assert.equal(noOverflow, true, `Horizontal overflow detected at ${width}x${height}`);

        // 4-step Wizard test
        await click(".planner-invitation button");
        await until(
          () => !!document.querySelector('.planner-group select option[value="1"]'),
          "wizard destinations",
        );
        await fill(".planner-group select", "1");
        await fill(".planner-group input[type=date]", start);
        await fill(".planner-group label:last-child input[type=date]", end2);
        await click(".planner-actions button:not([type])"); // -> Step 2
        await click(".interest-options button");
        await click(".planner-actions button:not([type])"); // -> Step 3
        await fill(".planner-group input[placeholder]", "4000000");
        await click(".planner-actions button:not([type])"); // -> Step 4
        await until(() => !!document.querySelector(".itinerary-item"), "wizard suggestion");

        const step4Source = await p.eval(
          () => document.querySelector(".planner-review strong")?.textContent || "",
        );
        assert.ok(
          step4Source.includes("TripMate AI Engine (Fallback"),
          `Expected honest fallback label in Step 4, got: ${step4Source}`,
        );

        await fill(".itinerary-item input", `Lịch trình AI ${width}`);
        await p.screenshot({ path: `.local/ai-planner-test/wizard-${width}.jpg` });

        const modalFits = await p.eval(() => {
          const d = document.querySelector(".planner-dialog");
          return d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().width <= innerWidth;
        });
        assert.equal(modalFits, true, `Planner dialog overflows at ${width}x${height}`);

        await click(".planner-actions button:not([type])"); // Save
        await until(
          () =>
            document
              .querySelector(".planner-message")
              ?.textContent.includes("Đã lưu lịch trình"),
          "wizard save",
        );

        if (width === 1440) {
          await p.eval(() => {
            const btns = [...document.querySelectorAll(".planner-actions button")];
            const manage = btns.find((b) => b.textContent.includes("Quản lý chuyến đi"));
            if (!manage) throw new Error("Missing Quản lý chuyến đi button");
            manage.click();
          });
          await until(
            (expected) =>
              document
                .querySelector(".account-panel")
                ?.textContent.includes(expected),
            "saved trip in Account Hub",
            `Lịch trình AI ${width}`,
          );
          await p.screenshot({ path: `.local/ai-planner-test/saved-trip-${width}.jpg` });
          await click('[aria-label="Đóng tài khoản"]');
        } else {
          await click('[aria-label="Đóng lập kế hoạch"]');
        }

        assert.equal(p.consoleErrors.length, 0, `Browser errors: ${p.consoleErrors.join("; ")}`);
        return `Verified Chat, 4-step Wizard, Save, and ${width}x${height} layout`;
      });
      await p.close();
    }
  } finally {
    allLogs += "\n=== PHASE 3 SERVER LOGS ===\n" + phase3.getLogs();
    if (browser) await browser.close();
    await phase3.stop();
  }

  // Verify main DB untouched
  await runCase("AI-DB-MAIN", "Safety", "Main database tripmate completely untouched", async () => {
    const mainAfter = await mainSnapshotCounts();
    assert.deepEqual(mainAfter, mainBefore);
    return JSON.stringify(mainAfter);
  });
} finally {
  await mainDb.end();
  await testDb.end();
  await mkdir(".local", { recursive: true });
  const summary = {
    total: records.length,
    passed: records.filter((r) => r.status === "PASS").length,
    failed: records.filter((r) => r.status === "FAIL").length,
    blocked: records.filter((r) => r.status === "BLOCKED").length,
    records,
  };
  await writeFile(".local/ai-planner-results.json", JSON.stringify(summary, null, 2));
  await writeFile(".local/ai-planner-server.log", allLogs);
  console.log(
    `\nAI PLANNER SUMMARY: total=${summary.total} PASS=${summary.passed} FAIL=${summary.failed} BLOCKED=${summary.blocked}`,
  );
}
