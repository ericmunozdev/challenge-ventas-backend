import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import pg from 'pg';
import { getTestDatabaseUrl } from './test-database.js';

const execFileAsync = promisify(execFile);

export default async function globalSetup() {
  expand(config());
  const testDatabaseUrl = getTestDatabaseUrl();
  const adminDatabaseUrl = new URL(testDatabaseUrl);
  const testDatabaseName = decodeURIComponent(
    adminDatabaseUrl.pathname.slice(1),
  );

  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(testDatabaseName)) {
    throw new Error(
      `El nombre de la base de pruebas no es válido: ${testDatabaseName}`,
    );
  }

  adminDatabaseUrl.pathname = '/postgres';
  const client = new pg.Client({
    connectionString: adminDatabaseUrl.toString(),
  });
  await client.connect();

  try {
    const database = await client.query(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      [testDatabaseName],
    );

    if (database.rowCount === 0) {
      await client.query(`CREATE DATABASE "${testDatabaseName}"`);
    }
  } finally {
    await client.end();
  }

  const prismaCli = resolve('node_modules/prisma/build/index.js');
  await execFileAsync(process.execPath, [prismaCli, 'db', 'push'], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    maxBuffer: 1024 * 1024,
  });
}
