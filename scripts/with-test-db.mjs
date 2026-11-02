import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { mainDatabase } from './db-tools.mjs';

export async function testEnvironment() {
  const { name } = JSON.parse(await readFile('.local/test-database.json', 'utf8'));
  if (!/^tripmate_test_\d+$/.test(name) || name === mainDatabase) throw new Error('Unsafe test database');
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = '/' + name;
  return { ...process.env, DATABASE_NAME: name, DATABASE_URL: url.toString(), TEST_DATABASE_NAME: name };
}
const [program, ...args] = process.argv.slice(2);
if (program && process.argv[1] && path.resolve(process.argv[1]) === path.resolve('scripts/with-test-db.mjs')) {
  try {
    const executable = program === 'prisma' ? process.execPath : program;
    const commandArgs = program === 'prisma' ? ['node_modules/prisma/build/index.js', ...args] : args;
    const child = spawn(executable, commandArgs, { env: await testEnvironment(), stdio: 'inherit' });
    child.on('exit', code => { process.exitCode = code ?? 1; });
    child.on('error', () => { console.error('Could not start isolated test process'); process.exitCode = 1; });
  } catch { console.error('Test database config missing or invalid'); process.exitCode = 1; }
}
