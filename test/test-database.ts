export function getTestDatabaseUrl() {
  if (process.env.TEST_DATABASE_URL) {
    return process.env.TEST_DATABASE_URL;
  }

  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL es obligatoria para ejecutar las pruebas E2E',
    );
  }

  const testDatabaseUrl = new URL(process.env.DATABASE_URL);
  testDatabaseUrl.pathname = `${testDatabaseUrl.pathname}_test`;
  return testDatabaseUrl.toString();
}
