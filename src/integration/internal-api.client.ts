import { Injectable } from '@nestjs/common';
import { InternalApiError } from './errors/internal-api.error.js';
import type {
  InternalApiRegistration,
  InternalApiSale,
} from './internal-api.types.js';

const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

@Injectable()
export class InternalApiClient {
  async registrar(venta: InternalApiSale): Promise<InternalApiRegistration> {
    const timeoutMs = this.getTimeoutMs();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Idempotency-Key': venta.venta_externa_id,
    };
    const mockScenario = process.env.INTERNAL_API_MOCK_SCENARIO?.trim();

    if (mockScenario) {
      headers['x-mock-scenario'] = mockScenario;
    }

    let result: { response: Response; responseBody: string };

    try {
      const response = await fetch(this.getEndpoint(), {
        method: 'POST',
        headers,
        body: JSON.stringify(venta),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const responseBody = await response.text();
      result = { response, responseBody };
    } catch (error) {
      const timedOut = this.isTimeoutError(error);

      throw new InternalApiError(
        timedOut
          ? `El sistema interno superó el timeout de ${timeoutMs} ms`
          : 'No se pudo conectar con el sistema interno',
        timedOut ? 'TIMEOUT' : 'CONNECTION',
        { retryable: true, cause: error },
      );
    }

    const { response, responseBody } = result;

    if (!response.ok) {
      throw new InternalApiError(
        `El sistema interno respondió HTTP ${response.status}`,
        'HTTP_STATUS',
        {
          retryable: RETRYABLE_HTTP_STATUSES.has(response.status),
          status: response.status,
        },
      );
    }

    return this.parseRegistration(responseBody, venta.venta_externa_id);
  }

  private parseRegistration(
    responseBody: string,
    expectedExternalSaleId: string,
  ): InternalApiRegistration {
    let body: unknown;

    try {
      body = JSON.parse(responseBody);
    } catch (error) {
      throw new InternalApiError(
        'El sistema interno devolvió una respuesta que no es JSON válido',
        'INVALID_RESPONSE',
        { retryable: false, cause: error },
      );
    }

    if (typeof body !== 'object' || body === null) {
      throw this.invalidRegistrationResponse();
    }

    const { id, venta_externa_id } = body as Record<string, unknown>;

    if (
      typeof id !== 'string' ||
      !id.trim() ||
      venta_externa_id !== expectedExternalSaleId
    ) {
      throw this.invalidRegistrationResponse();
    }

    return {
      registroInternoId: id,
      ventaExternaId: expectedExternalSaleId,
    };
  }

  private invalidRegistrationResponse() {
    return new InternalApiError(
      'La respuesta del sistema interno no identifica correctamente la venta registrada',
      'INVALID_RESPONSE',
      { retryable: false },
    );
  }

  private isTimeoutError(error: unknown) {
    return (
      error instanceof Error &&
      (error.name === 'TimeoutError' || error.name === 'AbortError')
    );
  }

  private getEndpoint() {
    return (
      process.env.INTERNAL_API_URL ??
      'http://localhost:3000/mock-internal-system/ventas'
    );
  }

  private getTimeoutMs() {
    const configuredTimeout = Number(
      process.env.INTERNAL_API_TIMEOUT_MS ?? '500',
    );

    return Number.isFinite(configuredTimeout) && configuredTimeout > 0
      ? configuredTimeout
      : 500;
  }
}
