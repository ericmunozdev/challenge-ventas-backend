export const PROCESSING_INTERVAL_NAME = 'ventas-pendientes';

export function getProcessingPollIntervalMs() {
  const configuredInterval = Number(
    process.env.PROCESSING_POLL_INTERVAL_MS ?? '1000',
  );

  return Number.isFinite(configuredInterval) && configuredInterval > 0
    ? configuredInterval
    : 1000;
}

export function getProcessingBatchSize() {
  const configuredBatchSize = Number(process.env.PROCESSING_BATCH_SIZE ?? '5');

  return Number.isInteger(configuredBatchSize) && configuredBatchSize > 0
    ? configuredBatchSize
    : 5;
}

export function getProcessingStaleAfterMs() {
  const configuredStaleMs = Number(
    process.env.PROCESSING_STALE_AFTER_MS ?? '30000',
  );

  return Number.isFinite(configuredStaleMs) && configuredStaleMs > 0
    ? configuredStaleMs
    : 30000;
}
