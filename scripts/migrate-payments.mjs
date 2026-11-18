import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mariadb, connectionOptions, mainDatabase, snapshot, json } from "./db-tools.mjs";
import { testEnvironment } from "./with-test-db.mjs";

const migration = "202611050001_payment_flow";
const previous = ["0_v1_baseline", "202611020001_phase2_business", "202611020002_preserve_detail_indexes"];
const newTables = ["payment_attempts", "payment_provider_sessions", "payment_events", "payment_refunds", "payment_flow_history"];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const statements = (sql) => sql.replace(/--[^\n]*/g, "").split(";").map(value => value.trim()).filter(Boolean);
const canonical = (sql) => statements(sql).map(value => value.replace(/\s+/g, " ").trim()).sort();

function assertAdditive(sql) {
  const created = [];
  for (const statement of statements(sql)) {
    const create = statement.match(/^CREATE TABLE `(\w+)`\s*\(/);
    if (create && newTables.includes(create[1])) { created.push(create[1]); continue; }
    const alter = statement.match(/^ALTER TABLE `(\w+)` ADD CONSTRAINT `\w+` (?:FOREIGN KEY|CHECK)\b/);
    if (alter && newTables.includes(alter[1])) continue;
    throw new Error("Migration contains a statement outside the reviewed new payment tables");
  }
  if (json([...created].sort()) !== json([...newTables].sort())) throw new Error("Migration must create exactly the five reviewed payment tables once");
}

async function prisma(args, env, capture = false) {
  const child = spawn(process.execPath, ["node_modules/prisma/build/index.js", ...args], {
    env, windowsHide: true, stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  let stdout = "";
  if (capture) { child.stdout.on("data", value => stdout += value); child.stderr.resume(); }
  const [code] = await once(child, "exit");
  if (code !== 0) throw new Error("Prisma command failed; inspect migration status before proceeding");
  return stdout;
}

function assertUnchanged(expected, actual) {
  for (const name of Object.keys(expected)) {
    if (json(expected[name]) !== json(actual[name])) throw new Error("Existing application data changed during migration verification");
  }
}

async function verifyIdentity(db, env) {
  const cliUrl = new URL(env.DATABASE_URL);
  if (decodeURIComponent(cliUrl.pathname.slice(1)) !== env.DATABASE_NAME) throw new Error("CLI and runtime database names differ");
  const cli = await mariadb.createConnection({
    host: cliUrl.hostname, port: Number(cliUrl.port || 3306), user: decodeURIComponent(cliUrl.username),
    password: decodeURIComponent(cliUrl.password), database: env.DATABASE_NAME, connectTimeout: 10000,
  });
  try {
    const [runtime] = await db.query("SELECT @@server_uuid server_id, DATABASE() db_name");
    const [configured] = await cli.query("SELECT @@server_uuid server_id, DATABASE() db_name");
    if (json(runtime) !== json(configured)) throw new Error("CLI and runtime do not target the same database server");
  } finally { await cli.end(); }
}

async function verifyHistory(db) {
  const history = await db.query("SELECT migration_name,checksum,finished_at,rolled_back_at FROM _prisma_migrations");
  if (history.some(row => !row.finished_at && !row.rolled_back_at)) throw new Error("An unresolved failed migration exists");
  const applied = history.filter(row => row.finished_at && !row.rolled_back_at);
  if (applied.some(row => ![...previous, migration].includes(row.migration_name))) throw new Error("Unreviewed database migration exists");
  for (const name of previous) {
    const row = applied.find(entry => entry.migration_name === name);
    const sql = await readFile(`prisma/migrations/${name}/migration.sql`);
    if (!row || row.checksum !== hash(sql)) throw new Error("An applied migration is missing or its source checksum differs");
  }
  const payment = applied.find(row => row.migration_name === migration);
  if (payment && payment.checksum !== hash(await readFile(`prisma/migrations/${migration}/migration.sql`))) throw new Error("Applied payment migration source checksum differs");
  return !!payment;
}

async function verifyEvidence(before, migrationHash) {
  const backup = JSON.parse(await readFile(".local/backup.json", "utf8"));
  if (hash(await readFile(backup.sql)) !== backup.sha256) throw new Error("Current backup checksum is invalid");
  const saved = JSON.parse(await readFile(backup.snapshot, "utf8"));
  assertUnchanged(before, saved);
  assertUnchanged(saved, before);
  const test = JSON.parse(await readFile(".local/payment-test-migration.json", "utf8"));
  const results = JSON.parse(await readFile(".local/payment-flow-results.json", "utf8"));
  const testConfig = await testEnvironment();
  if (!test.applied || !test.existingDataUnchanged || !test.driftFree || test.migration !== migration || test.migrationHash !== migrationHash || test.database !== testConfig.TEST_DATABASE_NAME) throw new Error("Isolated payment migration evidence is missing or stale");
  if (!results.completed || results.failed !== 0 || results.passed < 10 || results.database !== test.database || results.migrationHash !== migrationHash) throw new Error("Focused payment tests have not passed for this migration and configured test database");
  const testTime = Date.parse(test.completedAt ?? ""), resultTime = Date.parse(results.completedAt ?? "");
  if (!Number.isFinite(testTime) || !Number.isFinite(resultTime) || resultTime < testTime) throw new Error("Payment tests must run after the verified test migration");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(value => !["--plan", "--apply", "--test-apply"].includes(value)) || args.length > 1) throw new Error("Use --plan, --test-apply, or --apply");
  const mode = args[0] ?? "--plan";
  const testing = mode === "--test-apply";
  const env = testing ? await testEnvironment() : { ...process.env };
  if (!env.DATABASE_NAME || (!testing && env.DATABASE_NAME !== mainDatabase)) throw new Error("Unsafe database configuration");
  if (testing && (!/^tripmate_test_\d+$/.test(env.DATABASE_NAME) || env.DATABASE_NAME === mainDatabase)) throw new Error("Test database safety guard failed");
  const sql = await readFile(`prisma/migrations/${migration}/migration.sql`, "utf8");
  const migrationHash = hash(sql);
  assertAdditive(sql);
  const directories = await readdir("prisma/migrations", { withFileTypes: true });
  if (directories.some(entry => entry.isDirectory() && ![...previous, migration].includes(entry.name))) throw new Error("Additional migrations need separate review");
  const db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  try {
    await verifyIdentity(db, env);
    const applied = await verifyHistory(db);
    const before = await snapshot(db);
    const diff = await prisma(["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--script"], env, true);
    if (applied) {
      if (statements(diff).length) throw new Error("Schema drift exists after the payment migration");
    } else {
      if (newTables.some(name => before[name])) throw new Error("Payment tables exist without completed migration history");
      assertAdditive(diff);
      if (json(canonical(sql)) !== json(canonical(diff))) throw new Error("Datasource diff does not match the reviewed additive payment migration");
    }
    if (mode === "--plan") {
      await mkdir(".local", { recursive: true });
      await writeFile(".local/payment-migration-plan.json", json({ migration, migrationHash, database: env.DATABASE_NAME, applied, existingTables: Object.keys(before).length, newTables, verifiedAt: new Date().toISOString() }));
      console.log(`Payment migration plan verified: ${newTables.length} additive tables; ${Object.keys(before).length} existing tables untouched. ${applied ? "Already applied; no drift." : "No data or schema changed. Before --apply, make a fresh backup and pass isolated migration/payment tests."}`);
      return;
    }
    if (!testing && !applied) await verifyEvidence(before, migrationHash);
    if (!applied) await prisma(["migrate", "deploy"], env);
    await prisma(["migrate", "diff", "--from-config-datasource", "--to-schema", "prisma/schema.prisma", "--exit-code"], env);
    assertUnchanged(before, await snapshot(db));
    await mkdir(".local", { recursive: true });
    await writeFile(testing ? ".local/payment-test-migration.json" : ".local/payment-main-migration.json", json({
      migration, migrationHash, database: env.DATABASE_NAME, applied: true, existingDataUnchanged: true,
      existingTables: Object.keys(before).length, driftFree: true, completedAt: new Date().toISOString(),
    }));
    console.log(`Payment migration ${testing ? "on the configured isolated test database" : "on the application database"} verified; all existing row counts/content hashes unchanged, no schema drift.`);
  } finally { await db.end(); }
}

main().catch(error => {
  // Driver errors can expose connection details; only surface our own guard messages.
  const message = error instanceof Error && !error.code && !/password|mysql:|mariadb:|P100\d/i.test(error.message) ? error.message : "Database/configuration verification failed";
  console.error(`Payment migration stopped: ${message}. No reset, seed, or history rewrite was attempted.`);
  process.exitCode = 1;
});
