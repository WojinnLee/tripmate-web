import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdir, writeFile } from "node:fs/promises";
import { testEnvironment } from "./with-test-db.mjs";
import { mariadb, connectionOptions, catalogSnapshot, snapshot } from "./db-tools.mjs";
import { Browser, sleep } from "../.agents/skills/design-taste-frontend/scripts/lib/cdp.mjs";

// A deliberately small fixture, on the already configured test database only.
// This never runs the optional SQL file or the bulk demo seed.
const env = await testEnvironment();
const port = Number(process.env.BOOKING_TEST_PORT || 3116);
const base = `http://localhost:${port}`;
env.APP_ORIGIN = base;
env.NODE_ENV = "production";
env.SESSION_SECRET ||= randomBytes(48).toString("base64url");
const suffix = randomUUID();
const password = randomBytes(6).toString("hex");
const day = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
const addDays = (n) => new Date(new Date(day + "T00:00:00Z").getTime() + n * 86400000).toISOString().slice(0, 10);
const contact = { contactName: "Booking QA", contactEmail: "booking-qa@example.test", contactPhone: "0901234567" };
const results = [];
const users = [];
const fixtures = {};
let db, server, browser, before, completed = false, logs = "", current = "setup";
async function check(label, action) {
  current = label;
  await action();
  results.push(label);
  console.log("PASS " + label);
}
async function call(path, { method = "GET", user, input, key, status = 200 } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(user?.cookie ? { Cookie: user.cookie } : {}),
      ...(method !== "GET" ? { Origin: base, "X-TripMate-CSRF": "1" } : {}),
      ...(input !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: input === undefined ? undefined : JSON.stringify(input),
    signal: AbortSignal.timeout(30000),
  });
  const body = await response.json();
  assert.equal(response.status, status, `${method} ${path}: ${body.message}`);
  assert.equal(body.success, status >= 200 && status < 300);
  return { data: body.data, body, response };
}
const hotelItem = (offset = 0, quantity = 1, nights = 2, guests = {}) => ({ serviceType: "HOTEL", placeId: fixtures.hotelId, roomTypeId: fixtures.roomId, checkIn: addDays(offset), checkOut: addDays(offset + nights), quantity, ...guests });
const ticketItem = (offset = 0, quantity = 1) => ({ serviceType: "ATTRACTION", placeId: fixtures.attractionId, ticketTypeId: fixtures.ticketId, date: addDays(offset), quantity });
const tableItem = (startTime = "12:00", endTime = "13:00", guestCount = 2, date = day) => ({ serviceType: "RESTAURANT", placeId: fixtures.restaurantId, tableId: fixtures.tableId, date, startTime, endTime, guestCount });
const book = (user, items, options = {}) => call("/api/bookings", { method: "POST", user, key: randomUUID(), status: 201, ...options, input: { ...contact, items, ...options.input } });
const cancel = (user, id, status = 200) => call(`/api/bookings/${id}/cancel`, { method: "PATCH", user, status });
const hotelQuote = (offset = 0, quantity = 1, nights = 2, extra = "") => call(`/api/hotels/${fixtures.hotelId}/availability?checkIn=${addDays(offset)}&checkOut=${addDays(offset + nights)}&quantity=${quantity}${extra}`).then(({ data }) => data.find(r => r.roomTypeId === fixtures.roomId));
const heldRooms = async () => (await db.query("SELECT COALESCE(SUM(reserved_rooms),0) n FROM room_inventory WHERE room_type_id=?", [fixtures.roomId]))[0].n.toString();
const bookingCount = async () => (await db.query("SELECT COUNT(*) n FROM bookings WHERE user_id IN (?,?)", users.map(u => u.id)))[0].n.toString();

async function cleanup() {
  // Every deletion is bounded to the two users or explicit newly inserted IDs.
  for (const user of users) {
    await db.query("DELETE r FROM restaurant_reservations r JOIN booking_items i ON i.id=r.booking_item_id JOIN bookings b ON b.id=i.booking_id WHERE b.user_id=?", [user.id]);
    await db.query("DELETE h FROM booking_status_history h JOIN bookings b ON b.id=h.booking_id WHERE b.user_id=?", [user.id]);
    await db.query("DELETE i FROM booking_items i JOIN bookings b ON b.id=i.booking_id WHERE b.user_id=?", [user.id]);
    await db.query("DELETE FROM bookings WHERE user_id=?", [user.id]);
    await db.query("DELETE FROM user_sessions WHERE user_id=?", [user.id]);
    await db.query("DELETE FROM users WHERE id=?", [user.id]);
  }
  if (fixtures.roomId) {
    await db.query("DELETE FROM room_inventory WHERE room_type_id=?", [fixtures.roomId]);
    await db.query("DELETE FROM room_rates WHERE room_type_id=?", [fixtures.roomId]);
    await db.query("DELETE FROM room_types WHERE id=?", [fixtures.roomId]);
  }
  if (fixtures.tableId) await db.query("DELETE FROM restaurant_tables WHERE id=?", [fixtures.tableId]);
  if (fixtures.scheduleId) await db.query("DELETE FROM restaurant_schedules WHERE id=?", [fixtures.scheduleId]);
  if (fixtures.ticketId) {
    await db.query("DELETE FROM ticket_inventory WHERE ticket_type_id=?", [fixtures.ticketId]);
    await db.query("DELETE FROM ticket_types WHERE id=?", [fixtures.ticketId]);
  }
  if (fixtures.createdRestaurantId) {
    await db.query("DELETE FROM restaurant_details WHERE place_id=?", [fixtures.createdRestaurantId]);
    await db.query("DELETE FROM places WHERE id=?", [fixtures.createdRestaurantId]);
  }
}

try {
  await new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () => reject(new Error(`Port ${port} occupied; refusing write tests against an unrelated process`)));
    probe.listen({ port, host: "::" }, () => probe.close(resolve));
  });
  db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  assert.equal((await db.query("SELECT DATABASE() name"))[0].name, env.TEST_DATABASE_NAME);
  assert.match(env.TEST_DATABASE_NAME, /^tripmate_test_\d+$/);
  before = catalogSnapshot(await snapshot(db));
  fixtures.hotelId = Number((await db.query("SELECT place_id FROM hotel_details ORDER BY place_id LIMIT 1"))[0].place_id);
  fixtures.attractionId = Number((await db.query("SELECT place_id FROM attraction_details ORDER BY place_id LIMIT 1"))[0].place_id);
  let restaurant = (await db.query("SELECT r.place_id FROM restaurant_details r LEFT JOIN restaurant_schedules s ON s.restaurant_id=r.place_id WHERE s.id IS NULL ORDER BY r.place_id LIMIT 1"))[0];
  if (!restaurant) {
    const [src] = await db.query("SELECT id FROM data_sources ORDER BY id LIMIT 1");
    const [dest] = await db.query("SELECT id FROM destinations ORDER BY id LIMIT 1");
    const inserted = await db.query("INSERT INTO places (source_id,external_id,kind,destination_id,destination_origin,name,slug,description_origin,description_is_generated,address_is_fallback,opening_hours_origin,opening_hours_is_demo,source_url,crawled_at) VALUES (?,?,'RESTAURANT',?,'SOURCE_FIELD',?,?,'MISSING',0,0,'MISSING',0,'https://example.test',UTC_TIMESTAMP(3))", [src.id, "book-rest-" + suffix, dest?.id ?? null, "Booking QA Restaurant " + suffix, "book-rest-" + suffix]);
    const restId = Number(inserted.insertId);
    await db.query("INSERT INTO restaurant_details (place_id,kind) VALUES (?,'RESTAURANT')", [restId]);
    fixtures.createdRestaurantId = restId;
    restaurant = { place_id: restId };
  }
  fixtures.restaurantId = Number(restaurant.place_id);
  fixtures.roomId = Number((await db.query("INSERT INTO room_types (hotel_id,name,slug,max_adults,max_children,price_is_demo) VALUES (?,?,?,?,?,1)", [fixtures.hotelId, "Booking QA " + suffix, "booking-qa-" + suffix, 2, 1])).insertId);
  for (const [offset, price, total] of [[0,"1200000.25",2],[1,"1500000.75",2],[3,"900000.00",1],[4,"900000.00",1],[7,"900000.00",1]]) {
    await db.query("INSERT INTO room_rates (room_type_id,rate_date,price,currency,updated_at) VALUES (?,?,?,'VND',UTC_TIMESTAMP(3))", [fixtures.roomId, addDays(offset), price]);
    if (offset !== 7) await db.query("INSERT INTO room_inventory (room_type_id,inventory_date,total_rooms,reserved_rooms,updated_at) VALUES (?,?,?,0,UTC_TIMESTAMP(3))", [fixtures.roomId, addDays(offset), total]);
  }
  fixtures.tableId = Number((await db.query("INSERT INTO restaurant_tables (restaurant_id,table_code,capacity,status,updated_at) VALUES (?,?,4,'ACTIVE',UTC_TIMESTAMP(3))", [fixtures.restaurantId, "QA-" + suffix])).insertId);
  fixtures.scheduleId = Number((await db.query("INSERT INTO restaurant_schedules (restaurant_id,weekday,open_minute,close_minute,max_duration,updated_at) VALUES (?,?,540,1200,120,UTC_TIMESTAMP(3))", [fixtures.restaurantId, new Date(day).getUTCDay()])).insertId);
  fixtures.ticketId = Number((await db.query("INSERT INTO ticket_types (attraction_id,name,price,currency,status,updated_at) VALUES (?,?,'123456.78','VND','ACTIVE',UTC_TIMESTAMP(3))", [fixtures.attractionId, "Booking QA " + suffix])).insertId);
  for (const offset of [0,1,3,4]) await db.query("INSERT INTO ticket_inventory (ticket_type_id,inventory_date,total_quantity,reserved_quantity,updated_at) VALUES (?,?,1,0,UTC_TIMESTAMP(3))", [fixtures.ticketId, addDays(offset)]);
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", b => logs += b);
  server.stderr.on("data", b => logs += b);
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error("Test server exited");
    try { if ((await fetch(base + "/api/places?limit=1", { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch {}
    await sleep(200);
  }
  assert.ok(ready, "Test server did not become ready");
  for (const name of ["owner", "other"]) {
    const email = `booking-${name}-${suffix}@example.test`;
    const { data } = await call("/api/auth/register", { method: "POST", input: { email, password }, status: 201 });
    const user = { ...data, email, password };
    users.push(user);
    const { response } = await call("/api/auth/login", { method: "POST", input: { email, password } });
    user.cookie = response.headers.getSetCookie().map(c => c.split(";")[0]).join("; ");
  }
  const [owner, other] = users;
  await check("daily room prices use exact decimals and exclude checkout day", async () => {
    const q = await hotelQuote(0, 2, 2, "&adults=4&children=2");
    assert.equal(q.available, true); assert.equal(Number(q.totalAmount), 5400002); assert.equal(q.nights.length, 2);
    assert.equal(q.availableRooms, 2); assert.equal(q.maxAdults, 2); assert.equal(q.maxChildren, 1);
  });
  await check("adult and child room capacity is enforced on availability and booking", async () => {
    for (const guests of [{ adults: 5, children: 0 }, { adults: 2, children: 3 }]) {
      const q = await hotelQuote(0, 2, 2, `&adults=${guests.adults}&children=${guests.children}`);
      assert.equal(q.reason, "CAPACITY_EXCEEDED"); assert.equal(q.available, false);
      await book(owner, [hotelItem(0, 2, 2, guests)], { status: 409 });
    }
    assert.equal(await heldRooms(), "0");
  });
  await check("unknown room capacity cannot assert guest suitability", async () => {
    await db.query("UPDATE room_types SET max_adults=NULL WHERE id=?", [fixtures.roomId]);
    const q = await hotelQuote(0, 1, 2, "&adults=1&children=0");
    assert.equal(q.reason, "MISSING_CAPACITY"); assert.equal(q.available, false);
    await book(owner, [hotelItem(0, 1, 2, { adults: 1, children: 0 })], { status: 409 });
    await db.query("UPDATE room_types SET max_adults=2 WHERE id=?", [fixtures.roomId]);
  });
  await check("missing daily price or inventory prevents booking", async () => {
    assert.equal((await hotelQuote(6, 1, 1)).reason, "MISSING_RATE");
    assert.equal((await hotelQuote(7, 1, 1)).reason, "MISSING_INVENTORY");
    for (const offset of [6, 7]) await book(owner, [hotelItem(offset, 1, 1)], { status: 409 });
  });
  await check("changed total rolls back order, history and held inventory", async () => {
    const count = await bookingCount();
    const r = await book(owner, [hotelItem()], { input: { expectedTotal: "1.00" }, status: 409 });
    assert.equal(r.body.error.code, "PRICE_CHANGED"); assert.equal(await heldRooms(), "0"); assert.equal(await bookingCount(), count);
  });
  await check("changed nightly prices require review even if aggregate total is unchanged", async () => {
    const q = await hotelQuote();
    assert.match(q.quoteToken, /^[a-f0-9]{64}$/);
    await db.query("UPDATE room_rates SET price=CASE rate_date WHEN ? THEN '1200100.25' ELSE '1499900.75' END WHERE room_type_id=? AND rate_date IN (?,?)", [day, fixtures.roomId, day, addDays(1)]);
    const r = await book(owner, [{ ...hotelItem(), expectedQuote: q.quoteToken }], { input: { expectedTotal: "2700001.00" }, status: 409 });
    assert.equal(r.body.error.code, "PRICE_CHANGED"); assert.equal(await heldRooms(), "0");
    await db.query("UPDATE room_rates SET price=CASE rate_date WHEN ? THEN '1200000.25' ELSE '1500000.75' END WHERE room_type_id=? AND rate_date IN (?,?)", [day, fixtures.roomId, day, addDays(1)]);
  });
  let hotelBooking;
  await check("concurrent retries create one order and hold each night once", async () => {
    const key = randomUUID();
    const payload = [hotelItem(0, 2, 2, { adults: 4, children: 2 })];
    const orders = await Promise.all([book(owner, payload, { key }), book(owner, payload, { key })]);
    assert.equal(orders[0].data.id, orders[1].data.id); hotelBooking = orders[0].data;
    assert.equal(Number(hotelBooking.total_amount), 5130001.9); assert.equal(await heldRooms(), "4"); assert.equal(hotelBooking.payments.length, 0);
    assert.equal(hotelBooking.cancellation.canCancel, true);
    assert.equal(hotelBooking.cancellation.deadline, new Date(new Date(day + "T00:00:00Z").getTime() - 7 * 3600000).toISOString());
  });
  await check("only owner can read or cancel an order", async () => {
    await call(`/api/bookings/${hotelBooking.id}`, { user: other, status: 403 });
    await cancel(other, hotelBooking.id, 403);
    const own = (await call(`/api/bookings/${hotelBooking.id}`, { user: owner })).data;
    assert.equal(own.contact_name, contact.contactName); assert.equal(own.history.length, 1);
    const list = (await call("/api/bookings?limit=10&page=1", { user: other })).data;
    assert.equal(list.some(b => b.id === hotelBooking.id), false);
  });
  await check("snapshot and double cancellation keep historic prices and release once", async () => {
    await db.query("UPDATE room_rates SET price='999.00' WHERE room_type_id=? AND rate_date=?", [fixtures.roomId, day]);
    const own = (await call(`/api/bookings/${hotelBooking.id}`, { user: owner })).data;
    assert.equal(Number(own.total_amount), 5130001.9); assert.equal(Number(own.items[0].pricing_snapshot.nights[0].price), 1200000.25);
    const a = (await cancel(owner, hotelBooking.id)).data, b = (await cancel(owner, hotelBooking.id)).data;
    assert.equal(a.status, "CANCELLED"); assert.equal(b.history.length, 2); assert.equal(await heldRooms(), "0"); assert.equal(b.cancellation.canCancel, false);
  });
  await check("two users competing for the last room yield one successful hold", async () => {
    const r = await Promise.all(users.map(user => fetch(base + "/api/bookings", { method: "POST", headers: { Cookie: user.cookie, Origin: base, "X-TripMate-CSRF": "1", "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ ...contact, items: [hotelItem(3, 1, 1)] }) })));
    assert.deepEqual(r.map(x => x.status).sort(), [201,409]);
    for (let i = 0; i < r.length; i++) if (r[i].status === 201) await cancel(users[i], (await r[i].json()).data.id);
    assert.equal(await heldRooms(), "0");
  });
  await check("restaurant capacity, opening hours, duration and missing schedule are enforced", async () => {
    for (const item of [tableItem("12:00","13:00",5), tableItem("08:00","09:00"), tableItem("12:00","15:00"), tableItem("12:00","13:00",2,addDays(1))]) await book(owner, [item], { status: 409 });
  });
  await check("one-table reservation has no prepayment; overlaps block and cancellation reopens", async () => {
    const a = (await book(owner, [tableItem()])).data;
    assert.equal(Number(a.total_amount), 0); assert.equal(a.payments.length, 0); assert.equal(a.items[0].reservation.guest_count, 2);
    await book(other, [tableItem("12:30","13:30")], { status: 409 });
    await cancel(owner, a.id); await cancel(owner, a.id);
    const b = (await book(other, [tableItem()])).data; await cancel(other, b.id);
  });
  await check("ticket availability needs active type, configured inventory and enough quantity", async () => {
    await book(owner, [ticketItem(0,2)], { status: 409 }); await book(owner, [ticketItem(2)], { status: 409 });
    await db.query("UPDATE ticket_types SET status='INACTIVE' WHERE id=?", [fixtures.ticketId]);
    await book(owner, [ticketItem()], { status: 409 });
    await db.query("UPDATE ticket_types SET status='ACTIVE' WHERE id=?", [fixtures.ticketId]);
    const a = (await book(owner, [ticketItem()], { input: { expectedTotal: "117283.94" } })).data;
    assert.equal(Number(a.total_amount), 117283.94); await cancel(owner, a.id); await cancel(owner, a.id);
    assert.equal(Number((await db.query("SELECT reserved_quantity FROM ticket_inventory WHERE ticket_type_id=? AND inventory_date=?", [fixtures.ticketId, day]))[0].reserved_quantity),0);
  });
  await check("failure in later item rolls back earlier hold and all new order rows", async () => {
    const count = await bookingCount();
    await book(owner, [ticketItem(1), hotelItem(7,1,1)], { status: 409 });
    assert.equal(await bookingCount(), count);
    assert.equal(Number((await db.query("SELECT reserved_quantity FROM ticket_inventory WHERE ticket_type_id=? AND inventory_date=?", [fixtures.ticketId, addDays(1)]))[0].reserved_quantity),0);
  });
  await check("client cannot assign totals or status; login required for creation", async () => {
    for (const input of [{totalAmount:"1"},{status:"CONFIRMED"}]) await book(owner,[ticketItem(1)],{input,status:400});
    await book(undefined,[ticketItem(1)],{status:401});
  });
  if (process.env.BOOKING_BROWSER === "1") {
    // Browser assertions are kept with the focused suite and use these same isolated fixtures.
    browser = await Browser.launch();
    await mkdir(".local/booking-flow", { recursive: true });
    await runBrowser({ browser, owner, fixtures, base, day, addDays, check });
  }
  completed = true;
} finally {
  if (browser) await browser.close();
  if (server) { const ended = once(server,"exit"); server.kill(); await Promise.race([ended,sleep(3000)]); }
  if (db) {
    try {
      await cleanup();
      if (before) assert.deepEqual(catalogSnapshot(await snapshot(db)), before, "catalog restored after focused fixtures");
    } finally { await db.end(); }
  }
  await mkdir(".local", { recursive: true });
  await writeFile(".local/booking-flow-results.json", JSON.stringify({ completed, passed: results.length, current, results }, null, 2));
  await writeFile(".local/booking-flow-server.log", logs);
}

async function runBrowser({ browser, owner, fixtures, base, day, addDays, check }) {
  for (const [width, height] of [[1440,900],[768,1024],[390,844]]) {
    const page = await browser.newPage({ width, height });
    const until = async (predicate, label) => {
      for (let i=0;i<100;i++) { if (await page.eval(predicate)) return; await sleep(100); }
      throw new Error("Browser timeout: " + label);
    };
    const clickText = async (text) => {
      await page.eval(text => {
        const button = [...document.querySelectorAll("button")].find(b => b.textContent.trim() === text && !b.disabled);
        if (!button) throw Error("Missing enabled button " + text);
        button.click();
      }, text);
      await sleep(100);
    };
    const fill = async (name, value) => page.eval(({name,value}) => {
      const field = document.querySelector(`[name="${name}"]`);
      if (!field) throw Error("Missing field " + name);
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(field,value);
      field.dispatchEvent(new Event("input",{bubbles:true}));
    }, {name,value});
    await page.goto(base);
    await page.eval(async () => fetch("/api/auth/logout",{method:"POST",headers:{"X-TripMate-CSRF":"1"}}));
    for (const service of ["hotels","restaurants","attractions"]) {
      const id = service === "hotels" ? fixtures.hotelId : service === "restaurants" ? fixtures.restaurantId : fixtures.attractionId;
      const query = service === "hotels" ? `startDate=${addDays(3)}&endDate=${addDays(5)}&rooms=1&adults=2&children=0` : service === "restaurants" ? `startDate=${day}&startTime=12:00&endTime=13:00&guestCount=2` : `startDate=${addDays(3)}&quantity=1`;
      await page.goto(`${base}/services/${service}/${id}?${query}`);
      await until(() => !!document.querySelector('[name="startDate"]'), "service load");
      await clickText("Kiểm tra còn chỗ");
      await until(() => document.querySelectorAll(".service-option").length > 0, "availability");
      await check(`${width} ${service}: service options fit viewport`,async () => {
        assert.ok(await page.eval(() => document.documentElement.scrollWidth <= innerWidth));
      });
      await page.screenshot({path:`.local/booking-flow/${service}-options-${width}.jpg`,fullPage:true});
      const selectFixture = async () => {
        await page.eval(suffix => {
          const option = [...document.querySelectorAll(".service-option")].find(a => a.querySelector("h3")?.textContent.includes(suffix));
          const button = option?.querySelector("button");
          if (!button || button.disabled) throw Error("Fixture option unavailable");
          button.click();
        },suffix);
        await until(() => !!document.querySelector('[name="contactName"]'),"contact form");
      };
      await selectFixture();
      await until(() => document.activeElement?.id === "booking-summary-title","selection focus");
      await check(`${width} ${service}: selection focuses the booking summary`,async () => {
        assert.equal(await page.eval(() => document.activeElement?.id),"booking-summary-title");
        if (width <= 760) assert.ok(await page.eval(() => {const box=document.querySelector("#booking-summary-title").getBoundingClientRect();return box.top>=0&&box.bottom<=innerHeight;}));
      });
      for (const [name,value] of Object.entries(contact)) await fill(name,value);
      await clickText("Kiểm tra thông tin");
      if (service === "hotels") {
        await clickText("Đăng nhập để xác nhận");
        await until(() => !!document.querySelector('dialog[open] [name="email"]'),"login modal");
        await fill("email",owner.email);
        await page.eval(() => document.querySelector('dialog[open] .auth-email-action').click());
        await until(() => !!document.querySelector('dialog[open] [name="password"]'),"password stage");
        await fill("password",owner.password);
        await page.eval(() => document.querySelector('dialog[open] .auth-email-action').click());
        await until(() => !document.querySelector('dialog[open]') && [...document.querySelectorAll("button")].some(b => b.textContent.trim()==="Xác nhận đặt"),"login completed");
        await check(`${width}: login preserves service selection and contact`,async () => {
          assert.ok(await page.eval(({suffix,contact}) => document.querySelector(".service-summary")?.textContent.includes(suffix) && document.querySelector('[name="contactPhone"]').value===contact.contactPhone,{suffix,contact}));
        });
      }
      if (service === "hotels" && width === 1440) {
        await db.query("UPDATE room_rates SET price=price+1 WHERE room_type_id=? AND rate_date=?",[fixtures.roomId,addDays(3)]);
        await clickText("Xác nhận đặt");
        await until(() => document.querySelector(".booking-notice")?.textContent.includes("Giá đã thay đổi"),"price change warning");
        await check("browser changed price requires new choice and explicit review",async () => {
          assert.equal(await page.eval(() => !!document.querySelector(".booking-review")),false);
        });
        await clickText("Kiểm tra còn chỗ");
        await until(() => document.querySelectorAll(".service-option").length>0,"refreshed quote");
        await selectFixture();
        await clickText("Kiểm tra thông tin");
        // Fault injection: let the server commit, then drop its response once.
        await page.eval(() => {
          const original = window.fetch.bind(window);
          window.__lostBooking = null;
          let dropped = false, challenged = false;
          window.fetch = async (input,init) => {
            if (dropped && !challenged && String(input)==="/api/bookings" && init?.method==="POST") {
              challenged=true;
              window.__bookingChallenged={body:init.body,key:new Headers(init.headers).get("Idempotency-Key")};
              return new Response(JSON.stringify({success:false,message:"Phiên đăng nhập cần được xác nhận lại",error:{code:"UNAUTHORIZED"}}),{status:401,headers:{"Content-Type":"application/json"}});
            }
            const response = await original(input,init);
            if (!dropped && String(input)==="/api/bookings" && init?.method==="POST" && response.ok) {
              dropped=true;
              window.__lostBooking={body:init.body,key:new Headers(init.headers).get("Idempotency-Key"),id:(await response.clone().json()).data.id};
              throw new TypeError("Simulated lost response after commit");
            }
            if (dropped && String(input)==="/api/bookings" && init?.method==="POST") window.__bookingRetry={body:init.body,key:new Headers(init.headers).get("Idempotency-Key")};
            return response;
          };
        });
      }
      await clickText("Xác nhận đặt");
      if (service === "hotels" && width === 1440) {
        await until(() => [...document.querySelectorAll("button")].some(b => b.textContent.trim()==="Thử lại cùng yêu cầu"),"ambiguous response retry");
        await clickText("Thử lại cùng yêu cầu");
        await until(() => !!document.querySelector('dialog[open] [name="email"]'),"reauthentication after ambiguous request");
        if (!await page.eval(() => !!document.querySelector('dialog[open] [name="password"]'))) {
          await fill("email",owner.email);
          await page.eval(() => document.querySelector('dialog[open] .auth-email-action').click());
          await until(() => !!document.querySelector('dialog[open] [name="password"]'),"reauth password");
        }
        await fill("password",owner.password);
        await page.eval(() => document.querySelector('dialog[open] .auth-email-action').click());
        await until(() => !document.querySelector('dialog[open]') && [...document.querySelectorAll("button")].some(b => b.textContent.trim()==="Thử lại cùng yêu cầu"),"same account restored");
        await check("browser 401 after lost response retains original immutable request",async () => {
          assert.ok(await page.eval(() => window.__lostBooking?.body===window.__bookingChallenged?.body && window.__lostBooking?.key===window.__bookingChallenged?.key));
        });
        await clickText("Thử lại cùng yêu cầu");
      }
      await until(() => location.pathname.startsWith("/bookings/") && !!document.querySelector(".booking-code"),"booking detail");
      await check(`${width} ${service}: booking detail and cancellation policy rendered`,async () => {
        assert.ok(await page.eval(() => document.querySelector(".booking-policy")?.textContent.includes("Hạn hủy") && document.querySelector(".booking-definition")?.textContent.includes("0901234567")));
        assert.ok(await page.eval(() => document.documentElement.scrollWidth<=innerWidth));
      });
      if (service === "hotels" && width === 1440) {
        await check("browser lost-response retry reuses identical key/body and same order",async () => {
          assert.ok(await page.eval(() => window.__lostBooking?.body===window.__bookingRetry?.body && window.__lostBooking?.key===window.__bookingRetry?.key && location.pathname===`/bookings/${window.__lostBooking.id}`));
        });
      }
      await page.screenshot({path:`.local/booking-flow/${service}-detail-${width}.jpg`,fullPage:true});
      await clickText("Hủy đơn đặt dịch vụ");
      await until(() => !!document.querySelector(".booking-cancel-dialog[open]"),"cancel confirmation");
      await clickText("Giữ lại đơn");
      await check(`${width} ${service}: cancelling confirmation preserves order`,async () => {
        assert.equal(await page.eval(() => !!document.querySelector(".booking-status.status-pending")),true);
      });
      await clickText("Hủy đơn đặt dịch vụ");
      await clickText("Xác nhận hủy đơn");
      await until(() => !!document.querySelector(".booking-status.status-cancelled"),"cancelled detail");
      try {
        await until(() => document.activeElement?.tagName === "H1" && !!document.activeElement.closest("#main-content"),"cancel focus fallback");
      } catch (error) {
        console.error("Cancel focus diagnostic",await page.eval(() => ({tag:document.activeElement?.tagName,id:document.activeElement?.id,className:document.activeElement?.className,headingTabIndex:document.querySelector("#main-content h1")?.tabIndex,dialogOpen:!!document.querySelector(".booking-cancel-dialog[open]")})));
        await page.screenshot({path:`.local/booking-flow/cancel-focus-failure-${width}.jpg`,fullPage:true});
        throw error;
      }
      await check(`${width} ${service}: cancellation returns focus to the page heading`,async () => {
        assert.equal(await page.eval(() => document.activeElement?.classList.contains("skip-link")),false);
      });
      await check(`${width} ${service}: cancellation updates detail and hides cancel action`,async () => {
        assert.equal(await page.eval(() => [...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Hủy đơn đặt dịch vụ")),false);
      });
      await page.screenshot({path:`.local/booking-flow/${service}-cancelled-${width}.jpg`,fullPage:true});
      await page.goto(base+"/bookings");
      await until(() => !!document.querySelector(".booking-row"),"orders list");
      await check(`${width} ${service}: orders list links real detail`,async () => {
        assert.ok(await page.eval(() => [...document.querySelectorAll('.booking-row a')].some(a=>a.textContent==="Xem chi tiết đơn")));
      });
    }
    await page.goto(`${base}/services/hotels/${fixtures.hotelId}?startDate=${addDays(7)}&endDate=${addDays(8)}&rooms=1&adults=2&children=0`);
    await until(() => !!document.querySelector('[name="startDate"]'),"missing config service");
    await clickText("Kiểm tra còn chỗ");
    await until(() => !!document.querySelector(".service-option"),"missing config options");
    await check(`${width}: missing daily inventory shows unopened state without selectable booking`,async () => {
      assert.ok(await page.eval(suffix=>{const a=[...document.querySelectorAll(".service-option")].find(a=>a.textContent.includes(suffix));return a?.textContent.includes("Chưa mở bán")&&!a.querySelector("button");},suffix));
    });
    await check(`${width}: booking flow no browser runtime errors`,async () => assert.deepEqual(page.consoleErrors,[]));
    await page.close();
  }
}
