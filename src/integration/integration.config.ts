export function getIntegrationMaxAttempts() {
  const configuredAttempts = Number(
    process.env.INTEGRATION_MAX_ATTEMPTS ?? '3',
  );

  return Number.isInteger(configuredAttempts) && configuredAttempts > 0
    ? configuredAttempts
    : 3;
}

export function getIntegrationRetryBaseDelayMs() {
  const configuredDelay = Number(
    process.env.INTEGRATION_RETRY_BASE_DELAY_MS ?? '1000',
  );

  return Number.isFinite(configuredDelay) && configuredDelay >= 0
    ? configuredDelay
    : 1000;
}
