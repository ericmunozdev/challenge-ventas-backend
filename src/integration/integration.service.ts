import { Injectable } from '@nestjs/common';
import type { ventas } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { InternalApiError } from './errors/internal-api.error.js';
import { InternalApiClient } from './internal-api.client.js';

@Injectable()
export class IntegrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly internalApiClient: InternalApiClient,
  ) {}

  async procesar(venta: ventas) {
    if (venta.estado !== 'PROCESANDO') {
      throw new Error(
        `La venta ${venta.id} debe estar PROCESANDO para ejecutar un intento`,
      );
    }

    const attemptedAt = new Date();

    try {
      const registration = await this.internalApiClient.registrar({
        venta_externa_id: venta.venta_externa_id,
        vendedor_id: venta.vendedor_id,
        monto_venta: venta.monto_venta,
        fecha_compra: venta.fecha_compra,
      });

      return await this.prisma.ventas.update({
        where: { id: venta.id, estado: 'PROCESANDO' },
        data: {
          estado: 'REGISTRADA',
          registro_interno_id: registration.registroInternoId,
          ultimo_error: null,
          contador_intentos: { increment: 1 },
          fecha_ultimo_intento: attemptedAt,
          fecha_siguiente_intento: null,
          procesando_desde: null,
        },
      });
    } catch (error) {
      if (!(error instanceof InternalApiError)) {
        throw error;
      }

      return this.registrarFallo(venta, error, attemptedAt);
    }
  }

  private registrarFallo(
    venta: ventas,
    error: InternalApiError,
    attemptedAt: Date,
  ) {
    const attempts = venta.contador_intentos + 1;
    const shouldRetry = error.retryable && attempts < this.getMaxAttempts();

    return this.prisma.ventas.update({
      where: { id: venta.id, estado: 'PROCESANDO' },
      data: {
        estado: shouldRetry ? 'REINTENTO_PENDIENTE' : 'FALLIDA',
        ultimo_error: this.describeError(error),
        contador_intentos: { increment: 1 },
        fecha_ultimo_intento: attemptedAt,
        fecha_siguiente_intento: shouldRetry
          ? this.calculateNextAttempt(attempts)
          : null,
        procesando_desde: null,
      },
    });
  }

  private describeError(error: InternalApiError) {
    const status = error.status === undefined ? '' : ` ${error.status}`;
    return `${error.kind}${status}: ${error.message}`;
  }

  private calculateNextAttempt(attempts: number) {
    const delayMs = this.getRetryBaseDelayMs() * 2 ** (attempts - 1);
    return new Date(Date.now() + delayMs);
  }

  private getMaxAttempts() {
    const configuredAttempts = Number(
      process.env.INTEGRATION_MAX_ATTEMPTS ?? '3',
    );

    return Number.isInteger(configuredAttempts) && configuredAttempts > 0
      ? configuredAttempts
      : 3;
  }

  private getRetryBaseDelayMs() {
    const configuredDelay = Number(
      process.env.INTEGRATION_RETRY_BASE_DELAY_MS ?? '1000',
    );

    return Number.isFinite(configuredDelay) && configuredDelay >= 0
      ? configuredDelay
      : 1000;
  }
}
