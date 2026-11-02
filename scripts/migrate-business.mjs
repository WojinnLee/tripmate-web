import { readFile, access, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mariadb, connectionOptions, mainDatabase, snapshot, catalogSnapshot, json } from './db-tools.mjs';

const baseline = '0_v1_baseline';
const business = '202611020001_phase2_business';
async function prisma(args) {
  const child = spawn(process.execPath, ['node_modules/prisma/build/index.js', ...args], { env: process.env, stdio: 'inherit' });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error('Prisma command failed; inspect migration status before continuing');
}
async function main() {
  const backup = JSON.parse(await readFile('.local/backup.json', 'utf8'));
  await access(backup.sql);
  const dump = await readFile(backup.sql);
  if (createHash('sha256').update(dump).digest('hex') !== backup.sha256) throw new Error('Backup checksum mismatch');
  const expected = catalogSnapshot(JSON.parse(await readFile(backup.snapshot, 'utf8')));
  const sql = await readFile('prisma/migrations/' + business + '/migration.sql', 'utf8');
  const known = [baseline, business, '202611020002_preserve_detail_indexes'];
  const directories = await readdir('prisma/migrations', { withFileTypes: true });
  if (directories.some(entry => entry.isDirectory() && !known.includes(entry.name))) throw new Error('Additional migrations require separate review');
  const indexSql = await readFile('prisma/migrations/202611020002_preserve_detail_indexes/migration.sql', 'utf8');
  const normalized = indexSql.replace(/\r\n/g, '\n').replace(/--[^\n]*/g, '').trim();
  const expectedIndexes = ['attraction', 'hotel', 'restaurant'].map(kind => {
    const table = kind + '_details', index = 'fk_' + table + '_1';
    return "SET @tripmate_index_sql = IF(EXISTS(SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = '" + table + "' AND index_name = '" + index + "'), 'SELECT 1', 'CREATE INDEX `" + index + "` ON `" + table + "` (`place_id`, `kind`)');\nPREPARE tripmate_index_statement FROM @tripmate_index_sql;\nEXECUTE tripmate_index_statement;\nDEALLOCATE PREPARE tripmate_index_statement;";
  }).join('\n\n');
  if (normalized !== expectedIndexes) throw new Error('Index preservation SQL changed; review required');
  const statements = sql.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(Boolean);
  const newTables = [...sql.matchAll(/CREATE TABLE `(\w+)`/g)].map(m => m[1]);
  if (newTables.length !== 20 || newTables.some(name => name in expected)) throw new Error('Migration must only create the 20 business tables');
  for (const statement of statements) {
    if (/^CREATE TABLE `\w+`\s*\(/.test(statement)) continue;
    if (/^ALTER TABLE `(\w+)` ADD CONSTRAINT `\w+` FOREIGN KEY/.test(statement) && newTables.includes(statement.match(/^ALTER TABLE `(\w+)`/)[1])) continue;
    if (/^CREATE UNIQUE INDEX `(hotel|restaurant|attraction)_details_place_id_kind_key` ON `(hotel|restaurant|attraction)_details`\(`place_id`, `kind`\)$/.test(statement)) continue;
    throw new Error('Unreviewed statement in additive migration');
  }
  const db = await mariadb.createConnection({ ...connectionOptions, database: mainDatabase });
  let existing;
  try {
    const configured = new URL(process.env.DATABASE_URL);
    if (decodeURIComponent(configured.pathname.slice(1)) !== mainDatabase) throw new Error('CLI/runtime database name mismatch');
    // localhost and 127.0.0.1 can address the same MySQL server. Verify identity
    // by querying both connections, rather than trusting host-name equality.
    const cliDb = await mariadb.createConnection({ host: configured.hostname, port: Number(configured.port || 3306), user: decodeURIComponent(configured.username), password: decodeURIComponent(configured.password), database: mainDatabase, connectTimeout: 10000 });
    try {
      const [runtimeIdentity] = await db.query('SELECT @@server_uuid AS server_id, DATABASE() AS db_name');
      const [cliIdentity] = await cliDb.query('SELECT @@server_uuid AS server_id, DATABASE() AS db_name');
      if (json(runtimeIdentity) !== json(cliIdentity)) throw new Error('CLI/runtime point at different databases');
    } finally { await cliDb.end(); }
    const actual = await snapshot(db);
    for (const name of Object.keys(expected)) if (json(actual[name]) !== json(expected[name])) throw new Error('V1 content changed since backup');
    const [tracking] = await db.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='_prisma_migrations'");
    existing = Number(tracking.n) ? await db.query('SELECT migration_name,finished_at,rolled_back_at FROM _prisma_migrations') : [];
    if (existing.some(m => !m.finished_at && !m.rolled_back_at)) throw new Error('Failed migration detected; stop');
    if (newTables.some(name => actual[name]) && !existing.some(m => m.migration_name === business && m.finished_at)) throw new Error('Business tables exist without a completed migration; stop on drift');
    // Test evidence is mandatory before mutating the main database.
    const tests = JSON.parse(await readFile('.local/business-test-results.json', 'utf8'));
    if (tests.failed || tests.passed < 85 || !/^tripmate_test_\d+$/.test(tests.database)) throw new Error('Isolated integration tests have not passed');
    console.log('Reviewed: valid full backup, unchanged V1, 20 new tables, additive FKs and 3 redundant unique indexes; isolated business tests passed.');
  } finally { await db.end(); }
  if (!process.argv.includes('--apply')) { console.log('Plan only. Use --apply to apply this verified additive migration.'); return; }
  if (!existing.some(m => m.migration_name === baseline && m.finished_at)) await prisma(['migrate','resolve','--applied',baseline]);
  await prisma(['migrate','deploy']);
  await prisma(['migrate','diff','--from-config-datasource','--to-schema','prisma/schema.prisma','--exit-code']);
  const verify = await mariadb.createConnection({ ...connectionOptions, database: mainDatabase });
  try {
    const actual = await snapshot(verify);
    for (const name of Object.keys(expected)) if (json(actual[name]) !== json(expected[name])) throw new Error('V1 verification failed');
    await writeFile('.local/main-migration-result.json', json({ database: mainDatabase, applied: true, baseline, business, verifiedV1Tables: Object.keys(expected).length, businessTables: newTables.length, completedAt: new Date().toISOString() }));
    console.log('Main migration applied; all V1 counts and row hashes unchanged.');
  } finally { await verify.end(); }
}
main().catch(() => { console.error('Safe migration stopped: backup, configuration, SQL allowlist, drift, or test verification failed. No reset/db push was attempted.'); process.exitCode = 1; });
