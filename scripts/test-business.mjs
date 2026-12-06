import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { mariadb, connectionOptions, snapshot, catalogSnapshot, json } from './db-tools.mjs';
import { testEnvironment } from './with-test-db.mjs';

const env = await testEnvironment();
const port = Number(process.env.BUSINESS_TEST_PORT || 3110);
const base = 'http://localhost:' + port;
env.APP_ORIGIN = base;
env.NODE_ENV = 'production';
env.SESSION_SECRET ||= randomBytes(48).toString('base64url');
env.SEED_START_DATE = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
let server, db, passed = 0, current = 'setup';
const results = [];
const logs = [];
const suffix = randomUUID();
const password = randomBytes(6).toString('hex');
async function check(label, action) {
  current = label;
  await action();
  passed++;
  results.push({ label, status: 'PASS' });
  console.log('PASS ' + label);
}
async function childRun(args, overrides = {}) {
  const child = spawn(process.execPath, args, { env: { ...env, ...overrides }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.on('data', v => { out += v; });
  child.stderr.on('data', v => { err += v; });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error('Child command failed: ' + args[0] + ' (output suppressed)');
  return { out, err };
}
async function call(path, { method = 'GET', user, input, key, status = 200, headers = {} } = {}) {
  const response = await fetch(base + path, { method, headers: {
    ...(user?.cookie ? { Cookie: user.cookie } : {}),
    ...(method !== 'GET' ? { Origin: base, 'X-TripMate-CSRF': '1' } : {}),
    ...(input === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(key ? { 'Idempotency-Key': key } : {}), ...headers,
  }, body: input === undefined ? undefined : JSON.stringify(input), signal: AbortSignal.timeout(30000) });
  assert.equal(response.status, status, method + ' ' + path + ': expected ' + status + ', got ' + response.status);
  assert.match(response.headers.get('content-type'), /application\/json/);
  const body = await response.json();
  assert.equal(body.success, status >= 200 && status < 300, path);
  assert.equal(/password_hash|token_hash|SESSION_SECRET|DATABASE_PASSWORD|stack":/.test(JSON.stringify(body)), false, 'Sensitive fields in response');
  if (status >= 400) assert.equal(typeof body.error.code, 'string');
  return { body, data: body.data, response };
}
async function account(name) {
  const email = name + '-' + suffix + '@example.test';
  const { data } = await call('/api/auth/register', { method: 'POST', input: { email, password, fullName: name }, status: 201 });
  const user = { ...data, password, email };
  await signIn(user);
  return user;
}
async function signIn(user) {
  const result = await call('/api/auth/login', { method: 'POST', input: { email: user.email, password: user.password } });
  user.cookie = result.response.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  assert.ok(user.cookie);
  return result;
}
const key = () => randomUUID();
const contact = { contactName: 'Integration Test', contactEmail: 'booking@example.test', contactPhone: '0901234567' };
const newBooking = (user, items, extra = {}) => call('/api/bookings', { method: 'POST', user, input: { ...contact, items }, key: key(), status: 201, ...extra });
const cancel = (user, id, status = 200) => call('/api/bookings/' + id + '/cancel', { method: 'PATCH', user, status });
const addDays = (date, n) => new Date(new Date(date + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);
try {
  db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  const [selected] = await db.query('SELECT DATABASE() AS name');
  assert.equal(selected.name, env.TEST_DATABASE_NAME);
  assert.match(selected.name, /^tripmate_test_\d+$/);
  const backup = JSON.parse(await readFile('.local/backup.json', 'utf8'));
  const expectedV1 = catalogSnapshot(JSON.parse(await readFile(backup.snapshot, 'utf8')));
  await check('isolated test database retains all V1 row hashes', async () => {
    const actual = await snapshot(db);
    for (const name of Object.keys(expectedV1)) assert.deepEqual(actual[name], expectedV1[name], name);
  });
  const firstSeed = await childRun(['node_modules/tsx/dist/cli.mjs', 'prisma/seed-business.ts', '--demo']);
  const fixtures = JSON.parse(firstSeed.out.trim().split('\n').at(-1));
  await check('demo seed is repeatable and preserves admin data', async () => {
    const before = await snapshot(db);
    await childRun(['node_modules/tsx/dist/cli.mjs', 'prisma/seed-business.ts', '--demo']);
    assert.deepEqual(await snapshot(db), before);
  });
  server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--port', String(port)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', v => logs.push(String(v)));
  server.stderr.on('data', v => logs.push(String(v)));
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error('Test server exited');
    try { const res = await fetch(base + '/api/places?limit=1', { signal: AbortSignal.timeout(1000) }); if (res.status === 200) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  assert.ok(ready, 'Test server did not start');
  let owner, other, viewer, administrator;
  await check('register and login four independent users', async () => {
    owner = await account('owner'); other = await account('editor'); viewer = await account('viewer'); administrator = await account('administrator');
    await db.query("UPDATE users SET role='ADMIN' WHERE id=?", [administrator.id]);
  });
  await check('registration normalizes email and rejects duplicates', async () => {
    await call('/api/auth/register', { method: 'POST', input: { email: owner.email.toUpperCase(), password, fullName: 'Duplicate' }, status: 409 });
    await call('/api/auth/register', { method: 'POST', input: { email: '  ' + owner.email.toUpperCase() + '  ', password, fullName: 'Duplicate' }, status: 409 });
    assert.equal((await call('/api/auth/login', { method: 'POST', input: { email: '  ' + owner.email.toUpperCase() + '  ', password } })).data.id, owner.id);
  });
  await check('registration cannot accept ADMIN role', async () => { await call('/api/auth/register', { method: 'POST', input: { email: 'role-' + suffix + '@example.test', password, fullName: 'No', role: 'ADMIN' }, status: 400 }); });
  await check('password validation and malformed JSON body', async () => {
    await call('/api/auth/register', { method: 'POST', input: { email: 'eight-' + suffix + '@example.test', password: 'aB12cd34' }, status: 201 });
    await call('/api/auth/login', { method: 'POST', input: { email: 'eight-' + suffix + '@example.test', password: 'aB12cd34' } });
    for (const length of [7, 13]) await call('/api/auth/register', { method: 'POST', input: { email: 'invalid-length-' + suffix + '@example.test', password: 'x'.repeat(length) }, status: 400 });
    await call('/api/auth/register', { method: 'POST', input: { email: 'short-' + suffix + '@example.test', password: 'short', fullName: 'Short' }, status: 400 });
    const response = await fetch(base + '/api/auth/login', { method: 'POST', headers: { Origin: base, 'X-TripMate-CSRF': '1', 'Content-Type': 'application/json' }, body: '{invalid' }); assert.equal(response.status, 400);
  });
  await check('login wrong password and nonexistent account use generic errors', async () => {
    const a = await call('/api/auth/login', { method: 'POST', input: { email: owner.email, password: 'incorrect' }, status: 401 });
    const b = await call('/api/auth/login', { method: 'POST', input: { email: 'missing-' + suffix + '@example.test', password: 'incorrect' }, status: 401 });
    assert.equal(a.body.message, b.body.message);
  });
  await check('session cookie flags and hashed database token', async () => {
    const signed = await signIn(owner);
    const cookie = signed.response.headers.getSetCookie().join(';');
    for (const pattern of [/HttpOnly/i, /Secure/i, /SameSite=Lax/i, /Path=\//i, /__Host-tripmate_session/]) assert.match(cookie, pattern);
    const [stored] = await db.query('SELECT token_hash FROM user_sessions WHERE user_id=? LIMIT 1', [owner.id]);
    assert.match(stored.token_hash, /^[a-f0-9]{64}$/); assert.equal(cookie.includes(stored.token_hash), false);
    const me = await call('/api/auth/me', { user: owner }); assert.equal(me.data.id, owner.id); assert.equal(me.data.role, 'USER');
    assert.match(me.response.headers.get('cache-control'), /no-store/);
  });
  for (const path of ['/api/auth/me', '/api/bookings', '/api/trips', '/api/admin/dashboard']) await check('anonymous denied ' + path, () => call(path, { status: 401 }));
  await check('USER cannot read admin endpoints', () => call('/api/admin/users', { user: owner, status: 403 }));
  await check('CSRF requires expected origin and custom header', async () => {
    await call('/api/users/me', { method: 'PATCH', user: owner, input: { fullName: 'blocked' }, headers: { Origin: 'https://evil.example' }, status: 403 });
    await call('/api/users/me', { method: 'PATCH', user: owner, input: { fullName: 'blocked' }, headers: { 'X-TripMate-CSRF': '' }, status: 403 });
  });
  await check('profile update and mass assignment rejection', async () => {
    const result = await call('/api/users/me', { method: 'PATCH', user: owner, input: { fullName: 'New name', phone: '0901234567' } }); assert.equal(result.data.full_name, 'New name');
    await call('/api/users/me', { method: 'PATCH', user: owner, input: { role: 'ADMIN' }, status: 400 });
  });
  await check('expired DB session rejected; login creates a new session', async () => {
    // Prisma stores UTC DATETIME strings; avoid the raw driver's local Date serialization.
    await db.query('UPDATE user_sessions SET expires_at=UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE WHERE user_id=?', [viewer.id]);
    await call('/api/auth/me', { user: viewer, status: 401 }); await signIn(viewer);
  });
  await check('logout revokes replayed cookie and is idempotent', async () => {
    const original = { ...viewer }; await call('/api/auth/logout', { method: 'POST', user: viewer });
    await call('/api/auth/me', { user: original, status: 401 }); await call('/api/auth/logout', { method: 'POST', user: original }); await signIn(viewer);
  });
  const f = fixtures, day = f.startDate;
  const [{ price: rawTicketPrice }] = await db.query('SELECT price FROM ticket_types WHERE id=?', [f.ticketTypeId]);
  const ticketPrice = Number(rawTicketPrice);
  const [{ price: rawDay20Rate }] = await db.query('SELECT price FROM room_rates WHERE room_type_id=? AND rate_date=?', [f.roomTypeId, addDays(day, 20)]);
  const day20RoomRate = Number(rawDay20Rate);
  const memberDiscounted = (rawAmount) => Number((BigInt(Math.round(Number(rawAmount) * 100)) * 95n + 50n) / 100n) / 100;
  const hotelItem = (offset = 0, quantity = 1, nights = 2) => ({ serviceType: 'HOTEL', placeId: f.hotelId, roomTypeId: f.roomTypeId, checkIn: addDays(day, offset), checkOut: addDays(day, offset + nights), quantity });
  const ticketItem = (offset = 0, quantity = 1) => ({ serviceType: 'ATTRACTION', placeId: f.attractionId, ticketTypeId: f.ticketTypeId, date: addDays(day, offset), quantity });
  const tableItem = (startTime = '12:00', endTime = '13:00', guestCount = 2) => ({ serviceType: 'RESTAURANT', placeId: f.restaurantId, tableId: f.tableId, date: day, startTime, endTime, guestCount });
  const hotelUrl = '/api/hotels/' + f.hotelId + '/availability';
  await check('hotel availability requires price and rooms every night', async () => {
    const { data } = await call(hotelUrl + '?checkIn=' + day + '&checkOut=' + addDays(day, 2) + '&quantity=2');
    const room = data.find(r => r.roomTypeId === f.roomTypeId); assert.equal(room.available, true); assert.equal(Number(room.totalAmount), 4000000); assert.equal(room.nights.length, 2);
    const member = await call(hotelUrl + '?checkIn=' + day + '&checkOut=' + addDays(day, 2) + '&quantity=2', { user: owner });
    const memberRoom = member.data.find(r => r.roomTypeId === f.roomTypeId); assert.equal(Number(memberRoom.totalAmount), 3800000); assert.equal(memberRoom.discountPercent, 5);
  });
  await check('hotel rooms and exact daily rates endpoints', async () => {
    assert.ok((await call('/api/hotels/' + f.hotelId + '/rooms')).data.some(r => r.id === f.roomTypeId));
    assert.equal((await call('/api/room-types/' + f.roomTypeId + '/rates?checkIn=' + day + '&checkOut=' + addDays(day, 2))).data.length, 2);
  });
  for (const query of ['checkIn=2030-02-30&checkOut=2030-03-02', 'checkIn=' + day + '&checkOut=' + day, 'checkIn=' + day + '&checkOut=' + addDays(day, 35), 'checkIn=' + day + '&checkOut=' + addDays(day, 2) + '&quantity=0']) await check('hotel invalid dates/quantity: ' + query, () => call(hotelUrl + '?' + query, { status: 400 }));
  await check('past booking rejected', () => newBooking(owner, [{ ...hotelItem(), checkIn: '2020-01-01', checkOut: '2020-01-02' }], { status: 400 }));
  await check('room cannot be booked at another hotel', async () => {
    const [another] = await db.query('SELECT place_id FROM hotel_details WHERE place_id<>? LIMIT 1', [f.hotelId]);
    await newBooking(owner, [{ ...hotelItem(), placeId: another.place_id }], { status: 409 });
  });
  await check('booking requires idempotency key and rejects client price', async () => {
    await newBooking(owner, [hotelItem()], { key: undefined, status: 400 });
    await newBooking(owner, [{ ...hotelItem(), unitPrice: 1 }], { status: 400 });
  });
  let hotelBooking;
  const bookingKey = key();
  await check('hotel booking calculates total, snapshots prices, reserves all nights', async () => {
    hotelBooking = (await newBooking(owner, [hotelItem()], { key: bookingKey })).data;
    assert.equal(Number(hotelBooking.total_amount), 1900000); assert.equal(hotelBooking.items[0].pricing_snapshot.length, 2);
    const rows = await db.query('SELECT reserved_rooms FROM room_inventory WHERE room_type_id=? AND inventory_date>=? AND inventory_date<?', [f.roomTypeId, day, addDays(day, 2)]); assert.ok(rows.every(r => r.reserved_rooms === 1));
  });
  await check('retry booking returns same ID and no double reservation', async () => {
    const again = (await newBooking(owner, [hotelItem()], { key: bookingKey })).data; assert.equal(again.id, hotelBooking.id);
    await newBooking(owner, [hotelItem(0, 2)], { key: bookingKey, status: 409 });
    const [row] = await db.query('SELECT reserved_rooms FROM room_inventory WHERE room_type_id=? AND inventory_date=?', [f.roomTypeId, day]); assert.equal(row.reserved_rooms, 1);
  });
  await check('other user cannot inspect or cancel booking', async () => { await call('/api/bookings/' + hotelBooking.id, { user: other, status: 403 }); await cancel(other, hotelBooking.id, 403); });
  await check('hotel sold out rejects additional rooms', () => newBooking(other, [hotelItem(0, 2)], { status: 409 }));
  await check('missing daily rate rejects transaction without partial hold', async () => {
    const rate = (await db.query('SELECT * FROM room_rates WHERE room_type_id=? AND rate_date=?', [f.roomTypeId, addDays(day, 5)]))[0];
    await call('/api/admin/room-rates/' + rate.id, { method: 'DELETE', user: administrator });
    await newBooking(owner, [hotelItem(4, 1, 2)], { status: 409 });
    const [inventory] = await db.query('SELECT reserved_rooms FROM room_inventory WHERE room_type_id=? AND inventory_date=?', [f.roomTypeId, addDays(day, 4)]); assert.equal(inventory.reserved_rooms, 0);
    await call('/api/admin/room-rates', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: addDays(day, 5), price: '1000000' } });
  });
  await check('admin cannot reduce room total below holds or delete held stock', async () => {
    await call('/api/admin/room-inventory', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: day, totalRooms: 0 }, status: 409 });
    const [row] = await db.query('SELECT id FROM room_inventory WHERE room_type_id=? AND inventory_date=?', [f.roomTypeId, day]);
    await call('/api/admin/room-inventory/' + row.id, { method: 'DELETE', user: administrator, status: 409 });
  });
  await check('changing rate does not rewrite transaction snapshot', async () => {
    await call('/api/admin/room-rates', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: day, price: '1500000' } });
    const { data } = await call('/api/bookings/' + hotelBooking.id, { user: owner }); assert.equal(Number(data.total_amount), 1900000); assert.equal(Number(data.items[0].pricing_snapshot[0].price), 1000000);
    await call('/api/admin/room-rates', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: day, price: '1000000' } });
  });
  await check('cancel returns hotel inventory exactly once under concurrent retries', async () => {
    await Promise.all([cancel(owner, hotelBooking.id), cancel(owner, hotelBooking.id)]);
    const rows = await db.query('SELECT reserved_rooms FROM room_inventory WHERE room_type_id=? AND inventory_date>=? AND inventory_date<?', [f.roomTypeId, day, addDays(day, 2)]); assert.ok(rows.every(r => r.reserved_rooms === 0));
    const [history] = await db.query("SELECT COUNT(*) AS n FROM booking_status_history WHERE booking_id=? AND new_status='CANCELLED'", [hotelBooking.id]); assert.equal(Number(history.n), 1);
  });
  await check('two users racing for last hotel room yield one success', async () => {
    await call('/api/admin/room-inventory', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: addDays(day, 8), totalRooms: 1 } });
    const race = await Promise.all([owner, other].map(async user => {
      const response = await fetch(base + '/api/bookings', { method: 'POST', headers: { Cookie: user.cookie, Origin: base, 'X-TripMate-CSRF': '1', 'Content-Type': 'application/json', 'Idempotency-Key': key() }, body: JSON.stringify({ ...contact, items: [hotelItem(8, 1, 1)] }) }); return { status: response.status, body: await response.json(), user };
    }));
    assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
    const [inventory] = await db.query('SELECT reserved_rooms,total_rooms FROM room_inventory WHERE room_type_id=? AND inventory_date=?', [f.roomTypeId, addDays(day, 8)]); assert.equal(inventory.reserved_rooms, 1);
    const winner = race.find(r => r.status === 201); await cancel(winner.user, winner.body.data.id);
  });
  await check('same user racing same idempotency key produces one booking', async () => {
    const k = key(); const race = await Promise.all([newBooking(owner, [hotelItem(10, 1, 1)], { key: k }), newBooking(owner, [hotelItem(10, 1, 1)], { key: k })]); assert.equal(race[0].data.id, race[1].data.id); await cancel(owner, race[0].data.id);
  });
  await check('restaurant availability and capacity validation', async () => {
    const path = '/api/restaurants/' + f.restaurantId + '/availability?date=' + day + '&startTime=12:00&endTime=13:00&guestCount=2';
    assert.equal((await call(path)).data.find(t => t.table.id === f.tableId).available, true);
    await newBooking(owner, [tableItem('12:00', '13:00', 5)], { status: 409 });
  });
  await check('restaurant scheduling rejects outside hours, too long and foreign table', async () => {
    await newBooking(owner, [tableItem('08:00', '09:00')], { status: 409 });
    await newBooking(owner, [tableItem('12:00', '15:00')], { status: 409 });
    const [another] = await db.query('SELECT place_id FROM restaurant_details WHERE place_id<>? LIMIT 1', [f.restaurantId]);
    await newBooking(owner, [{ ...tableItem(), placeId: another.place_id }], { status: 409 });
  });
  let tableBooking;
  await check('restaurant reservation does not invent food prepayment', async () => { tableBooking = (await newBooking(owner, [tableItem()])).data; assert.equal(Number(tableBooking.total_amount), 0); assert.equal(tableBooking.items[0].reservation.guest_count, 2); });
  await check('restaurant overlap rejected but adjacent window allowed', async () => {
    await newBooking(other, [tableItem('12:30', '13:30')], { status: 409 });
    const adjacent = (await newBooking(other, [tableItem('13:00', '14:00')])).data; await cancel(other, adjacent.id);
  });
  await check('cannot deactivate occupied table or erase its history', async () => {
    await call('/api/admin/restaurant-tables/' + f.tableId, { method: 'PATCH', user: administrator, input: { restaurantId: f.restaurantId, tableCode: 'DEMO-B01', capacity: 4, status: 'INACTIVE' }, status: 409 });
    await call('/api/admin/restaurant-tables/' + f.tableId, { method: 'DELETE', user: administrator, status: 409 });
  });
  await check('schedule update/delete cannot invalidate reservations', async () => {
    const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
    await call('/api/admin/restaurant-schedules', { method: 'PUT', user: administrator, input: { restaurantId: f.restaurantId, weekday, openMinute: 840, closeMinute: 1320, maxDuration: 120 }, status: 409 });
    const [row] = await db.query('SELECT id FROM restaurant_schedules WHERE restaurant_id=? AND weekday=?', [f.restaurantId, weekday]);
    await call('/api/admin/restaurant-schedules/' + row.id, { method: 'DELETE', user: administrator, status: 409 });
  });
  await check('restaurant cancel frees table once', async () => { await cancel(owner, tableBooking.id); await cancel(owner, tableBooking.id); const booked = (await newBooking(other, [tableItem()])).data; await cancel(other, booked.id); });
  await check('two users racing same table yield one reservation', async () => {
    const race = await Promise.all([owner, other].map(async user => {
      const r = await fetch(base + '/api/bookings', { method: 'POST', headers: { Cookie: user.cookie, Origin: base, 'X-TripMate-CSRF': '1', 'Content-Type': 'application/json', 'Idempotency-Key': key() }, body: JSON.stringify({ ...contact, items: [tableItem('16:00', '17:00')] }) }); return { status: r.status, body: await r.json(), user };
    })); assert.deepEqual(race.map(r => r.status).sort(), [201, 409]); const winner = race.find(r => r.status === 201); await cancel(winner.user, winner.body.data.id);
  });
  await check('inactive restaurant table cannot be booked', async () => {
    const path = '/api/admin/restaurant-tables/' + f.tableId;
    const input = { restaurantId: f.restaurantId, tableCode: 'DEMO-B01', capacity: 4, status: 'INACTIVE' };
    await call(path, { method: 'PATCH', user: administrator, input });
    await newBooking(owner, [tableItem()], { status: 409 });
    await call(path, { method: 'PATCH', user: administrator, input: { ...input, status: 'ACTIVE' } });
  });
  await check('ticket types and availability expose configured prices', async () => {
    assert.ok((await call('/api/attractions/' + f.attractionId + '/tickets')).data.some(t => t.id === f.ticketTypeId));
    const result = await call('/api/attractions/' + f.attractionId + '/availability?date=' + day + '&quantity=2'); assert.equal(Number(result.data[0].totalAmount), Number((2 * ticketPrice).toFixed(2)));
  });
  await check('ticket quantity and service ownership validation', async () => {
    await newBooking(owner, [ticketItem(0, 0)], { status: 400 });
    const [another] = await db.query('SELECT place_id FROM attraction_details WHERE place_id<>? LIMIT 1', [f.attractionId]); await newBooking(owner, [{ ...ticketItem(), placeId: another.place_id }], { status: 409 });
  });
  let ticketBooking;
  await check('ticket reservation, sold out, cancel and refund stock', async () => {
    ticketBooking = (await newBooking(owner, [ticketItem(0, 10)])).data; assert.equal(Number(ticketBooking.total_amount), memberDiscounted(10 * ticketPrice));
    await newBooking(other, [ticketItem()], { status: 409 }); await cancel(owner, ticketBooking.id); await cancel(owner, ticketBooking.id);
    const [row] = await db.query('SELECT reserved_quantity FROM ticket_inventory WHERE ticket_type_id=? AND inventory_date=?', [f.ticketTypeId, day]); assert.equal(row.reserved_quantity, 0);
  });
  await check('ticket race cannot oversell and admin cannot undercut holds', async () => {
    await call('/api/admin/ticket-inventory', { method: 'PUT', user: administrator, input: { ticketTypeId: f.ticketTypeId, date: addDays(day, 8), totalQuantity: 1 } });
    const race = await Promise.all([owner, other].map(async user => {
      const r = await fetch(base + '/api/bookings', { method: 'POST', headers: { Cookie: user.cookie, Origin: base, 'X-TripMate-CSRF': '1', 'Content-Type': 'application/json', 'Idempotency-Key': key() }, body: JSON.stringify({ ...contact, items: [ticketItem(8)] }) }); return { status: r.status, body: await r.json(), user };
    })); assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
    await call('/api/admin/ticket-inventory', { method: 'PUT', user: administrator, input: { ticketTypeId: f.ticketTypeId, date: addDays(day, 8), totalQuantity: 0 }, status: 409 });
    const winner = race.find(r => r.status === 201); await cancel(winner.user, winner.body.data.id);
  });
  await check('inactive ticket type cannot be booked', async () => {
    const [ticket] = await db.query('SELECT * FROM ticket_types WHERE id=?', [f.ticketTypeId]);
    const input = { attractionId: f.attractionId, name: ticket.name, price: String(ticket.price), status: 'INACTIVE' };
    await call('/api/admin/ticket-types/' + f.ticketTypeId, { method: 'PATCH', user: administrator, input });
    await newBooking(owner, [ticketItem(11)], { status: 409 });
    await call('/api/admin/ticket-types/' + f.ticketTypeId, { method: 'PATCH', user: administrator, input: { ...input, status: 'ACTIVE' } });
  });
  await check('mixed hotel/restaurant/ticket booking holds and releases all services', async () => {
    const booking = (await newBooking(owner, [hotelItem(20, 1, 1), ticketItem(20, 2), { ...tableItem(), date: addDays(day, 20) }])).data;
    assert.equal(Number(booking.total_amount), memberDiscounted(day20RoomRate + 2 * ticketPrice)); assert.equal(booking.items.length, 3); await cancel(owner, booking.id);
    const [room] = await db.query('SELECT reserved_rooms FROM room_inventory WHERE room_type_id=? AND inventory_date=?', [f.roomTypeId, addDays(day, 20)]); assert.equal(room.reserved_rooms, 0);
    const [ticket] = await db.query('SELECT reserved_quantity FROM ticket_inventory WHERE ticket_type_id=? AND inventory_date=?', [f.ticketTypeId, addDays(day, 20)]); assert.equal(ticket.reserved_quantity, 0);
  });
  await check('multi-item failure rolls back earlier holds and booking row', async () => {
    const [before] = await db.query('SELECT COUNT(*) AS n FROM bookings');
    await newBooking(owner, [hotelItem(12, 1, 1), ticketItem(12, 1000)], { status: 409 });
    const [row] = await db.query('SELECT reserved_rooms FROM room_inventory WHERE room_type_id=? AND inventory_date=?', [f.roomTypeId, addDays(day, 12)]); assert.equal(row.reserved_rooms, 0);
    const [after] = await db.query('SELECT COUNT(*) AS n FROM bookings'); assert.equal(Number(after.n), Number(before.n));
  });
  let paidBooking, paymentId;
  await check('payment request is pending with server amount; repeat is idempotent', async () => {
    paidBooking = (await newBooking(owner, [ticketItem(15, 2)])).data;
    const path = '/api/bookings/' + paidBooking.id + '/payments';
    const result = await call(path, { method: 'POST', user: owner, input: { method: 'PAY_AT_SERVICE' }, status: 201 }); paymentId = result.data.id; assert.equal(result.data.status, 'PENDING'); assert.equal(Number(result.data.amount), memberDiscounted(2 * ticketPrice));
    assert.equal((await call(path, { method: 'POST', user: owner, input: { method: 'PAY_AT_SERVICE' }, status: 201 })).data.id, paymentId);
  });
  const paymentPath = () => '/api/admin/bookings/' + paidBooking.id + '/payments/status';
  await check('payment cannot trust client PAID/amount or another owner', async () => {
    const path = '/api/bookings/' + paidBooking.id + '/payments';
    await call(path, { method: 'POST', user: owner, input: { method: 'PAY_AT_SERVICE', status: 'PAID', amount: '1' }, status: 400 });
    await call(path, { method: 'POST', user: other, input: { method: 'PAY_AT_SERVICE' }, status: 403 });
    await call(paymentPath(), { method: 'PATCH', user: owner, input: { status: 'PAID', reference: suffix, note: 'No authority' }, status: 403 });
  });
  await check('payment confirmation requires confirmed booking', async () => { await call(paymentPath(), { method: 'PATCH', user: administrator, input: { status: 'PAID', reference: suffix, note: 'Receipt' }, status: 409 }); });
  await check('admin confirms booking then records actual receipt once', async () => {
    await call('/api/admin/bookings/' + paidBooking.id + '/status', { method: 'PATCH', user: administrator, input: { status: 'CONFIRMED', note: 'Accepted' } });
    const input = { status: 'PAID', reference: suffix, note: 'Receipt checked' };
    await call(paymentPath(), { method: 'PATCH', user: administrator, input }); await call(paymentPath(), { method: 'PATCH', user: administrator, input });
    const [count] = await db.query("SELECT COUNT(*) AS n FROM payment_status_history WHERE payment_id=? AND new_status='PAID'", [paymentId]); assert.equal(Number(count.n), 1);
    await call(paymentPath(), { method: 'PATCH', user: administrator, input: { ...input, reference: 'different-' + suffix }, status: 409 });
  });
  await check('refund allowed only after cancellation; cancellation does not pretend refund', async () => {
    await call(paymentPath(), { method: 'PATCH', user: administrator, input: { status: 'REFUNDED', note: 'Not cancelled' }, status: 409 });
    await cancel(owner, paidBooking.id);
    assert.equal((await call('/api/bookings/' + paidBooking.id + '/payments', { user: owner })).data[0].status, 'PAID');
    const { data } = await call(paymentPath(), { method: 'PATCH', user: administrator, input: { status: 'REFUNDED', note: 'Refund actually issued' } }); assert.equal(data.status, 'REFUNDED');
    await call(paymentPath(), { method: 'PATCH', user: administrator, input: { status: 'REFUNDED', note: 'Retry' } });
  });
  await check('cancelled booking cannot be resurrected; completed before service rejected', async () => {
    await call('/api/admin/bookings/' + paidBooking.id + '/status', { method: 'PATCH', user: administrator, input: { status: 'CONFIRMED', note: 'Invalid' }, status: 409 });
    const booking = (await newBooking(owner, [ticketItem(17)])).data;
    await call('/api/admin/bookings/' + booking.id + '/status', { method: 'PATCH', user: administrator, input: { status: 'CONFIRMED', note: 'Valid' } });
    await call('/api/admin/bookings/' + booking.id + '/status', { method: 'PATCH', user: administrator, input: { status: 'COMPLETED', note: 'Too soon' }, status: 409 }); await cancel(owner, booking.id);
  });
  await check('failed payment can retry without creating a second record', async () => {
    const booking = (await newBooking(owner, [ticketItem(18)])).data;
    const path = '/api/bookings/' + booking.id + '/payments';
    const pay = (await call(path, { method: 'POST', user: owner, input: { method: 'INTERNAL' }, status: 201 })).data;
    await call('/api/admin/bookings/' + booking.id + '/payments/status', { method: 'PATCH', user: administrator, input: { status: 'FAILED', note: 'No receipt' } });
    const retry = await call(path, { method: 'POST', user: owner, input: { method: 'INTERNAL' }, status: 201 }); assert.equal(retry.data.id, pay.id); assert.equal(retry.data.status, 'PENDING');
    await cancel(owner, booking.id);
    assert.equal((await call(path, { user: owner })).data[0].status, 'FAILED');
  });
  await check('duplicate transaction reference is rejected atomically', async () => {
    const booking = (await newBooking(owner, [ticketItem(19)])).data;
    await call('/api/bookings/' + booking.id + '/payments', { method: 'POST', user: owner, input: { method: 'INTERNAL' }, status: 201 });
    await call('/api/admin/bookings/' + booking.id + '/status', { method: 'PATCH', user: administrator, input: { status: 'CONFIRMED', note: 'Accepted' } });
    await call('/api/admin/bookings/' + booking.id + '/payments/status', { method: 'PATCH', user: administrator, input: { status: 'PAID', reference: suffix, note: 'Duplicate receipt' }, status: 409 });
    assert.equal((await call('/api/bookings/' + booking.id + '/payments', { user: owner })).data[0].status, 'PENDING'); await cancel(owner, booking.id);
  });
  await check('zero-prepayment restaurant booking rejects unnecessary payment record', async () => {
    const booking = (await newBooking(owner, [tableItem('18:00', '19:00')])).data;
    await call('/api/bookings/' + booking.id + '/payments', { method: 'POST', user: owner, input: { method: 'PAY_AT_SERVICE' }, status: 409 }); await cancel(owner, booking.id);
  });
  await check('completed service keeps inventory and cannot be cancelled', async () => {
    const booking = (await newBooking(owner, [ticketItem(22)])).data;
    await call('/api/bookings/' + booking.id + '/payments', { method: 'POST', user: owner, input: { method: 'INTERNAL' }, status: 201 });
    await call('/api/admin/bookings/' + booking.id + '/status', { method: 'PATCH', user: administrator, input: { status: 'CONFIRMED', note: 'Accepted' } });
    await call('/api/admin/bookings/' + booking.id + '/payments/status', { method: 'PATCH', user: administrator, input: { status: 'PAID', reference: 'completed-' + suffix, note: 'Receipt checked' } });
    // Test-only time-shift on NEW business fixtures: never modify V1 or main DB.
    const past = '2020-01-01';
    await db.query('INSERT INTO ticket_inventory(ticket_type_id,inventory_date,total_quantity,reserved_quantity,updated_at) VALUES (?,?,1,1,UTC_TIMESTAMP(3)) ON DUPLICATE KEY UPDATE total_quantity=total_quantity+1,reserved_quantity=reserved_quantity+1', [f.ticketTypeId, past]);
    await db.query('UPDATE ticket_inventory SET reserved_quantity=reserved_quantity-1 WHERE ticket_type_id=? AND inventory_date=?', [f.ticketTypeId, addDays(day, 22)]);
    await db.query('UPDATE booking_items SET start_date=?,end_date=? WHERE booking_id=?', [past, past, booking.id]);
    await call('/api/admin/bookings/' + booking.id + '/status', { method: 'PATCH', user: administrator, input: { status: 'COMPLETED', note: 'Service actually finished (test fixture)' } });
    await cancel(owner, booking.id, 409);
    const [stock] = await db.query('SELECT reserved_quantity FROM ticket_inventory WHERE ticket_type_id=? AND inventory_date=?', [f.ticketTypeId, past]); assert.ok(stock.reserved_quantity > 0);
  });
  await check('booking listings are paginated and scoped', async () => {
    const list = await call('/api/bookings?limit=2', { user: owner }); assert.ok(list.data.every(b => b.user_id === owner.id)); assert.equal(list.body.pagination.limit, 2);
    assert.ok((await call('/api/admin/bookings?limit=2', { user: administrator })).body.pagination.total >= list.body.pagination.total);
  });
  let trip, itemA, itemB;
  const tripPath = () => '/api/trips/' + trip.id;
  await check('create trip persists days and OWNER membership', async () => {
    trip = (await call('/api/trips', { method: 'POST', user: owner, input: { title: 'Trip integration', startDate: day, endDate: addDays(day, 2), estimatedBudget: '500000' }, status: 201 })).data;
    assert.equal(trip.days.length, 3); assert.equal(trip.members[0].role, 'OWNER');
    assert.ok((await call('/api/trips', { user: owner })).data.some(t => t.id === trip.id));
  });
  await check('trip date validation and outsider access denied', async () => {
    await call('/api/trips', { method: 'POST', user: owner, input: { title: 'Invalid', startDate: addDays(day, 2), endDate: day }, status: 400 });
    await call(tripPath(), { user: other, status: 403 }); await call(tripPath(), { method: 'PATCH', user: other, input: { title: 'Denied' }, status: 403 });
  });
  await check('OWNER adds EDITOR and VIEWER; members never leak password hashes', async () => {
    await call(tripPath() + '/members', { method: 'POST', user: owner, input: { userId: other.id, role: 'EDITOR' }, status: 201 });
    await call(tripPath() + '/members', { method: 'POST', user: owner, input: { userId: viewer.id, role: 'VIEWER' }, status: 201 });
    assert.equal((await call(tripPath() + '/members', { user: viewer })).data.length, 3);
  });
  await check('VIEWER cannot edit and EDITOR cannot manage members/delete trip', async () => {
    await call(tripPath(), { method: 'PATCH', user: viewer, input: { title: 'Denied' }, status: 403 });
    await call(tripPath() + '/members', { method: 'POST', user: other, input: { userId: administrator.id, role: 'EDITOR' }, status: 403 });
    await call(tripPath(), { method: 'DELETE', user: other, status: 403 });
  });
  await check('trip partial title update preserves budget and status', async () => {
    const { data } = await call(tripPath(), { method: 'PATCH', user: other, input: { title: 'Edited title', status: 'PLANNED' } }); assert.equal(data.title, 'Edited title');
    const again = await call(tripPath(), { method: 'PATCH', user: owner, input: { description: 'Description' } }); assert.equal(Number(again.data.estimated_budget), 500000); assert.equal(again.data.status, 'PLANNED');
    await call(tripPath(), { method: 'PATCH', user: owner, input: {}, status: 400 });
  });
  await check('trip cannot add out-of-range day or shrink across existing days', async () => {
    await call(tripPath() + '/days', { method: 'POST', user: other, input: { date: addDays(day, 4) }, status: 409 });
    await call(tripPath(), { method: 'PATCH', user: owner, input: { endDate: addDays(day, 1) }, status: 409 });
  });
  await check('day delete/add/note and duplicate prevention', async () => {
    await call(tripPath() + '/days/' + trip.days[2].id, { method: 'DELETE', user: other });
    const added = (await call(tripPath() + '/days', { method: 'POST', user: other, input: { date: addDays(day, 2), note: 'New day' }, status: 201 })).data;
    await call(tripPath() + '/days/' + added.id, { method: 'PATCH', user: other, input: { note: 'Changed note' } });
    await call(tripPath() + '/days', { method: 'POST', user: owner, input: { date: day }, status: 409 });
  });
  await check('add catalog place and custom activity with exact Decimal cost', async () => {
    itemA = (await call(tripPath() + '/days/' + trip.days[0].id + '/items', { method: 'POST', user: other, input: { title: 'Attraction', placeId: f.attractionId, estimatedCost: '300000.25', startTime: '10:00', endTime: '11:00' }, status: 201 })).data;
    itemB = (await call(tripPath() + '/days/' + trip.days[0].id + '/items', { method: 'POST', user: owner, input: { title: 'Lunch', estimatedCost: '250000.50', actualCost: '200000' }, status: 201 })).data;
    assert.equal(itemB.place_id, null);
  });
  await check('activity note PATCH preserves estimated cost', async () => { const { data } = await call(tripPath() + '/items/' + itemA.id, { method: 'PATCH', user: other, input: { note: 'Bring water' } }); assert.equal(Number(data.estimated_cost), 300000.25); });
  await check('activity rejects invalid time pair and another trip day', async () => {
    await call(tripPath() + '/days/' + trip.days[0].id + '/items', { method: 'POST', user: owner, input: { title: 'Bad times', startTime: '13:00' }, status: 409 });
    await call(tripPath() + '/days/2147483647/items', { method: 'POST', user: owner, input: { title: 'Bad day' }, status: 404 });
  });
  await check('reorder exact day membership; reject duplicate/missing IDs', async () => {
    const result = await call(tripPath() + '/items/reorder', { method: 'PATCH', user: other, input: { dayId: trip.days[0].id, itemIds: [itemB.id, itemA.id] } }); assert.deepEqual(result.data.map(i => i.id), [itemB.id, itemA.id]);
    await call(tripPath() + '/items/reorder', { method: 'PATCH', user: owner, input: { dayId: trip.days[0].id, itemIds: [itemA.id, itemA.id] }, status: 409 });
  });
  await check('budget uses MySQL saved costs and reports overspend/missing actual', async () => {
    const { data } = await call(tripPath() + '/budget', { user: viewer }); assert.equal(Number(data.estimatedCost), 550000.75); assert.equal(Number(data.actualCost), 200000); assert.equal(Number(data.remainingBudget), -50000.75); assert.equal(data.overBudget, true); assert.equal(data.missingActualCosts, 1);
  });
  await check('link own booking idempotently and reject another users booking', async () => {
    const owned = (await newBooking(owner, [ticketItem(1)])).data;
    await call(tripPath() + '/bookings', { method: 'POST', user: owner, input: { bookingId: owned.id }, status: 201 });
    await call(tripPath() + '/bookings', { method: 'POST', user: owner, input: { bookingId: owned.id }, status: 201 });
    await call(tripPath() + '/bookings', { method: 'POST', user: other, input: { bookingId: owned.id }, status: 403 });
    const budget = (await call(tripPath() + '/budget', { user: owner })).data; assert.equal(Number(budget.linkedBookingAmount), Number(owned.total_amount)); assert.equal(budget.linkedBookingAmountIncludedInEstimatedCost, false);
    await call(tripPath() + '/bookings/' + owned.id, { method: 'DELETE', user: owner }); await cancel(owner, owned.id);
  });
  await check('OWNER cannot be removed or downgraded; removed member loses access', async () => {
    await call(tripPath() + '/members/' + owner.id, { method: 'DELETE', user: owner, status: 409 });
    await call(tripPath() + '/members', { method: 'POST', user: owner, input: { userId: owner.id, role: 'VIEWER' }, status: 409 });
    await call(tripPath() + '/members/' + viewer.id, { method: 'DELETE', user: owner }); await call(tripPath(), { user: viewer, status: 403 });
  });
  await check('delete activity and trip cascades planner data only', async () => {
    await call(tripPath() + '/items/' + itemB.id, { method: 'DELETE', user: other });
    await call(tripPath(), { method: 'DELETE', user: owner }); await call(tripPath(), { user: owner, status: 404 });
    const [days] = await db.query('SELECT COUNT(*) AS n FROM trip_days WHERE trip_id=?', [trip.id]); assert.equal(Number(days.n), 0);
  });
  for (const resource of ['room-rates', 'room-inventory', 'restaurant-tables', 'restaurant-schedules', 'ticket-types', 'ticket-inventory']) {
    await check('admin list/filter/pagination and USER denial: ' + resource, async () => {
      const result = await call('/api/admin/' + resource + '?limit=1', { user: administrator }); assert.equal(result.body.pagination.limit, 1); assert.ok(result.data.length <= 1);
      await call('/api/admin/' + resource, { user: owner, status: 403 });
    });
  }
  await check('admin CRUD for unreferenced rate/inventory/table/schedule/ticket', async () => {
    const future = addDays(day, 40);
    const rate = (await call('/api/admin/room-rates', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: future, price: '123456.78' } })).data;
    await call('/api/admin/room-rates/' + rate.id, { method: 'DELETE', user: administrator });
    const inventory = (await call('/api/admin/room-inventory', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: future, totalRooms: 3 } })).data;
    await call('/api/admin/room-inventory/' + inventory.id, { method: 'DELETE', user: administrator });
    const table = (await call('/api/admin/restaurant-tables', { method: 'POST', user: administrator, input: { restaurantId: f.restaurantId, tableCode: suffix, capacity: 2 }, status: 201 })).data;
    await call('/api/admin/restaurant-tables/' + table.id, { method: 'PATCH', user: administrator, input: { restaurantId: f.restaurantId, tableCode: suffix, capacity: 3, status: 'INACTIVE' } });
    await call('/api/admin/restaurant-tables/' + table.id, { method: 'DELETE', user: administrator });
    const ticket = (await call('/api/admin/ticket-types', { method: 'POST', user: administrator, input: { attractionId: f.attractionId, name: suffix, price: '50000' }, status: 201 })).data;
    await call('/api/admin/ticket-types/' + ticket.id, { method: 'PATCH', user: administrator, input: { attractionId: f.attractionId, name: suffix, price: '60000', status: 'INACTIVE' } });
    const stock = (await call('/api/admin/ticket-inventory', { method: 'PUT', user: administrator, input: { ticketTypeId: ticket.id, date: future, totalQuantity: 5 } })).data;
    await call('/api/admin/ticket-inventory/' + stock.id, { method: 'DELETE', user: administrator });
    await call('/api/admin/ticket-types/' + ticket.id, { method: 'DELETE', user: administrator });
    const [src] = await db.query('SELECT id FROM data_sources ORDER BY id LIMIT 1');
    const tempPlace = await db.query("INSERT INTO places (source_id,external_id,kind,destination_origin,name,slug,description_origin,description_is_generated,address_is_fallback,opening_hours_origin,opening_hours_is_demo,source_url,crawled_at) VALUES (?,?,'RESTAURANT','MISSING',?,?,'MISSING',0,0,'MISSING',0,'https://example.test',UTC_TIMESTAMP(3))", [src.id, 'qa-sched-' + suffix, 'QA Schedule Temp ' + suffix, 'qa-sched-' + suffix]);
    const tempRestId = Number(tempPlace.insertId);
    await db.query("INSERT INTO restaurant_details (place_id,kind) VALUES (?,'RESTAURANT')", [tempRestId]);
    const schedule = (await call('/api/admin/restaurant-schedules', { method: 'PUT', user: administrator, input: { restaurantId: tempRestId, weekday: 1, openMinute: 600, closeMinute: 1200, maxDuration: 90 } })).data;
    await call('/api/admin/restaurant-schedules/' + schedule.id, { method: 'DELETE', user: administrator });
    await db.query('DELETE FROM restaurant_details WHERE place_id=?', [tempRestId]);
    await db.query('DELETE FROM places WHERE id=?', [tempRestId]);
  });
  await check('admin rejects negative totals, precision loss and invalid relations', async () => {
    await call('/api/admin/room-inventory', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: day, totalRooms: -1 }, status: 400 });
    await call('/api/admin/room-rates', { method: 'PUT', user: administrator, input: { roomTypeId: f.roomTypeId, date: day, price: '1.234' }, status: 400 });
    await call('/api/admin/room-rates', { method: 'PUT', user: administrator, input: { roomTypeId: 2147483647, date: day, price: '1000' }, status: 404 });
  });
  await check('database CHECK rejects invalid inventory independently of HTTP', async () => {
    let rejected = false;
    try { await db.query('UPDATE room_inventory SET total_rooms=-1 WHERE room_type_id=? AND inventory_date=?', [f.roomTypeId, day]); } catch { rejected = true; }
    assert.equal(rejected, true);
  });
  await check('dashboard stats match database payment totals', async () => {
    const { data } = await call('/api/admin/dashboard', { user: administrator });
    const [count] = await db.query('SELECT COUNT(*) AS n FROM bookings'); assert.equal(data.bookings, Number(count.n));
    const [refund] = await db.query("SELECT COALESCE(SUM(amount),0) AS amount FROM payments WHERE status='REFUNDED'");
    assert.equal(Number(data.payments.find(p => p.status === 'REFUNDED')._sum.amount), Number(refund.amount));
  });
  await check('admin disables user and revokes existing sessions', async () => {
    await call('/api/admin/users/' + viewer.id, { method: 'PATCH', user: administrator, input: { status: 'DISABLED' } });
    await call('/api/auth/me', { user: viewer, status: 401 });
    await call('/api/auth/login', { method: 'POST', input: { email: viewer.email, password }, status: 401 });
    await call('/api/admin/users/' + viewer.id, { method: 'PATCH', user: administrator, input: { status: 'ACTIVE' } });
    await call('/api/admin/users/' + administrator.id, { method: 'PATCH', user: administrator, input: { status: 'DISABLED' }, status: 409 });
  });
  await check('persistent login rate limit blocks brute force', async () => {
    const email = 'rate-' + suffix + '@example.test';
    for (let i = 0; i < 10; i++) await call('/api/auth/login', { method: 'POST', input: { email, password: 'wrong' }, status: 401 });
    await call('/api/auth/login', { method: 'POST', input: { email, password: 'wrong' }, status: 429 });
  });
  await check('existing 8 catalog APIs: full regression suite', async () => {
    const regression = await childRun(['scripts/test-api.mjs'], { API_BASE_URL: base });
    const line = regression.out.trim().split('\n').at(-1); console.log(line);
    const match = line.match(/^RESULT: (\d+) PASS, (\d+) NOT RUN$/);
    assert.ok(match && Number(match[1]) >= 109, 'Unexpected catalog regression result: ' + line);
  });
  await check('all V1 data unchanged after write/concurrency tests', async () => {
    const actual = await snapshot(db); for (const name of Object.keys(expectedV1)) assert.deepEqual(actual[name], expectedV1[name], name);
  });
  console.log('RESULT: ' + passed + ' PASS, 0 FAIL, 0 NOT RUN');
} catch (error) {
  results.push({ label: current, status: 'FAIL' });
  console.error('FAIL ' + current + (error instanceof assert.AssertionError ? ': ' + error.message.slice(0, 500) : ': command or database operation failed (details suppressed)'));
  console.error('RESULT: ' + passed + ' PASS, 1 FAIL; subsequent cases NOT RUN');
  process.exitCode = 1;
} finally {
  if (server && server.exitCode === null) { server.kill(); await once(server, 'exit'); }
  await db?.end();
  await mkdir('.local', { recursive: true });
  await writeFile('.local/business-test-results.json', json({ database: env.DATABASE_NAME, completedAt: new Date().toISOString(), passed, failed: process.exitCode ? 1 : 0, results }));
  await writeFile('.local/business-test-server.log', logs.join(''));
}
