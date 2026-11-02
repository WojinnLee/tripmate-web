import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { testEnvironment } from './with-test-db.mjs';
import { writeFile } from 'node:fs/promises';

const env = await testEnvironment();
const base = 'http://localhost:3111';
env.DATABASE_PORT = '1';
env.APP_ORIGIN = base;
env.NODE_ENV = 'production';
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--port', '3111'], { env, stdio: ['ignore','pipe','pipe'] });
let ready = false, passed = 0;
server.stdout.on('data', v => { if (String(v).includes('Ready')) ready = true; });
server.stderr.on('data', () => {});
try {
  for (let i = 0; i < 100 && !ready; i++) { if (server.exitCode !== null) break; await new Promise(r => setTimeout(r, 100)); }
  assert.ok(ready);
  const requests = [
    ...['places','hotels','restaurants','attractions'].flatMap(p => [{ path: '/api/' + p }, { path: '/api/' + p + '/1' }]),
    { path: '/api/hotels/1/availability?checkIn=2030-01-01&checkOut=2030-01-02' },
    { path: '/api/auth/login', method: 'POST', input: { email: 'disconnect@example.test', password: 'irrelevant' } },
  ];
  for (const r of requests) {
    const response = await fetch(base + r.path, { method: r.method || 'GET', headers: { Origin: base, 'X-TripMate-CSRF': '1', 'Content-Type': 'application/json' }, body: r.input ? JSON.stringify(r.input) : undefined, signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 500, r.path);
    assert.deepEqual(await response.json(), { success: false, message: 'Không thể lấy dữ liệu. Vui lòng thử lại sau.', error: { code: 'INTERNAL_ERROR' } });
    passed++; console.log('PASS disconnected MySQL ' + r.path);
  }
  console.log('RESULT: ' + passed + ' PASS, 0 FAIL, 0 NOT RUN');
} catch { console.error('FAIL disconnected MySQL test; details suppressed'); process.exitCode = 1; }
finally {
  if (server.exitCode === null) { server.kill(); await once(server, 'exit'); }
  await writeFile('.local/disconnect-test-results.json', JSON.stringify({ passed, failed: process.exitCode ? 1 : 0 }));
}
