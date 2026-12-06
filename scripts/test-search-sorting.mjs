import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { mariadb, connectionOptions, snapshot, catalogSnapshot } from "./db-tools.mjs";
import { testEnvironment } from "./with-test-db.mjs";

const env = await testEnvironment();
const port = Number(process.env.SORT_TEST_PORT || 3118);
const base = `http://localhost:${port}`;
env.APP_ORIGIN = base;
env.NODE_ENV = "production";
env.SESSION_SECRET ||= randomBytes(48).toString("base64url");

let server;
let db;
let passed = 0;
const suffix = randomUUID();
const tempReviewIds = [];
const tempPlaceIds = [];
const tempUserIds = [];

async function check(label, action) {
  await action();
  passed++;
  console.log("PASS " + label);
}

async function getJson(path, status = 200) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(15000) });
  const body = await response.json();
  if (response.status !== status) {
    console.error("Unexpected response:", path, response.status, JSON.stringify(body));
  }
  assert.equal(response.status, status, `${path} expected ${status}, got ${response.status}`);
  assert.equal(body.success, status === 200, path);
  return body;
}

const SERVICE_ENDPOINTS = [
  { endpoint: "hotels", kind: "HOTEL" },
  { endpoint: "restaurants", kind: "RESTAURANT" },
  { endpoint: "attractions", kind: "ATTRACTION" },
];

try {
  db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  const [selected] = await db.query("SELECT DATABASE() AS name");
  assert.match(selected.name, /^tripmate_test_\d+$/);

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

  for (const { endpoint, kind } of SERVICE_ENDPOINTS) {
    await check(`${endpoint} (TC-B08.1 & TC-B08.9): price_asc monotonic across pages with stable ID tie-breaker`, async () => {
      const p1 = await getJson(`/api/${endpoint}?sort=price_asc&page=1&limit=10`);
      const p2 = await getJson(`/api/${endpoint}?sort=price_asc&page=2&limit=10`);
      const items = [...p1.data, ...p2.data];
      assert.ok(items.length >= 12);
      const ids = new Set(items.map((x) => x.id));
      assert.equal(ids.size, items.length, "Duplicate IDs across pages");

      let sawNull = false;
      for (let i = 0; i < items.length; i++) {
        const price = items[i].representative_price;
        if (price === null) {
          sawNull = true;
        } else {
          assert.equal(sawNull, false, "Non-null price appeared after null price");
          if (i > 0 && items[i - 1].representative_price !== null) {
            assert.ok(
              items[i - 1].representative_price <= price,
              `price_asc inversion: ${items[i - 1].representative_price} > ${price}`,
            );
            if (items[i - 1].representative_price === price) {
              assert.ok(items[i - 1].id < items[i].id, "Tie-breaker id ASC failed");
            }
          }
        }
      }
    });

    await check(`${endpoint} (TC-B08.2): price_desc monotonic across pages`, async () => {
      const p1 = await getJson(`/api/${endpoint}?sort=price_desc&page=1&limit=10`);
      const p2 = await getJson(`/api/${endpoint}?sort=price_desc&page=2&limit=10`);
      const items = [...p1.data, ...p2.data];
      assert.ok(items.length >= 12);

      let sawNull = false;
      for (let i = 0; i < items.length; i++) {
        const price = items[i].representative_price;
        if (price === null) {
          sawNull = true;
        } else {
          assert.equal(sawNull, false, "Non-null price appeared after null price");
          if (i > 0 && items[i - 1].representative_price !== null) {
            assert.ok(
              items[i - 1].representative_price >= price,
              `price_desc inversion: ${items[i - 1].representative_price} < ${price}`,
            );
          }
        }
      }
    });

    await check(`${endpoint} (TC-B08.4): name_asc matches Vietnamese collation utf8mb4_vi_0900_ai_ci`, async () => {
      const sqlRows = await db.query(
        "SELECT id FROM places WHERE kind = ? ORDER BY name COLLATE utf8mb4_vi_0900_ai_ci ASC, name ASC, id ASC LIMIT 20",
        [kind],
      );
      const p1 = await getJson(`/api/${endpoint}?sort=name_asc&page=1&limit=10`);
      const p2 = await getJson(`/api/${endpoint}?sort=name_asc&page=2&limit=10`);
      const apiIds = [...p1.data, ...p2.data].map((x) => x.id);
      assert.deepEqual(
        apiIds,
        sqlRows.map((r) => r.id),
      );
    });

    await check(`${endpoint} (TC-B08.5): newest matches crawled_at DESC, id DESC`, async () => {
      const sqlRows = await db.query(
        "SELECT id FROM places WHERE kind = ? ORDER BY crawled_at DESC, id DESC LIMIT 20",
        [kind],
      );
      const p1 = await getJson(`/api/${endpoint}?sort=newest&page=1&limit=10`);
      const p2 = await getJson(`/api/${endpoint}?sort=newest&page=2&limit=10`);
      const apiIds = [...p1.data, ...p2.data].map((x) => x.id);
      assert.deepEqual(
        apiIds,
        sqlRows.map((r) => r.id),
      );
    });

    await check(`${endpoint} (TC-B08.6): recommended returns deterministic real-data order`, async () => {
      const p1 = await getJson(`/api/${endpoint}?sort=recommended&page=1&limit=8`);
      const p1Again = await getJson(`/api/${endpoint}?sort=recommended&page=1&limit=8`);
      assert.deepEqual(
        p1.data.map((x) => x.id),
        p1Again.data.map((x) => x.id),
      );
      // Omitted sort keeps default id ASC order for API backwards compatibility
      const defaultRows = await db.query(
        "SELECT id FROM places WHERE kind = ? ORDER BY id ASC LIMIT 8",
        [kind],
      );
      const def = await getJson(`/api/${endpoint}?page=1&limit=8`);
      assert.deepEqual(
        def.data.map((x) => x.id),
        defaultRows.map((r) => r.id),
      );
    });

    await check(`${endpoint} (TC-B08.7 & TC-B08.8): sort combined with search keyword & filters`, async () => {
      const [sample] = await db.query(
        "SELECT id, name, destination_id FROM places WHERE kind = ? AND destination_id IS NOT NULL ORDER BY id LIMIT 1",
        [kind],
      );
      assert.ok(sample);
      const token = sample.name.split(/\s+/)[0];
      const bySearch = await getJson(
        `/api/${endpoint}?search=${encodeURIComponent(token)}&sort=name_asc&limit=10`,
      );
      assert.ok(bySearch.data.length >= 1);
      const byDest = await getJson(
        `/api/${endpoint}?destinationId=${sample.destination_id}&sort=price_asc&limit=10`,
      );
      assert.ok(byDest.data.every((p) => p.destination_id === sample.destination_id));
      for (let i = 1; i < byDest.data.length; i++) {
        const prev = byDest.data[i - 1].representative_price;
        const curr = byDest.data[i].representative_price;
        if (prev !== null && curr !== null) assert.ok(prev <= curr);
      }
      if (endpoint === "hotels") {
        const byStars = await getJson(`/api/hotels?stars=5&sort=price_desc&limit=10`);
        assert.ok(byStars.data.length >= 1);
        assert.ok(byStars.data.every((p) => p.hotel_details?.star_rating === 5));
        for (let i = 1; i < byStars.data.length; i++) {
          const prev = byStars.data[i - 1].representative_price;
          const curr = byStars.data[i].representative_price;
          if (prev !== null && curr !== null) assert.ok(prev >= curr);
        }
      }
      if (endpoint === "attractions") {
        const [cat] = await db.query("SELECT category_id FROM attraction_details LIMIT 1");
        const byCat = await getJson(
          `/api/attractions?categoryId=${cat.category_id}&sort=price_asc&limit=10`,
        );
        assert.ok(byCat.data.length >= 1);
        assert.ok(byCat.data.every((p) => p.attraction_details?.category_id === cat.category_id));
      }
    });

    await check(`${endpoint} (TC-B08.13 & TC-B08.14): invalid sort returns 400 and empty search returns []`, async () => {
      for (const bad of ["sort=invalid", "sort=", "sort=price_asc;DROP%20TABLE%20places", "sort=price_asc&sort=newest"]) {
        await getJson(`/api/${endpoint}?${bad}`, 400);
      }
      const empty = await getJson(`/api/${endpoint}?search=TRIPMATE_NO_MATCH_9702&sort=price_asc`, 200);
      assert.deepEqual(empty.data, []);
      assert.equal(empty.pagination.total, 0);
    });
  }

  await check("TC-B08.3 & TC-B08.12 rating_desc uses Bayesian damping (multi-review > single 5.0) and unrated places stay last with null rating", async () => {
    // Create 5 temporary reviewer users on isolated test DB
    for (let i = 0; i < 5; i++) {
      const uRes = await db.query(
        "INSERT INTO users (email, password_hash, full_name, role, status, created_at, updated_at) VALUES (?, 'x', ?, 'USER', 'ACTIVE', NOW(3), NOW(3))",
        [`sort-reviewer-${i}-${suffix}@example.test`, `Reviewer ${i}`],
      );
      tempUserIds.push(Number(uRes.insertId));
    }

    for (const { endpoint, kind } of SERVICE_ENDPOINTS) {
      const [pMulti, pSingle, pUnrated] = await db.query(
        "SELECT id FROM places WHERE kind = ? ORDER BY id DESC LIMIT 3",
        [kind],
      );
      // Remove any existing reviews on these 3 places first if any, though usually none
      // pMulti: 5 reviews averaging 4.8 (4x5 + 1x4 -> Bayesian = (24 + 10.5)/8 = 4.3125)
      for (let i = 0; i < 5; i++) {
        const rid = randomUUID();
        tempReviewIds.push(rid);
        await db.query(
          "INSERT INTO place_reviews (id, place_id, user_id, rating, comment, verified_booking, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'QA sort review', 0, 'VISIBLE', NOW(3), NOW(3))",
          [rid, pMulti.id, tempUserIds[i], i < 4 ? 5 : 4],
        );
      }
      // pSingle: 1 review of 5.0 (Bayesian = (5 + 10.5)/4 = 3.875)
      const ridSingle = randomUUID();
      tempReviewIds.push(ridSingle);
      await db.query(
        "INSERT INTO place_reviews (id, place_id, user_id, rating, comment, verified_booking, status, created_at, updated_at) VALUES (?, ?, ?, 5, 'QA single review', 0, 'VISIBLE', NOW(3), NOW(3))",
        [ridSingle, pSingle.id, tempUserIds[0]],
      );

      const res = await getJson(`/api/${endpoint}?sort=rating_desc&limit=100`);
      const idxMulti = res.data.findIndex((p) => p.id === pMulti.id);
      const idxSingle = res.data.findIndex((p) => p.id === pSingle.id);
      const idxUnrated = res.data.findIndex((p) => p.id === pUnrated.id);
      assert.ok(idxMulti !== -1 && idxSingle !== -1 && idxUnrated !== -1);
      if (kind !== "HOTEL") {
        // Restaurants & attractions have no source_rating, so pMulti (5x4.8) must beat pSingle (1x5.0), and pUnrated must be after both
        assert.ok(idxMulti < idxSingle, `${endpoint}: expected multi-review (${idxMulti}) before single (${idxSingle})`);
        assert.ok(idxSingle < idxUnrated, `${endpoint}: expected single (${idxSingle}) before unrated (${idxUnrated})`);
        assert.equal(res.data[idxUnrated].review_average, null);
        assert.equal(res.data[idxUnrated].source_rating, null);
      } else {
        // Hotels have source_rating, so pMulti and pSingle both use their place_reviews average with higher Bayesian score than single
        assert.ok(idxMulti < idxSingle, `hotels: expected multi-review (${idxMulti}) before single (${idxSingle})`);
      }
    }
  });

  await check("TC-B08.11 null price places always sort LAST in both price_asc and price_desc", async () => {
    const [src] = await db.query("SELECT id FROM data_sources ORDER BY id LIMIT 1");
    const [dest] = await db.query("SELECT id FROM destinations ORDER BY id LIMIT 1");
    const [cat] = await db.query("SELECT id FROM attraction_categories ORDER BY id LIMIT 1");

    for (const { endpoint, kind } of SERVICE_ENDPOINTS) {
      const slug = `sort-null-${kind.toLowerCase()}-${suffix}`;
      const ins = await db.query(
        "INSERT INTO places (source_id,external_id,kind,destination_id,destination_origin,name,slug,description_origin,description_is_generated,address_is_fallback,opening_hours_origin,opening_hours_is_demo,source_url,crawled_at) VALUES (?,?,?,?,'SOURCE_FIELD',?,?,'MISSING',0,0,'MISSING',0,'https://example.test',UTC_TIMESTAMP(3))",
        [src.id, slug, kind, dest?.id ?? null, `Null Price ${kind} ${suffix}`, slug],
      );
      const pid = Number(ins.insertId);
      tempPlaceIds.push({ id: pid, kind });
      if (kind === "HOTEL") {
        await db.query("INSERT INTO hotel_details (place_id, kind) VALUES (?, 'HOTEL')", [pid]);
      } else if (kind === "RESTAURANT") {
        await db.query(
          "INSERT INTO restaurant_details (place_id, kind, average_cost_per_person) VALUES (?, 'RESTAURANT', NULL)",
          [pid],
        );
      } else {
        await db.query(
          "INSERT INTO attraction_details (place_id, kind, category_id, ticket_price, price_is_demo) VALUES (?, 'ATTRACTION', ?, NULL, 0)",
          [pid, cat.id],
        );
      }

      const ascFirst = await getJson(`/api/${endpoint}?sort=price_asc&limit=100`);
      const ascLastPage =
        ascFirst.pagination.totalPages > 1
          ? await getJson(`/api/${endpoint}?sort=price_asc&limit=100&page=${ascFirst.pagination.totalPages}`)
          : ascFirst;
      const lastAsc = ascLastPage.data.at(-1);
      assert.equal(lastAsc.id, pid, `${endpoint} price_asc: null-price should be last`);
      assert.equal(lastAsc.representative_price, null);

      const descFirst = await getJson(`/api/${endpoint}?sort=price_desc&limit=100`);
      const descLastPage =
        descFirst.pagination.totalPages > 1
          ? await getJson(`/api/${endpoint}?sort=price_desc&limit=100&page=${descFirst.pagination.totalPages}`)
          : descFirst;
      const lastDesc = descLastPage.data.at(-1);
      assert.equal(lastDesc.id, pid, `${endpoint} price_desc: null-price should be last`);
      assert.equal(lastDesc.representative_price, null);
    }
  });

  await check("places unified endpoint supports all sort options & rejects invalid sort", async () => {
    for (const sort of ["recommended", "price_asc", "price_desc", "rating_desc", "name_asc", "newest"]) {
      const res = await getJson(`/api/places?sort=${sort}&limit=10`);
      assert.equal(res.data.length, 10);
    }
    await getJson("/api/places?sort=bad_sort", 400);
  });

  await check("ratings above 5 in source_rating are clamped to 5.0 in list and detail APIs", async () => {
    const listRes = await getJson("/api/hotels?sort=rating_desc&limit=50");
    assert.ok(listRes.data.length > 0);
    for (const item of listRes.data) {
      if (item.source_rating != null) {
        assert.ok(Number(item.source_rating) <= 5, `List source_rating > 5 for id ${item.id}: ${item.source_rating}`);
      }
      if (item.review_average != null) {
        assert.ok(Number(item.review_average) <= 5, `List review_average > 5 for id ${item.id}: ${item.review_average}`);
      }
    }
    const [aboveFive] = await db.query("SELECT id FROM places WHERE kind = 'HOTEL' AND source_rating > 5 LIMIT 1");
    assert.ok(aboveFive, "Expected at least one hotel with source_rating > 5 in test DB");
    const detailRes = await getJson(`/api/hotels/${aboveFive.id}`);
    assert.equal(Number(detailRes.data.source_rating), 5);
  });

  console.log(`RESULT TC-B08: ${passed} PASS, 0 FAIL`);
} finally {
  server?.kill();
  if (db) {
    for (const id of tempReviewIds) {
      await db.query("DELETE FROM place_reviews WHERE id = ?", [id]).catch(() => {});
    }
    for (const item of tempPlaceIds) {
      if (item.kind === "HOTEL") await db.query("DELETE FROM hotel_details WHERE place_id = ?", [item.id]).catch(() => {});
      if (item.kind === "RESTAURANT") await db.query("DELETE FROM restaurant_details WHERE place_id = ?", [item.id]).catch(() => {});
      if (item.kind === "ATTRACTION") await db.query("DELETE FROM attraction_details WHERE place_id = ?", [item.id]).catch(() => {});
      await db.query("DELETE FROM places WHERE id = ?", [item.id]).catch(() => {});
    }
    for (const uid of tempUserIds) {
      await db.query("DELETE FROM users WHERE id = ?", [uid]).catch(() => {});
    }
    const backup = JSON.parse(await readFile(".local/backup.json", "utf8"));
    const expectedV1 = catalogSnapshot(JSON.parse(await readFile(backup.snapshot, "utf8")));
    const actualAfter = await snapshot(db);
    for (const name of Object.keys(expectedV1)) {
      assert.deepEqual(actualAfter[name], expectedV1[name], `V1 table changed after cleanup: ${name}`);
    }
    await db.end();
  }
}
