import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import { mariadb, connectionOptions } from "./db-tools.mjs";
import { testEnvironment } from "./with-test-db.mjs";

const env = await testEnvironment();
const port = Number(process.env.PERSONALIZATION_TEST_PORT || 3119);
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensurePortFree(targetPort) {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () =>
      reject(new Error(`Port ${targetPort} is occupied; refusing to run personalization tests`)),
    );
    probe.listen({ port: targetPort, host: "127.0.0.1" }, () => probe.close(resolve));
  });
}

async function startNextServer() {
  await ensurePortFree(port);
  const childEnv = {
    ...env,
    APP_ORIGIN: base,
    NODE_ENV: "production",
    GEMINI_API_KEY: "",
    AI_RATE_LIMIT_PER_MINUTE: "100",
    SESSION_SECRET: env.SESSION_SECRET || randomBytes(48).toString("base64url"),
  };
  let logs = "";
  const server = spawn(
    process.execPath,
    ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
    { env: childEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );
  server.stdout.on("data", (d) => { logs += String(d); });
  server.stderr.on("data", (d) => { logs += String(d); });

  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) {
      throw new Error(`Next server exited early (${server.exitCode}): ${logs.slice(0, 500)}`);
    }
    try {
      const res = await fetch(`${base}/api/recommendations?limit=1`, {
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
  { method = "GET", user, input, status = 200 } = {},
) {
  const response = await fetch(base + routePath, {
    method,
    headers: {
      ...(user?.cookie ? { Cookie: user.cookie } : {}),
      ...(method !== "GET" ? { Origin: base, "X-TripMate-CSRF": "1" } : {}),
      ...(input !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: input === undefined ? undefined : JSON.stringify(input),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  assert.equal(
    response.status,
    status,
    `${method} ${routePath}: expected ${status}, got ${response.status} — ${text.slice(0, 300)}`,
  );
  return { response, body, data: body?.data };
}

async function createUser(tag, password) {
  const email = `ab.${tag}.${randomUUID().slice(0, 8)}@tripmate.local`;
  await call("/api/auth/register", {
    method: "POST",
    input: { email, password, fullName: `Test ${tag.toUpperCase()}` },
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
  return { email, cookie };
}

const addDays = (days) =>
  new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

const db = await mariadb.createConnection({
  ...connectionOptions,
  database: env.TEST_DATABASE_NAME,
});
const server = await startNextServer();

try {
  const results = [];
  const pass = (id, name, detail = "") => {
    results.push({ id, name, status: "PASS", detail });
    console.log(`PASS [${id}] ${name}${detail ? " — " + detail : ""}`);
  };

  // T1: Security & Cold-start
  await call("/api/users/me/preferences", { status: 401 });
  const cold = await call("/api/recommendations?limit=6");
  assert.equal(cold.data.mode, "COLD_START");
  assert.equal(cold.data.profileSummary, null);
  assert.equal(cold.data.items.length, 6);
  assert.ok(
    cold.data.items.every(
      (i) => typeof i.detailHref === "string" && Array.isArray(i.reasons) && i.reasons.length >= 1,
    ),
  );
  await call("/api/recommendations?limit=99", { status: 400 });
  pass("T1", "Security & Cold-start recommendations", `items=${cold.data.items.length}`);

  // T2: Register User A & User B + Preferences CRUD & Validation
  const userA = await createUser("usera", "TripMate26!");
  const userB = await createUser("userb", "TripMate26!");

  const initA = await call("/api/users/me/preferences", { user: userA });
  assert.equal(initA.data.isConfigured, false);

  await call("/api/users/me/preferences", {
    method: "PATCH",
    user: userA,
    input: {
      preferredInterests: ["Biển"],
      travelStyle: "Thư giãn",
      defaultGroup: "Cặp đôi",
      budgetTier: "INVALID_TIER",
      dislikes: [],
    },
    status: 400,
  });

  const savedA = await call("/api/users/me/preferences", {
    method: "PATCH",
    user: userA,
    input: {
      preferredInterests: ["Biển", "Nghỉ dưỡng"],
      travelStyle: "Thư giãn",
      defaultGroup: "Cặp đôi",
      budgetTier: "LUXURY",
      dislikes: [],
    },
  });
  assert.equal(savedA.data.isConfigured, true);
  assert.equal(savedA.data.budgetTier, "LUXURY");

  const savedB = await call("/api/users/me/preferences", {
    method: "PATCH",
    user: userB,
    input: {
      preferredInterests: ["Ẩm thực", "Văn hóa", "Lịch sử"],
      travelStyle: "Năng động",
      defaultGroup: "Bạn bè",
      budgetTier: "ECONOMY",
      dislikes: ["Tránh chỗ quá đông đúc"],
    },
  });
  assert.equal(savedB.data.isConfigured, true);
  assert.equal(savedB.data.defaultGroup, "Bạn bè");
  pass("T2", "Preferences CRUD & validation", "User A (LUXURY/Biển) vs User B (ECONOMY/Ẩm thực)");

  // T3: Seed implicit signals (favorites + 1-star review) in Đà Nẵng
  const [dest] = await db.query(
    `SELECT d.id, d.name FROM destinations d
     WHERE EXISTS (SELECT 1 FROM places p WHERE p.destination_id = d.id AND p.kind = 'HOTEL')
       AND EXISTS (SELECT 1 FROM places p WHERE p.destination_id = d.id AND p.kind IN ('RESTAURANT', 'ATTRACTION'))
     ORDER BY (d.name LIKE '%Đà Nẵng%') DESC, d.id ASC
     LIMIT 1`,
  );
  assert.ok(dest, "Need destination with hotels and restaurants/attractions");

  const [danangHotel] = await db.query(
    `SELECT p.id, p.name, COALESCE(hd.star_rating, 0) AS stars
     FROM places p
     LEFT JOIN hotel_details hd ON hd.place_id = p.id
     WHERE p.destination_id = ? AND p.kind = 'HOTEL'
     ORDER BY COALESCE(hd.star_rating, 0) DESC, p.id ASC
     LIMIT 1`,
    [dest.id],
  );
  const [danangLocalSpot] = await db.query(
    `SELECT p.id, p.name, p.kind
     FROM places p
     WHERE p.destination_id = ? AND p.kind IN ('RESTAURANT', 'ATTRACTION')
     ORDER BY FIELD(p.kind, 'RESTAURANT', 'ATTRACTION'), p.id ASC
     LIMIT 1`,
    [dest.id],
  );
  assert.ok(danangHotel && danangLocalSpot, "Need hotel and local spot in test destination");

  await call("/api/favorites", {
    method: "POST",
    user: userA,
    input: { placeId: danangHotel.id, favorite: true },
  });
  await call("/api/favorites", {
    method: "POST",
    user: userB,
    input: { placeId: danangLocalSpot.id, favorite: true },
  });
  await call(`/api/places/${danangHotel.id}/reviews`, {
    method: "POST",
    user: userB,
    input: {
      rating: 1,
      comment: "Không phù hợp với gu tiết kiệm của tôi.",
    },
    status: 201,
  });
  pass(
    "T3",
    "Implicit signals seeded",
    `${dest.name}: A fav=${danangHotel.name}; B fav=${danangLocalSpot.name}, 1★=${danangHotel.name}`,
  );

  // T4: A/B Homepage recommendations in Đà Nẵng
  const recA = await call(`/api/recommendations?limit=6&destinationId=${dest.id}`, {
    user: userA,
  });
  const recB = await call(`/api/recommendations?limit=6&destinationId=${dest.id}`, {
    user: userB,
  });
  assert.equal(recA.data.mode, "PERSONALIZED");
  assert.equal(recB.data.mode, "PERSONALIZED");

  const recAIds = recA.data.items.map((x) => x.id);
  const recBIds = recB.data.items.map((x) => x.id);
  const favHotelInA = recA.data.items.find((x) => x.id === danangHotel.id);
  assert.ok(favHotelInA, "User A recommendations must include favorited hotel");
  assert.ok(favHotelInA.reasons.includes("Từ danh sách Yêu thích"));
  assert.ok(
    !recBIds.includes(danangHotel.id),
    "User B recommendations must exclude 1-star reviewed hotel",
  );
  assert.ok(recBIds.includes(danangLocalSpot.id), "User B recommendations must include favorited spot");
  assert.ok(
    recA.data.items
      .filter((x) => x.kind === "HOTEL")
      .every((x) => !x.reasons.includes("Hợp gu Ẩm thực")),
    "Hotels must not receive false 'Hợp gu Ẩm thực' label",
  );
  assert.notDeepEqual(recAIds, recBIds, "A/B recommendation rankings must differ");
  pass("T4", "A/B Homepage recommendations", `A top1=${recA.data.items[0]?.name} | B top1=${recB.data.items[0]?.name}`);

  // T5: A/B Wizard AI Suggestions in Đà Nẵng (3 days)
  const startDate = addDays(7);
  const endDate = addDays(9);
  const wizA = await call("/api/trips/suggestions", {
    method: "POST",
    user: userA,
    input: {
      destinationId: dest.id,
      startDate,
      endDate,
      interests: ["Biển", "Nghỉ dưỡng"],
      style: "Thư giãn",
      group: "Cặp đôi",
      adults: 2,
      children: 0,
      budget: "12000000",
      requirements: "",
      description: "",
    },
  });
  const wizB = await call("/api/trips/suggestions", {
    method: "POST",
    user: userB,
    input: {
      destinationId: dest.id,
      startDate,
      endDate,
      interests: ["Ẩm thực", "Văn hóa", "Lịch sử"],
      style: "Năng động",
      group: "Bạn bè",
      adults: 4,
      children: 0,
      budget: "3000000",
      requirements: "",
      description: "",
    },
  });

  const wizAIds = wizA.data.days.flatMap((d) => d.items.map((i) => i.placeId));
  const wizBIds = wizB.data.days.flatMap((d) => d.items.map((i) => i.placeId));
  assert.ok(wizAIds.includes(danangHotel.id), "Wizard A must pick favorited hotel");
  assert.ok(!wizBIds.includes(danangHotel.id), "Wizard B must avoid 1-star hotel");
  assert.ok(
    wizA.data.placeMeta?.[danangHotel.id]?.reasons?.includes("Từ danh sách Yêu thích"),
    "Wizard A placeMeta must carry personalization reasons",
  );
  assert.ok(wizBIds.length > wizAIds.length, "Năng động style produces more items than Thư giãn");
  assert.notDeepEqual(wizAIds, wizBIds, "A/B Wizard itineraries must differ");
  pass("T5", "A/B Wizard AI suggestions", `A items=${wizAIds.length} | B items=${wizBIds.length}`);

  // T6: Chat AI recognizes logged-in User B profile
  const chatB = await call("/api/trips/chat", {
    method: "POST",
    user: userB,
    input: {
      messages: [
        { role: "user", content: `Tôi muốn đi ${dest.name} 2 ngày, ngân sách 3 triệu` },
      ],
    },
  });
  assert.equal(chatB.data.needsClarification, false);
  assert.equal(chatB.data.memory.companions, "cùng nhóm bạn");
  assert.ok(chatB.data.memory.dislikes.includes("Tránh chỗ quá đông đúc"));
  assert.ok(chatB.data.itinerary, "Chat AI must return itinerary");
  const chatBIds = chatB.data.itinerary.days.flatMap((d) =>
    d.activities.map((a) => a.placeId).filter((id) => id != null),
  );
  assert.ok(!chatBIds.includes(danangHotel.id), "Chat AI must exclude User B's 1-star hotel");
  pass("T6", "Chat AI profile awareness", `companions=${chatB.data.memory.companions}, stops=${chatBIds.length}`);

  await mkdir(".local", { recursive: true });
  await writeFile(
    ".local/personalization-ab-report.json",
    JSON.stringify(
      {
        destination: dest,
        anchors: { hotel: danangHotel, localSpot: danangLocalSpot },
        homepageA: recA.data.items.map((x) => ({ id: x.id, name: x.name, kind: x.kind, score: x.score, reasons: x.reasons })),
        homepageB: recB.data.items.map((x) => ({ id: x.id, name: x.name, kind: x.kind, score: x.score, reasons: x.reasons })),
        wizardA: { itemCount: wizAIds.length, placeIds: wizAIds, summary: wizA.data.aiSummary },
        wizardB: { itemCount: wizBIds.length, placeIds: wizBIds, summary: wizB.data.aiSummary },
        chatB: { memory: chatB.data.memory, placeIds: chatBIds },
        results,
      },
      (_k, v) => (typeof v === "bigint" ? Number(v) : v),
      2,
    ),
  );
  console.log(`\nALL PERSONALIZATION A/B TESTS PASSED (${results.length}/${results.length})`);
} finally {
  await server.stop();
  await db.end();
}
