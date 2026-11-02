import dotenv from 'dotenv';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

dotenv.config({ path: ['.env.local', '.env'], quiet: true });
const require = createRequire(import.meta.url);
export const mariadb = createRequire(require.resolve('@prisma/adapter-mariadb'))('mariadb');
export const mainDatabase = process.env.DATABASE_NAME;
export const catalogTables = ['amenities', 'attraction_categories', 'attraction_details', 'data_quality_issues', 'data_sources', 'destinations', 'hotel_details', 'place_amenities', 'place_contacts', 'place_images', 'places', 'restaurant_details', 'room_images', 'room_types'];
export function catalogSnapshot(value) {
  const result = {};
  for (const name of catalogTables) {
    if (!value[name]) throw new Error('Missing V1 table');
    result[name] = value[name];
  }
  return result;
}
export const connectionOptions = {
  host: process.env.DATABASE_HOST, port: Number(process.env.DATABASE_PORT || 3306),
  user: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD,
  connectTimeout: 10000, timezone: 'Z', bigIntAsNumber: false,
};
export const json = value => JSON.stringify(value, (_k, v) => typeof v === 'bigint' ? v.toString() : v, 2);
export function identifier(name) {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) throw new Error('Invalid database identifier');
  return '`' + name + '`';
}
export async function snapshot(db) {
  const tables = await db.query("SELECT table_name AS name FROM information_schema.tables WHERE table_schema=DATABASE() AND table_type='BASE TABLE' ORDER BY table_name");
  const result = {};
  for (const { name } of tables) {
    if (name === '_prisma_migrations') continue;
    const rows = await db.query('SELECT * FROM ' + identifier(name));
    const serialized = rows.map(row => json(row)).sort();
    result[name] = { count: rows.length, sha256: createHash('sha256').update(serialized.join('\n')).digest('hex') };
  }
  return result;
}
export async function dump(database, schemaOnly = false) {
  const executable = process.env.MYSQLDUMP_PATH || 'C:/Program Files/MySQL/MySQL Server 8.4/bin/mysqldump.exe';
  const args = ['--host=' + connectionOptions.host, '--port=' + connectionOptions.port,
    '--user=' + connectionOptions.user, '--single-transaction', '--routines', '--events', '--triggers',
    '--no-tablespaces', '--set-gtid-purged=OFF', '--hex-blob', '--skip-add-drop-table',
    ...(schemaOnly ? ['--no-data', '--skip-comments'] : []), database];
  const { stdout } = await promisify(execFile)(executable, args, {
    env: { ...process.env, MYSQL_PWD: connectionOptions.password }, maxBuffer: 100 * 1024 * 1024,
  });
  return stdout;
}

async function main() {
  const command = process.argv[2];
  const db = await mariadb.createConnection({ ...connectionOptions, database: mainDatabase });
  try {
    if (command === 'audit') {
      const [version] = await db.query('SELECT VERSION() AS version, DATABASE() AS db');
      const foreignKeys = await db.query("SELECT table_name AS table_name,column_name AS column_name,referenced_table_name AS referenced_table_name,referenced_column_name AS referenced_column_name,constraint_name AS constraint_name FROM information_schema.key_column_usage WHERE table_schema=DATABASE() AND referenced_table_name IS NOT NULL ORDER BY table_name,constraint_name,ordinal_position");
      const indexes = await db.query("SELECT table_name AS table_name,index_name AS index_name,non_unique AS non_unique,GROUP_CONCAT(column_name ORDER BY seq_in_index) AS columns_list FROM information_schema.statistics WHERE table_schema=DATABASE() GROUP BY table_name,index_name,non_unique ORDER BY table_name,index_name");
      const ddl = [];
      for (const name of Object.keys(await snapshot(db))) {
        const [row] = await db.query('SHOW CREATE TABLE ' + identifier(name));
        ddl.push(row['Create Table'] + ';');
      }
      await mkdir('.local', { recursive: true });
      await writeFile('.local/audit.json', json({ version, foreignKeys, indexes, snapshot: await snapshot(db) }));
      await writeFile('.local/current-ddl.sql', ddl.join('\n\n'));
      console.log(json({ version, tables: Object.keys(await snapshot(db)), compositeFKs: foreignKeys.filter(r => ['hotel_details','restaurant_details','attraction_details'].includes(r.table_name)), detailUniqueIndexes: indexes.filter(r => ['hotel_details','restaurant_details','attraction_details'].includes(r.table_name)) }));
    } else if (command === 'backup') {
      await mkdir('backups', { recursive: true });
      const stem = path.join('backups', mainDatabase + '-' + new Date().toISOString().replace(/[:.]/g, '-'));
      const before = await snapshot(db);
      const sql = await dump(mainDatabase);
      await writeFile(stem + '.sql', sql);
      await writeFile(stem + '.json', json(before));
      await mkdir('.local', { recursive: true });
      await writeFile('.local/backup.json', json({ sql: path.resolve(stem + '.sql'), snapshot: path.resolve(stem + '.json'), sha256: createHash('sha256').update(sql).digest('hex') }));
      console.log('Backup saved: ' + stem + '.sql (' + Buffer.byteLength(sql) + ' bytes)');
    } else if (command === 'prepare-test') {
      const backup = JSON.parse(await readFile('.local/backup.json', 'utf8'));
      const sql = await readFile(backup.sql, 'utf8');
      if (createHash('sha256').update(sql).digest('hex') !== backup.sha256) throw new Error('Backup checksum mismatch');
      const name = 'tripmate_test_' + Date.now();
      await db.query('CREATE DATABASE ' + identifier(name) + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
      const mysql = process.env.MYSQL_PATH || 'C:/Program Files/MySQL/MySQL Server 8.4/bin/mysql.exe';
      // Use stdin; never interpolate SQL or credentials into shell code.
      await new Promise((resolve, reject) => {
        const child = execFile(mysql, ['--host=' + connectionOptions.host, '--port=' + connectionOptions.port,
          '--user=' + connectionOptions.user, '--binary-mode', name], { env: { ...process.env, MYSQL_PWD: connectionOptions.password }, maxBuffer: 10 * 1024 * 1024 }, error => error ? reject(new Error('Test restore failed')) : resolve());
        child.stdin.end(sql);
      });
      const test = await mariadb.createConnection({ ...connectionOptions, database: name });
      try {
        const expected = JSON.parse(await readFile(backup.snapshot, 'utf8'));
        if (json(await snapshot(test)) !== json(expected)) throw new Error('Restored test data differs');
      } finally { await test.end(); }
      await writeFile('.local/test-database.json', json({ name }));
      console.log('Verified backup restored into isolated database: ' + name);
    } else if (command === 'verify-v1') {
      const backup = JSON.parse(await readFile('.local/backup.json', 'utf8'));
      const expected = catalogSnapshot(JSON.parse(await readFile(backup.snapshot, 'utf8')));
      const actual = await snapshot(db);
      for (const name of Object.keys(expected)) {
        if (json(expected[name]) !== json(actual[name])) throw new Error('V1 changed: ' + name);
      }
      console.log('V1 verified: ' + Object.keys(expected).length + ' tables, all row counts and SHA-256 content hashes unchanged.');
    } else throw new Error('Use audit | backup | prepare-test | verify-v1');
  } finally { await db.end(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve('scripts/db-tools.mjs')) {
  main().catch(() => { console.error('Database task failed; credentials and raw driver errors suppressed.'); process.exitCode = 1; });
}
