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
  const db2 = await mariadb.createConnection({ ...connectionOptions, database: name });
  try {
    const [tables] = await db2.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='BASE TABLE'");
    const [checks] = await db2.query("SELECT COUNT(*) AS n FROM information_schema.table_constraints WHERE constraint_schema=DATABASE() AND constraint_type='CHECK'");
    if (Number(tables.n) !== 35 || Number(checks.n) < 40) throw new Error('Missing tables/checks');
    await writeFile('.local/migration-replay.json', JSON.stringify({ database: name, passed: true, tables: Number(tables.n), checks: Number(checks.n) }));
    console.log('PASS: all three migrations replayed from empty MySQL; 34 application tables, original and new CHECKs, no Prisma drift.');
  } finally { await db2.end(); }
} catch { console.error('FAIL migration replay; main database untouched, test database retained for inspection.'); process.exitCode = 1; }
