import { randomUUID } from "node:crypto";
import { testEnvironment } from "./with-test-db.mjs";
import { mariadb, connectionOptions, mainDatabase, json } from "./db-tools.mjs";

// Developer-only CLI. It cannot target the application database, even if the
// process has production credentials. There is intentionally no HTTP endpoint.
async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Developer controls are disabled in production processes");
  const [operationId, scenario = "SUCCESS", ...flags] = process.argv.slice(2);
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(operationId ?? "") || !["SUCCESS", "FAILURE", "DELAY"].includes(scenario)) throw new Error("Use payment-scenario.mjs <attempt-or-refund-UUID> SUCCESS|FAILURE|DELAY [--polls=N] [--expire] [--late-success]");
  if (flags.some(value => !/^--polls=\d+$/.test(value) && !["--expire", "--late-success"].includes(value))) throw new Error("Unsupported developer flag");
  const pollsFlag = flags.find(value => value.startsWith("--polls="));
  const polls = pollsFlag ? Number(pollsFlag.split("=")[1]) : scenario === "DELAY" ? 3 : 0;
  if (!Number.isSafeInteger(polls) || polls < 0 || polls > 10000) throw new Error("Poll count must be 0–10000");
  if (flags.includes("--expire") && flags.includes("--late-success")) throw new Error("Choose either expiry or late success");
  const env = await testEnvironment();
  if (env.DATABASE_NAME === mainDatabase || !/^tripmate_test_\d+$/.test(env.DATABASE_NAME)) throw new Error("Unsafe test database");
  const db = await mariadb.createConnection({ ...connectionOptions, database: env.DATABASE_NAME });
  try {
    if ((await db.query("SELECT DATABASE() name"))[0].name !== env.TEST_DATABASE_NAME) throw new Error("Connected database is not the configured test database");
    await db.beginTransaction();
    const session = (await db.query("SELECT * FROM payment_provider_sessions WHERE operation_id=? FOR UPDATE", [operationId]))[0];
    if (!session) throw new Error("No stored provider operation found for this test reference");
    await db.query("UPDATE payment_provider_sessions SET scenario=?,polls_remaining=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE operation_id=?", [scenario, polls, operationId]);
    if (flags.includes("--expire")) {
      await db.query("UPDATE payment_provider_sessions SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND),updated_at=UTC_TIMESTAMP(3) WHERE operation_id=?", [operationId]);
      if (session.kind === "PAYMENT") await db.query("UPDATE payment_attempts SET expires_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 SECOND),updated_at=UTC_TIMESTAMP(3) WHERE id=?", [operationId]);
    }
    if (flags.includes("--late-success")) {
      if (session.kind !== "PAYMENT") throw new Error("Late payment success requires a PAYMENT operation");
      await db.query("UPDATE payment_provider_sessions SET status='SUCCEEDED',transaction_reference=COALESCE(transaction_reference,?),version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE operation_id=?", ["INT-" + randomUUID(), operationId]);
    }
    await db.commit();
    console.log(json({ updated: true, isolatedTestDatabase: true, operationId, kind: session.kind, scenario, pollsRemaining: polls, expired: flags.includes("--expire"), lateSuccess: flags.includes("--late-success") }));
    console.log("Reconcile/confirm through the normal authenticated application API; this tool does not directly settle payments or refunds.");
  } catch (error) { await db.rollback(); throw error; }
  finally { await db.end(); }
}

main().catch(error => {
  console.error(error instanceof Error && !error.code ? error.message : "Developer payment control failed; connection details suppressed");
  process.exitCode = 1;
});
