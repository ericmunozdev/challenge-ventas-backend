export type InternalApiErrorKind =
  'TIMEOUT' | 'CONNECTION' | 'HTTP_STATUS' | 'INVALID_RESPONSE';

interface InternalApiErrorOptions {
  retryable: boolean;
  status?: number;
  cause?: unknown;
}

export class InternalApiError extends Error {
  readonly retryable: boolean;
  readonly status?: number;

  constructor(
    message: string,
    readonly kind: InternalApiErrorKind,
    options: InternalApiErrorOptions,
  ) {
    super(message, { cause: options.cause });
    this.name = 'InternalApiError';
    this.retryable = options.retryable;
    this.status = options.status;
  }
}
