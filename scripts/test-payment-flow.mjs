import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { testEnvironment } from "./with-test-db.mjs";
import { mariadb, connectionOptions, catalogSnapshot, snapshot } from "./db-tools.mjs";

const env = await testEnvironment();
const port = Number(process.env.PAYMENT_TEST_PORT || 3118);
const base = `http://localhost:${port}`;
Object.assign(env, { APP_ORIGIN: base, NODE_ENV: "production", PAYMENT_MODE: "development", PAYMENT_PROVIDER: "internal", ALLOW_INTERNAL_PAYMENT_PROVIDER: "true", PAYMENT_EVENT_SECRET: randomBytes(48).toString("base64url"), INTERNAL_PAYMENT_SCENARIO: "SUCCESS", INTERNAL_REFUND_SCENARIO: "FAILURE" });
env.SESSION_SECRET ||= randomBytes(48).toString("base64url");
const suffix = randomUUID();
const password = randomBytes(6).toString("hex");
const date = new Date(Date.now() + 35 * 86400000).toISOString().slice(0, 10);
const contact = { contactName: "Payment QA", contactEmail: "payment-qa@example.test", contactPhone: "0901234567" };
const users = [], results = [], fixtures = {};
let db, server, before, completed = false, logs = "", current = "setup";
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const attemptOf = value => value.attempt ?? value.latestAttempt ?? value.currentAttempt ?? value;
const statusOf = value => attemptOf(value).status;
async function check(label, action) { current = label; await action(); results.push(label); console.log("PASS " + label); }
async function call(path, { method = "GET", user = users[0], input, key, status } = {}) {
  const response = await fetch(base + path, { method, headers: {
    ...(user?.cookie ? { Cookie: user.cookie } : {}), ...(method !== "GET" ? { Origin: base, "X-TripMate-CSRF": "1" } : {}),
    ...(input !== undefined ? { "Content-Type": "application/json" } : {}), ...(key ? { "Idempotency-Key": key } : {}),
  }, ...(input !== undefined ? { body: JSON.stringify(input) } : {}), signal: AbortSignal.timeout(30000) });
  const body = await response.json();
  if (response.status === 500 && method === "POST" && /^\/api\/bookings\/\d+\/checkout$/.test(path) && user) await diagnoseCheckout(Number(path.split("/")[3]), user);
  if (Array.isArray(status)) assert.ok(status.includes(response.status), `${method} ${path}: ${response.status} ${body.message}`);
  else if (status !== undefined) assert.equal(response.status, status, `${method} ${path}: ${body.message}`);
  else assert.ok(response.ok, `${method} ${path}: ${response.status} ${body.message}`);
  assert.equal(body.success, response.ok);
  return { data: body.data, response, body };
}
async function diagnoseCheckout(bookingId, user) {
  const code = `import flow from './src/services/payment-flow.service.ts';import database from './src/lib/prisma.ts';try{await flow.startCheckout(JSON.parse(process.env.PAYMENT_QA_ACTOR),Number(process.env.PAYMENT_QA_BOOKING),process.env.PAYMENT_QA_KEY);console.log(JSON.stringify({diagnostic:'direct-call-passed'}));}catch(error){const message=String(error?.message??'');console.log(JSON.stringify({diagnostic:'direct-call-failed',name:error?.name,code:error?.code,metaCode:error?.meta?.code,message:/password|mysql:|mariadb:|https?:/i.test(message)?'suppressed':message,stack:!error?.code?String(error?.stack??'').slice(0,2000):undefined}));}finally{await database.prisma.$disconnect();}`;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { env: { ...env, PAYMENT_QA_ACTOR: JSON.stringify({ id: user.id, role: user.role ?? "USER" }), PAYMENT_QA_BOOKING: String(bookingId), PAYMENT_QA_KEY: randomUUID() }, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let output = ""; child.stdout.on("data", value => output += value); child.stderr.resume(); await once(child, "exit"); console.log("CHECKOUT_DIAGNOSTIC " + output.trim());
}
async function newBooking(user = users[0], zero = false) {
  const items = zero ? [{ serviceType: "RESTAURANT", placeId: fixtures.restaurantId, tableId: fixtures.tableId, date, startTime: "12:00", endTime: "13:00", guestCount: 2 }]
    : [{ serviceType: "ATTRACTION", placeId: fixtures.attractionId, ticketTypeId: fixtures.ticketId, date, quantity: 1 }];
  return (await call("/api/bookings", { method: "POST", user, input: { ...contact, items }, key: randomUUID() })).data;
}
async function start(bookingId, key = randomUUID(), user = users[0]) {
  return (await call(`/api/bookings/${bookingId}/checkout`, { method: "POST", user, input: { method: "ONLINE" }, key })).data;
}
const detail = async (id, user = users[0]) => (await call(`/api/payments/${id}`, { user })).data;
const action = async (id, name, user = users[0]) => (await call(`/api/payments/${id}/${name}`, { method: "POST", input: {}, user })).data;
async function settle(id, user = users[0]) {
  let value = await detail(id, user);
  for (let i = 0; i < 15 && ["AWAITING_CONFIRMATION", "PROCESSING", "PENDING"].includes(statusOf(value)); i++) {
    value = await action(id, "reconcile", user); await sleep(15);
  }
  return value;
}
async function provider(id) { return (await db.query("SELECT * FROM payment_provider_sessions WHERE operation_id=?", [id]))[0]; }
async function paymentFor(bookingId) { return (await db.query("SELECT * FROM payments WHERE booking_id=?", [bookingId]))[0]; }
async function attemptsFor(bookingId) { return db.query("SELECT a.* FROM payment_attempts a JOIN payments p ON p.id=a.payment_id WHERE p.booking_id=?", [bookingId]); }
async function reserved() { return Number((await db.query("SELECT reserved_quantity FROM ticket_inventory WHERE ticket_type_id=? AND inventory_date=?", [fixtures.ticketId, date]))[0].reserved_quantity); }
async function scenario(id, outcome, polls = 0) { await db.query("UPDATE payment_provider_sessions SET scenario=?,polls_remaining=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE operation_id=?", [outcome, polls, id]); }
async function cancelBooking(id) { return (await call(`/api/bookings/${id}/cancel`, { method: "PATCH" })).data; }

async function eventCheck(event, { invalidSignature = false, rejected = false } = {}) {
  const code = `import provider from './src/lib/payments/internal-provider.ts'; import flow from './src/services/payment-flow.service.ts'; import database from './src/lib/prisma.ts';const {signEvent}=provider;const {applyPaymentEvent}=flow;const {prisma}=database;
const event=JSON.parse(process.env.PAYMENT_QA_EVENT); let accepted=false;try {let signature=signEvent(event);if(process.env.PAYMENT_QA_BAD_SIGNATURE==='1')signature='0'.repeat(64);await applyPaymentEvent(event,signature);accepted=true;}catch(error){process.stderr.write(JSON.stringify({name:error?.name??'Error',code:error?.code??'NONE'}));}finally{await prisma.$disconnect();}if(accepted===(process.env.PAYMENT_QA_REJECTED==='1'))process.exitCode=2;`;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { env: { ...env, PAYMENT_QA_EVENT: JSON.stringify(event), PAYMENT_QA_BAD_SIGNATURE: invalidSignature ? "1" : "0", PAYMENT_QA_REJECTED: rejected ? "1" : "0" }, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  let diagnostic = ""; child.stderr.on("data", value => diagnostic += value);
  const [exitCode] = await once(child, "exit");
  let safeDiagnostic = ""; try { const value = JSON.parse(diagnostic); safeDiagnostic = `${value.name}:${value.code}`; } catch {}
  assert.equal(exitCode, 0, `Signed-event server helper did not match expected accept/reject result (${safeDiagnostic})`);
}
async function assertProviderDisabled(overrides) {
  const code = "import provider from './src/lib/payments/internal-provider.ts';import database from './src/lib/prisma.ts';const {providerEnabled,paymentProvider}=provider;let rejected=false;try{paymentProvider();}catch{rejected=true;}if(providerEnabled()||!rejected)process.exitCode=2;await database.prisma.$disconnect();";
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", code], { env: { ...env, ...overrides }, windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
  child.stderr.resume(); const [exitCode] = await once(child, "exit"); assert.equal(exitCode, 0, "Unsafe provider configuration must be rejected");
}
async function eventFor(id, overrides = {}) {
  const saved = (await db.query("SELECT payload FROM payment_events WHERE operation_id=? ORDER BY created_at DESC LIMIT 1", [id]))[0];
  if (saved) return { ...(typeof saved.payload === "string" ? JSON.parse(saved.payload) : saved.payload), ...overrides };
  const stored = await provider(id);
  const payment = (await db.query("SELECT booking_id FROM payments WHERE id=?", [stored.payment_id]))[0];
  return { id: `${id}:${stored.version}`, operationId: id, paymentId: stored.payment_id, bookingId: payment.booking_id,
    kind: stored.kind, reference: stored.reference, transactionReference: stored.transaction_reference,
    amount: Number(stored.amount).toFixed(2), currency: stored.currency, status: stored.status, occurredAt: new Date(stored.updated_at).toISOString(), ...overrides };
}
async function finishRefund(bookingId) {
  const payment = await paymentFor(bookingId);
  const refund = (await db.query("SELECT * FROM payment_refunds WHERE payment_id=?", [payment.id]))[0];
  assert.ok(refund, "A durable refund request must exist after paid cancellation");
  await scenario(refund.id, "SUCCESS", 0);
  await call(`/api/bookings/${bookingId}/refunds/retry`, { method: "POST", input: {}, key: randomUUID() });
  for (let i = 0; i < 10 && (await paymentFor(bookingId)).status !== "REFUNDED"; i++) await call(`/api/bookings/${bookingId}/checkout`);
  return refund;
}
async function cleanup() {
  for (const user of users) {
    for (const table of ["payment_flow_history", "payment_events", "payment_provider_sessions", "payment_refunds", "payment_attempts", "payment_status_history"]) await db.query(`DELETE x FROM ${table} x JOIN payments p ON p.id=x.payment_id JOIN bookings b ON b.id=p.booking_id WHERE b.user_id=?`, [user.id]);
    await db.query("DELETE p FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE b.user_id=?", [user.id]);
    await db.query("DELETE r FROM restaurant_reservations r JOIN booking_items i ON i.id=r.booking_item_id JOIN bookings b ON b.id=i.booking_id WHERE b.user_id=?", [user.id]);
    await db.query("DELETE h FROM booking_status_history h JOIN bookings b ON b.id=h.booking_id WHERE b.user_id=?", [user.id]);
    await db.query("DELETE i FROM booking_items i JOIN bookings b ON b.id=i.booking_id WHERE b.user_id=?", [user.id]);
    await db.query("DELETE FROM bookings WHERE user_id=?", [user.id]); await db.query("DELETE FROM user_sessions WHERE user_id=?", [user.id]); await db.query("DELETE FROM users WHERE id=?", [user.id]);
  }
  if (fixtures.ticketId) { await db.query("DELETE FROM ticket_inventory WHERE ticket_type_id=?", [fixtures.ticketId]); await db.query("DELETE FROM ticket_types WHERE id=?", [fixtures.ticketId]); }
  if (fixtures.tableId) await db.query("DELETE FROM restaurant_tables WHERE id=?", [fixtures.tableId]);
  if (fixtures.scheduleId) await db.query("DELETE FROM restaurant_schedules WHERE id=?", [fixtures.scheduleId]);
  if (fixtures.createdRestaurantId) {
    await db.query("DELETE FROM restaurant_details WHERE place_id=?", [fixtures.createdRestaurantId]);
    await db.query("DELETE FROM places WHERE id=?", [fixtures.createdRestaurantId]);
  }
}

try {
  await new Promise((resolve, reject) => { const probe = createServer(); probe.once("error", () => reject(new Error("Payment test port occupied; refusing writes against another process"))); probe.listen({ port, host: "::" }, () => probe.close(resolve)); });
  db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  assert.equal((await db.query("SELECT DATABASE() name"))[0].name, env.TEST_DATABASE_NAME);
  assert.match(env.TEST_DATABASE_NAME, /^tripmate_test_\d+$/);
  before = catalogSnapshot(await snapshot(db));
  fixtures.attractionId = Number((await db.query("SELECT place_id FROM attraction_details ORDER BY place_id LIMIT 1"))[0].place_id);
  fixtures.ticketId = Number((await db.query("INSERT INTO ticket_types (attraction_id,name,price,currency,status,updated_at) VALUES (?,?,'234567.89','VND','ACTIVE',UTC_TIMESTAMP(3))", [fixtures.attractionId, "Payment QA " + suffix])).insertId);
  await db.query("INSERT INTO ticket_inventory (ticket_type_id,inventory_date,total_quantity,reserved_quantity,updated_at) VALUES (?,?,100,0,UTC_TIMESTAMP(3))", [fixtures.ticketId, date]);
  let restaurant = (await db.query("SELECT r.place_id FROM restaurant_details r LEFT JOIN restaurant_schedules s ON s.restaurant_id=r.place_id WHERE s.id IS NULL ORDER BY r.place_id LIMIT 1"))[0];
  if (!restaurant) {
    const [src] = await db.query("SELECT id FROM data_sources ORDER BY id LIMIT 1");
    const [dest] = await db.query("SELECT id FROM destinations ORDER BY id LIMIT 1");
    const inserted = await db.query("INSERT INTO places (source_id,external_id,kind,destination_id,destination_origin,name,slug,description_origin,description_is_generated,address_is_fallback,opening_hours_origin,opening_hours_is_demo,source_url,crawled_at) VALUES (?,?,'RESTAURANT',?,'SOURCE_FIELD',?,?,'MISSING',0,0,'MISSING',0,'https://example.test',UTC_TIMESTAMP(3))", [src.id, "pay-rest-" + suffix, dest?.id ?? null, "Payment QA Restaurant " + suffix, "pay-rest-" + suffix]);
    const restId = Number(inserted.insertId);
    await db.query("INSERT INTO restaurant_details (place_id,kind) VALUES (?,'RESTAURANT')", [restId]);
    fixtures.createdRestaurantId = restId;
    restaurant = { place_id: restId };
  }
  fixtures.restaurantId = Number(restaurant.place_id);
  fixtures.tableId = Number((await db.query("INSERT INTO restaurant_tables (restaurant_id,table_code,capacity,status,updated_at) VALUES (?,?,4,'ACTIVE',UTC_TIMESTAMP(3))", [fixtures.restaurantId, "PAY-" + suffix])).insertId);
  fixtures.scheduleId = Number((await db.query("INSERT INTO restaurant_schedules (restaurant_id,weekday,open_minute,close_minute,max_duration,updated_at) VALUES (?,?,540,1200,120,UTC_TIMESTAMP(3))", [fixtures.restaurantId, new Date(date).getUTCDay()])).insertId);
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }); server.stdout.on("data", value => logs += value); server.stderr.on("data", value => logs += value);
  let ready = false; for (let i = 0; i < 100; i++) { if (server.exitCode !== null) throw new Error("Payment test server exited"); try { if ((await fetch(base + "/api/places?limit=1", { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; } } catch {} await sleep(200); } assert.ok(ready, "Payment test server did not start");
  for (const label of ["owner", "other"]) {
    const email = `payment-${label}-${suffix}@example.test`;
    const { data } = await call("/api/auth/register", { method: "POST", user: null, input: { email, password } }); users.push({ ...data, email, password });
    const { response } = await call("/api/auth/login", { method: "POST", user: null, input: { email, password } }); users.at(-1).cookie = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  }
  const [owner, other] = users;
  await check("live internal provider, missing signing secret and implicit production activation are blocked", async () => {
    await assertProviderDisabled({ PAYMENT_MODE: "live" });
    await assertProviderDisabled({ PAYMENT_EVENT_SECRET: "" });
    await assertProviderDisabled({ ALLOW_INTERNAL_PAYMENT_PROVIDER: "false" });
    await assertProviderDisabled({ PAYMENT_MODE: "disabled" });
  });
  await check("zero-prepayment restaurant does not create a payment or provider session", async () => {
    const booking = await newBooking(owner, true);
    const state = (await call(`/api/bookings/${booking.id}/checkout`)).data;
    assert.ok(state.noPrepayment ?? state.booking?.total_amount === "0");
    await call(`/api/bookings/${booking.id}/checkout`, { method: "POST", input: { method: "ONLINE" }, key: randomUUID(), status: 409 });
    assert.equal(await paymentFor(booking.id), undefined); await cancelBooking(booking.id);
  });
  await check("payment sessions are server-owned, reused concurrently and persist across refresh", async () => {
    const booking = await newBooking(); const held = await reserved(); const key = randomUUID();
    const simultaneous = await Promise.all(Array.from({ length: 6 }, () => start(booking.id, key))); const id = attemptOf(simultaneous[0]).id;
    assert.ok(simultaneous.every(value => attemptOf(value).id === id)); assert.equal((await attemptsFor(booking.id)).length, 1);
    assert.equal(statusOf(await detail(id)), "AWAITING_CONFIRMATION"); assert.equal((await paymentFor(booking.id)).status, "PENDING");
    assert.equal(await reserved(), held);
    const freshKeys = await Promise.all(Array.from({ length: 6 }, () => start(booking.id)));
    assert.ok(freshKeys.every(value => attemptOf(value).id === id));
    assert.equal((await attemptsFor(booking.id)).length, 1);
    assert.equal(Number((await db.query("SELECT COUNT(*) n FROM payment_provider_sessions WHERE operation_id=?", [id]))[0].n), 1);
    await action(id, "cancel"); await cancelBooking(booking.id);
  });
  await check("successful payment records one receipt, confirms booking and never reserves twice", async () => {
    const booking = await newBooking(); const requestKey = randomUUID(); const id = attemptOf(await start(booking.id, requestKey)).id; const held = await reserved();
    await action(id, "confirm"); assert.equal(statusOf(await settle(id)), "SUCCEEDED");
    const payment = await paymentFor(booking.id); assert.equal(payment.status, "PAID"); assert.equal(Number(payment.amount), 222839.5); assert.ok(payment.transaction_reference); assert.ok(payment.paid_at);
    assert.equal((await call(`/api/bookings/${booking.id}`)).data.status, "CONFIRMED"); assert.equal(await reserved(), held);
    await action(id, "confirm"); await action(id, "reconcile"); assert.equal((await attemptsFor(booking.id)).length, 1);
    assert.equal(attemptOf(await start(booking.id, requestKey)).id, id);
    await call(`/api/bookings/${booking.id}/checkout`, { method: "POST", input: { method: "ONLINE" }, key: randomUUID(), status: 409 });
  });
  await check("customer cannot view or operate another account payment", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id;
    for (const path of [`/api/bookings/${booking.id}/checkout`, `/api/payments/${id}`]) await call(path, { user: other, status: 403 });
    for (const name of ["confirm", "cancel", "reconcile"]) await call(`/api/payments/${id}/${name}`, { method: "POST", input: {}, user: other, status: 403 });
    await call(`/api/payments/${id}`, { user: null, status: 401 }); await action(id, "cancel"); await cancelBooking(booking.id);
  });
  await check("public status or amount fields cannot settle or alter a payment", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id;
    await call(`/api/payments/${id}?success=true&status=paid`, { status: [200, 400] });
    assert.equal((await paymentFor(booking.id)).status, "PENDING");
    await call(`/api/bookings/${booking.id}/checkout`, { method: "POST", input: { method: "ONLINE", amount: "1", status: "PAID" }, key: randomUUID(), status: 400 });
    await action(id, "cancel"); await cancelBooking(booking.id);
  });
  await check("failed attempt leaves booking active and permits a new attempt", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; await scenario(id, "FAILURE"); await action(id, "confirm"); assert.equal(statusOf(await settle(id)), "FAILED");
    assert.equal((await call(`/api/bookings/${booking.id}`)).data.status, "PENDING"); const next = attemptOf(await start(booking.id)); assert.notEqual(next.id, id); await action(next.id, "cancel"); await cancelBooking(booking.id);
  });
  await check("cancelled payment session permits retry without cancelling the booking", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; await action(id, "cancel"); assert.equal(statusOf(await detail(id)), "CANCELLED");
    assert.equal((await call(`/api/bookings/${booking.id}`)).data.status, "PENDING"); const next = attemptOf(await start(booking.id)); assert.notEqual(next.id, id); await action(next.id, "cancel"); await cancelBooking(booking.id);
  });
  await check("expired session does not release booking inventory and can be replaced", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; const held = await reserved();
    await db.query("UPDATE payment_attempts SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE id=?", [id]); await db.query("UPDATE payment_provider_sessions SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND) WHERE operation_id=?", [id]);
    assert.equal(statusOf(await action(id, "reconcile")), "EXPIRED"); assert.equal(await reserved(), held); const next = attemptOf(await start(booking.id)); assert.notEqual(next.id, id); await action(next.id, "cancel"); await cancelBooking(booking.id);
  });
  await check("delayed result remains server-processing until reconciliation succeeds", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; await scenario(id, "DELAY", 100); await action(id, "confirm");
    assert.equal(statusOf(await action(id, "reconcile")), "PROCESSING"); assert.equal(attemptOf(await start(booking.id)).id, id);
    await scenario(id, "SUCCESS", 0); assert.equal(statusOf(await settle(id)), "SUCCEEDED");
  });
  await check("invalid signatures and signed mismatched money, currency or booking are rejected", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; const event = await eventFor(id);
    await eventCheck(event, { invalidSignature: true, rejected: true });
    for (const override of [{ amount: "0.01" }, { currency: "USD" }, { bookingId: booking.id + 999999 }, { reference: "UNRELATED-REFERENCE" }, { operationId: randomUUID() }]) await eventCheck({ ...event, ...override, id: randomUUID() }, { rejected: true });
    assert.equal((await paymentFor(booking.id)).status, "PENDING"); await action(id, "cancel"); await cancelBooking(booking.id);
  });
  await check("duplicate verified events and stale failure cannot downgrade a completed payment", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; await action(id, "confirm"); await settle(id); const event = await eventFor(id);
    await eventCheck(event); await eventCheck(event); await eventCheck({ ...event, id: id + ":stale", status: "FAILED" });
    assert.equal((await paymentFor(booking.id)).status, "PAID");
  });
  await check("paid cancellation creates one full refund and releases inventory only once", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; await action(id, "confirm"); await settle(id); const held = await reserved();
    await cancelBooking(booking.id); await cancelBooking(booking.id);
    await finishRefund(booking.id);
    const payment = await paymentFor(booking.id); assert.equal(payment.status, "REFUNDED"); const refunds = await db.query("SELECT * FROM payment_refunds WHERE payment_id=?", [payment.id]); assert.equal(refunds.length, 1); assert.equal(Number(refunds[0].amount), Number(payment.amount)); assert.equal(await reserved(), held - 1);
  });
  await check("late payment success after cancellation never resurrects booking or reserves again", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; await scenario(id, "DELAY", 100); await action(id, "confirm"); await cancelBooking(booking.id); const held = await reserved();
    await db.query("UPDATE payment_provider_sessions SET status='SUCCEEDED',scenario='SUCCESS',polls_remaining=0,transaction_reference=COALESCE(transaction_reference,?),version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE operation_id=?", ["LATE-" + randomUUID(), id]);
    await action(id, "reconcile"); await finishRefund(booking.id);
    assert.equal((await call(`/api/bookings/${booking.id}`)).data.status, "CANCELLED"); assert.equal(await reserved(), held); assert.equal((await paymentFor(booking.id)).status, "REFUNDED");
  });
  await check("failed refund keeps booking cancelled and concurrent retry cannot over-refund", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; await action(id, "confirm"); await settle(id); const held = await reserved();
    await cancelBooking(booking.id);
    const payment = await paymentFor(booking.id); const refund = (await db.query("SELECT * FROM payment_refunds WHERE payment_id=?", [payment.id]))[0];
    assert.equal(refund.status, "FAILED"); assert.equal(payment.status, "PAID"); assert.equal(await reserved(), held - 1);
    assert.equal((await call(`/api/bookings/${booking.id}`)).data.status, "CANCELLED");
    await scenario(refund.id, "SUCCESS", 0); const retryKey = randomUUID();
    await Promise.all([call(`/api/bookings/${booking.id}/refunds/retry`, { method: "POST", input: {}, key: retryKey }), call(`/api/bookings/${booking.id}/refunds/retry`, { method: "POST", input: {}, key: retryKey })]);
    await call(`/api/bookings/${booking.id}/checkout`);
    assert.equal((await paymentFor(booking.id)).status, "REFUNDED");
    const rows = await db.query("SELECT * FROM payment_refunds WHERE payment_id=?", [payment.id]); assert.equal(rows.length, 1); assert.equal(rows[0].id, refund.id); assert.equal(Number(rows[0].amount), Number(payment.amount)); assert.equal(await reserved(), held - 1);
    await call(`/api/bookings/${booking.id}/refunds/retry`, { method: "POST", input: { amount: "9999999" }, key: randomUUID(), status: 400 });
    await call(`/api/bookings/${booking.id}/refunds/retry`, { method: "POST", user: other, input: {}, key: randomUUID(), status: 403 });
  });
  await check("payment confirmation racing booking cancellation cannot resurrect or reserve twice", async () => {
    const booking = await newBooking(); const id = attemptOf(await start(booking.id)).id; const held = await reserved();
    await Promise.all([call(`/api/payments/${id}/confirm`, { method: "POST", input: {}, status: [200, 409] }), cancelBooking(booking.id)]);
    await action(id, "reconcile");
    if ((await paymentFor(booking.id)).status === "PAID") await finishRefund(booking.id);
    assert.equal((await call(`/api/bookings/${booking.id}`)).data.status, "CANCELLED"); assert.equal(await reserved(), held - 1);
    const operation = await provider(id), payment = await paymentFor(booking.id);
    if (operation.status === "SUCCEEDED") assert.equal(payment.status, "REFUNDED");
    else assert.ok(["FAILED", "PENDING"].includes(payment.status));
    await cancelBooking(booking.id); assert.equal(await reserved(), held - 1);
  });
  if (process.env.PAYMENT_BROWSER === "1") {
    const { runPaymentBrowser } = await import("./test-payment-browser.mjs");
    await runPaymentBrowser({ db, base, users, fixtures, date, newBooking, check, call });
  }
  completed = true;
} finally {
  if (server) { const ended = once(server, "exit"); server.kill(); await Promise.race([ended, sleep(3000)]); }
  let catalogUnchanged = false;
  if (db) { try { await cleanup(); if (before) { assert.deepEqual(catalogSnapshot(await snapshot(db)), before); catalogUnchanged = true; } } finally { await db.end(); } }
  await mkdir(".local", { recursive: true });
  const migrationHash = createHash("sha256").update(await readFile("prisma/migrations/202611050001_payment_flow/migration.sql")).digest("hex");
  await writeFile(".local/payment-flow-results.json", JSON.stringify({ completed, failed: completed ? 0 : 1, passed: results.length, database: env.TEST_DATABASE_NAME, migrationHash, completedAt: new Date().toISOString(), catalogUnchanged, current, results }, null, 2));
  await writeFile(".local/payment-flow-server.log", logs);
}
