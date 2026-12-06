import 'dotenv/config';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// Resolve the same driver as the adapter, including installations without hoisting.
const require = createRequire(import.meta.url);
const adapterRequire = createRequire(require.resolve('@prisma/adapter-mariadb'));
const mariadb = adapterRequire('mariadb');

const base = process.env.API_BASE_URL ?? 'http://localhost:3100';
let passed = 0;
let skipped = 0;
let db;
async function check(label, action) {
  await action();
  passed++;
  console.log('PASS ' + label);
}
async function request(path, status = 200) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, status, path);
  assert.match(response.headers.get('content-type'), /application\/json/);
  const body = await response.json();
  assert.equal(body.success, status === 200);
  if (status !== 200) {
    assert.equal(body.error.code, status === 400 ? 'INVALID_INPUT' : 'NOT_FOUND');
    assert.deepEqual(Object.keys(body).sort(), ['error', 'message', 'success']);
  } else assert.equal(body.message, 'Success');
  return body;
}
function assertCoordEqual(actual, expected, label) {
  if (expected === null || expected === undefined) {
    assert.equal(actual, expected, label);
    return;
  }
  assert.notEqual(actual, null, label);
  assert.ok(Math.abs(Number(actual) - Number(expected)) < 1e-6, `${label}: ${actual} vs ${expected}`);
}
function skip(label) { skipped++; console.log('NOT RUN ' + label + ': không có bản ghi phù hợp; không tạo dữ liệu kiểm thử.'); }
try {
  db = await mariadb.createConnection({
    host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT || 3306),
    user: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_NAME, connectTimeout: 5000,
  });
  const [inventory] = await db.query('SELECT COUNT(*) AS total FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = ?', ['BASE TABLE']);
  const counts = await db.query('SELECT kind, COUNT(*) AS total FROM places GROUP BY kind ORDER BY kind');
  console.log('MySQL inventory: ' + JSON.stringify({ tables: Number(inventory.total), counts: counts.map(r => ({kind:r.kind,total:Number(r.total)})) }));
  const kinds = { places: undefined, hotels: 'HOTEL', restaurants: 'RESTAURANT', attractions: 'ATTRACTION' };
  for (const [group, kind] of Object.entries(kinds)) {
    const where = kind ? ' WHERE kind = ?' : '';
    const values = kind ? [kind] : [];
    const [count] = await db.query('SELECT COUNT(*) AS total FROM places' + where, values);
    const total = Number(count.total);
    const expected = await db.query('SELECT id FROM places' + where + ' ORDER BY id LIMIT 3 OFFSET 3', values);
    await check(group + ' defaults / total', async () => {
      const body = await request('/api/' + group);
      assert.deepEqual(body.pagination, {page:1,limit:10,total,totalPages:Math.ceil(total/10)});
      assert.equal(body.data.length, Math.min(total,10));
      for (const item of body.data) {
        if (kind) assert.equal(item.kind, kind);
        assert.equal(item.thumbnail, item.place_images[0]?.url ?? null);
      }
    });
    await check(group + ' page 2 matches SQL IDs', async () => {
      const body = await request('/api/' + group + '?page=2&limit=3');
      assert.deepEqual(body.data.map(x => x.id), expected.map(x => x.id));
      assert.equal(body.pagination.total, total);
    });
    for (const query of ['page=0','limit=-1','limit=1000','page=1.5','limit=abc','page=','limit=','page=1e2','page=2147483647&limit=100','page=1&page=2']) {
      await check(group + ' rejects ' + query, () => request('/api/' + group + '?' + query, 400));
    }
    await check(group + ' empty search', async () => {
      const body = await request('/api/' + group + '?search=TRIPMATE_NO_MATCH_9702');
      assert.deepEqual(body.data, []);
      assert.equal(body.pagination.total, 0);
      assert.equal(body.pagination.totalPages, 0);
    });
    await check(group + ' page beyond last', async () => {
      const body = await request('/api/' + group + '?page=' + (total + 1));
      assert.deepEqual(body.data, []);
      assert.equal(body.pagination.total, total);
    });
    for (const id of ['abc','0','-1','1.2','2147483648']) {
      await check(group + ' invalid ID ' + id, () => request('/api/' + group + '/' + id,400));
    }
    await check(group + ' missing ID', () => request('/api/' + group + '/2147483647',404));
    const [sample] = await db.query('SELECT * FROM places' + where + ' ORDER BY id LIMIT 1', values);
    if (!sample) { skip(group + ' detail'); continue; }
    await check(group + ' detail and decimal/date/null JSON', async () => {
      const {data} = await request('/api/' + group + '/' + sample.id);
      assert.equal(data.name, sample.name);
      assertCoordEqual(data.latitude, sample.latitude, group + ' latitude');
      assertCoordEqual(data.longitude, sample.longitude, group + ' longitude');
      assert.equal(data.description, sample.description);
      assert.ok(Number.isFinite(Date.parse(data.crawled_at)));
      assert.ok(Array.isArray(data.place_images));
      assert.ok(Array.isArray(data.place_contacts));
      assert.ok(Array.isArray(data.place_amenities));
      if (group === 'hotels') assert.ok(Array.isArray(data.hotel_details.room_types));
      if (group === 'restaurants') assert.ok(data.restaurant_details);
      if (group === 'attractions') {
        assert.ok(data.attraction_details.attraction_categories);
        assert.equal(typeof data.attraction_details.price_is_demo, 'boolean');
        assert.equal(data.opening_hours_is_demo, Boolean(sample.opening_hours_is_demo));
      }
    });
    await check(group + ' case insensitive search / count', async () => {
      const search = sample.name.toLocaleUpperCase();
      const [expectedCount] = await db.query('SELECT COUNT(*) AS total FROM places WHERE LOCATE(LOWER(?), LOWER(name)) > 0' + (kind ? ' AND kind = ?' : ''), kind ? [search,kind] : [search]);
      const body = await request('/api/' + group + '?search=' + encodeURIComponent(search));
      assert.equal(body.pagination.total, Number(expectedCount.total));
      assert.ok(body.data.some(x => x.id === sample.id));
    });
    if (kind) {
      const [other] = await db.query('SELECT id FROM places WHERE kind <> ? ORDER BY id LIMIT 1', [kind]);
      await check(group + ' rejects wrong service ID', () => request('/api/' + group + '/' + other.id,404));
      await check(group + ' rejects kind override', () => request('/api/' + group + '?kind=RESTAURANT',400));
    }
  }
  for (const kind of ['HOTEL','RESTAURANT','ATTRACTION']) {
    await check('places kind=' + kind, async () => {
      const [expected] = await db.query('SELECT COUNT(*) AS total FROM places WHERE kind = ?', [kind]);
      const body = await request('/api/places?kind=' + kind);
      assert.equal(body.pagination.total, Number(expected.total));
      assert.ok(body.data.every(x => x.kind === kind));
    });
  }
  await check('invalid kind', () => request('/api/places?kind=hotel',400));
  for (const query of ['stars=0','stars=6','stars=abc']) await check(query, () => request('/api/hotels?' + query,400));
  await check('hotel stars count', async () => {
    const [sample] = await db.query('SELECT star_rating FROM hotel_details WHERE star_rating IS NOT NULL LIMIT 1');
    if (!sample) return skip('star fixture');
    const [expected] = await db.query('SELECT COUNT(*) AS total FROM places p JOIN hotel_details h ON h.place_id=p.id WHERE p.kind=? AND h.star_rating=?',['HOTEL',sample.star_rating]);
    const body = await request('/api/hotels?stars=' + sample.star_rating);
    assert.equal(body.pagination.total, Number(expected.total));
  });
  await check('attraction category count', async () => {
    const [sample] = await db.query('SELECT category_id FROM attraction_details LIMIT 1');
    if (!sample) return skip('category fixture');
    const [expected] = await db.query('SELECT COUNT(*) AS total FROM places p JOIN attraction_details a ON a.place_id=p.id WHERE p.kind=? AND a.category_id=?',['ATTRACTION',sample.category_id]);
    const body = await request('/api/attractions?categoryId=' + sample.category_id);
    assert.equal(body.pagination.total, Number(expected.total));
  });
  for (const query of ['destinationId=abc','categoryId=0']) await check(query, () => request('/api/attractions?' + query,400));
  await check('destination count', async () => {
    const [sample] = await db.query('SELECT destination_id FROM places WHERE destination_id IS NOT NULL LIMIT 1');
    if (!sample) return skip('destination fixture');
    const [expected] = await db.query('SELECT COUNT(*) AS total FROM places WHERE destination_id=?',[sample.destination_id]);
    const body = await request('/api/places?destinationId=' + sample.destination_id);
    assert.equal(body.pagination.total, Number(expected.total));
  });
  for (const key of ['city','region']) {
    await check(key + ' case insensitive count', async () => {
      const [sample] = await db.query('SELECT city_raw FROM places WHERE city_raw IS NOT NULL LIMIT 1');
      if (!sample) return skip(key + ' fixture');
      const term = sample.city_raw.toUpperCase();
      const sql = key === 'city'
        ? 'SELECT COUNT(*) AS total FROM places p WHERE LOCATE(LOWER(?),LOWER(p.city_raw)) > 0'
        : 'SELECT COUNT(*) AS total FROM places p LEFT JOIN destinations d ON d.id=p.destination_id WHERE LOCATE(LOWER(?),LOWER(p.city_raw))>0 OR LOCATE(LOWER(?),LOWER(p.province_raw))>0 OR LOCATE(LOWER(?),LOWER(p.district_raw))>0 OR LOCATE(LOWER(?),LOWER(d.name))>0';
      const [expected] = await db.query(sql, key === 'city' ? [term] : [term,term,term,term]);
      const body = await request('/api/places?' + key + '=' + encodeURIComponent(term));
      assert.equal(body.pagination.total, Number(expected.total));
    });
  }
  await check('literal SQL wildcard search', async () => {
    const body = await request('/api/places?search=' + encodeURIComponent("%' OR 1=1 --"));
    assert.equal(body.pagination.total,0);
  });
  const [noImage] = await db.query('SELECT id FROM places p WHERE NOT EXISTS (SELECT 1 FROM place_images i WHERE i.place_id=p.id) LIMIT 1');
  if (noImage) await check('missing image -> thumbnail null', async () => {
    const [place] = await db.query('SELECT name FROM places WHERE id=?',[noImage.id]);
    const body = await request('/api/places?search=' + encodeURIComponent(place.name));
    const item = body.data.find(x => x.id === noImage.id);
    assert.equal(item.thumbnail,null);
    assert.deepEqual(item.place_images,[]);
  }); else skip('missing image');
  const [noCoords] = await db.query('SELECT id,latitude,longitude FROM places WHERE latitude IS NULL OR longitude IS NULL LIMIT 1');
  if (noCoords) await check('missing coordinates preserve null', async () => {
    const {data} = await request('/api/places/' + noCoords.id);
    assertCoordEqual(data.latitude, noCoords.latitude, 'missing latitude');
    assertCoordEqual(data.longitude, noCoords.longitude, 'missing longitude');
  }); else skip('missing coordinates');
  const [noPrice] = await db.query('SELECT hotel_id FROM room_types WHERE reference_price IS NULL LIMIT 1');
  if (noPrice) await check('missing room price preserve null / no inventory invented', async () => {
    const {data} = await request('/api/hotels/' + noPrice.hotel_id);
    assert.ok(data.hotel_details.room_types.some(x => x.reference_price === null));
    for (const room of data.hotel_details.room_types) {
      assert.equal('available_rooms' in room,false);
      assert.ok(Array.isArray(room.room_images));
      assert.equal(typeof room.price_is_demo,'boolean');
    }
  }); else skip('missing room price');
  console.log('RESULT: ' + passed + ' PASS, ' + skipped + ' NOT RUN');
} catch {
  console.error('FAIL integration assertion or connection (details suppressed to protect credentials).');
  console.error('Last successful test count: ' + passed);
  process.exitCode = 1;
} finally { await db?.end(); }
