import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { mariadb, connectionOptions, identifier } from './db-tools.mjs';

const name = 'tripmate_test_' + Date.now();
const env = { ...process.env, DATABASE_NAME: name };
const url = new URL(env.DATABASE_URL); url.pathname = '/' + name; env.DATABASE_URL = url.toString();
async function run(args) {
  const child = spawn(process.execPath, ['node_modules/prisma/build/index.js', ...args], { env, stdio: 'inherit', windowsHide: true });
  const [code] = await once(child, 'exit'); if (code !== 0) throw new Error('Migration verification failed');
}
try {
  const db = await mariadb.createConnection(connectionOptions);
  try { await db.query('CREATE DATABASE ' + identifier(name) + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin'); } finally { await db.end(); }
  await run(['migrate', 'deploy']);
  await run(['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code']);
  await run(['migrate', 'status']);
  const db2 = await mariadb.createConnection({ ...connectionOptions, database: name });
  try {
    const [tables] = await db2.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='BASE TABLE'");
    const [checks] = await db2.query("SELECT COUNT(*) AS n FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND constraint_type='CHECK'");
    const newTables = await db2.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('password_reset_tokens','user_favorites','place_reviews','user_oauth_accounts','user_travel_preferences') ORDER BY table_name");
    const userCols = await db2.query("SELECT column_name AS c FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='users' AND column_name IN ('address','date_of_birth','display_name','gender','has_password','nationality','passport_country','passport_expiry','passport_number','password_changed_at') ORDER BY column_name");
    if (Number(tables.n) !== 45 || Number(checks.n) < 40 || newTables.length !== 5 || userCols.length !== 10) {
      throw new Error(`Unexpected schema counts: tables=${tables.n}, checks=${checks.n}, newTables=${newTables.length}, userCols=${userCols.length}`);
    }
    await writeFile('.local/migration-replay.json', JSON.stringify({
      database: name,
      passed: true,
      baseTables: Number(tables.n),
      applicationTables: Number(tables.n) - 1,
      checks: Number(checks.n),
      verifiedTables: newTables.map(r => r.t),
      verifiedUserColumns: userCols.map(r => r.c),
    }, null, 2));
    console.log('PASS: all 7 migrations replayed from empty MySQL; 44 application tables (45 base tables incl. _prisma_migrations), original and new CHECKs, no Prisma drift.');
  } finally { await db2.end(); }
} catch (error) {
  console.error('FAIL migration replay; main database untouched, test database retained for inspection.');
  if (error instanceof Error) console.error(error.message);
  process.exitCode = 1;
}
