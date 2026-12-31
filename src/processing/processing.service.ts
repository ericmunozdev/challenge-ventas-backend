import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { PrismaService } from '../database/prisma.service.js';
import { getIntegrationMaxAttempts } from '../integration/integration.config.js';
import { IntegrationService } from '../integration/integration.service.js';

@Injectable()
export class ProcessingService {
  private readonly logger = new Logger(ProcessingService.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly integrationService: IntegrationService,
  ) {}

  @Interval('ventas-pendientes', 1000)
  async procesarAutomaticamente() {
    if (process.env.PROCESSING_ENABLED === 'false') {
      return;
    }

    await this.procesarPendientes();
  }

  async procesarPendientes() {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      await this.recuperarAbandonadas();
      const claimedSales = await this.reclamarLote();
      const results = await Promise.allSettled(
        claimedSales.map((venta) => this.integrationService.procesar(venta)),
      );

      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          const reason =
            result.reason instanceof Error
              ? result.reason.stack
              : String(result.reason);
          this.logger.error(
            `Error inesperado al procesar la venta ${claimedSales[index].id}`,
            reason,
          );
        }
      });
    } finally {
      this.running = false;
    }
  }

  async reclamarLote() {
    const claimedAt = new Date();
    const batchSize = this.getBatchSize();
    const maxAttempts = getIntegrationMaxAttempts();

    return this.prisma.$transaction(async (tx) => {
      const candidates = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id
        FROM ventas
        WHERE deleted_at IS NULL
          AND contador_intentos < ${maxAttempts}
          AND (
            estado = 'PENDIENTE'
            OR (
              estado = 'REINTENTO_PENDIENTE'
              AND fecha_siguiente_intento <= NOW()
            )
          )
        ORDER BY created_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${batchSize}
      `;

      if (candidates.length === 0) {
        return [];
      }

      const ids = candidates.map(({ id }) => id);
      await tx.ventas.updateMany({
        where: { id: { in: ids } },
        data: {
          estado: 'PROCESANDO',
          procesando_desde: claimedAt,
        },
      });

      return tx.ventas.findMany({ where: { id: { in: ids } } });
    });
  }

  async recuperarAbandonadas() {
    const recoveredAt = new Date();
    const staleBefore = new Date(
      recoveredAt.getTime() - this.getStaleProcessingMs(),
    );
    const abandonedSales = await this.prisma.ventas.findMany({
      where: {
        estado: 'PROCESANDO',
        procesando_desde: { lt: staleBefore },
      },
      select: { id: true, contador_intentos: true },
    });

    if (abandonedSales.length === 0) {
      return;
    }

    const maxAttempts = getIntegrationMaxAttempts();
    const retryIds = abandonedSales
      .filter((venta) => venta.contador_intentos < maxAttempts)
      .map(({ id }) => id);
    const failedIds = abandonedSales
      .filter((venta) => venta.contador_intentos >= maxAttempts)
      .map(({ id }) => id);

    await this.prisma.$transaction(async (tx) => {
      if (retryIds.length > 0) {
        await tx.ventas.updateMany({
          where: {
            id: { in: retryIds },
            estado: 'PROCESANDO',
            procesando_desde: { lt: staleBefore },
          },
          data: {
            estado: 'REINTENTO_PENDIENTE',
            ultimo_error:
              'PROCESAMIENTO_INTERRUMPIDO: trabajo abandonado recuperado',
            fecha_siguiente_intento: recoveredAt,
            procesando_desde: null,
          },
        });
      }

      if (failedIds.length > 0) {
        await tx.ventas.updateMany({
          where: {
            id: { in: failedIds },
            estado: 'PROCESANDO',
            procesando_desde: { lt: staleBefore },
          },
          data: {
            estado: 'FALLIDA',
            ultimo_error:
              'PROCESAMIENTO_INTERRUMPIDO: intentos agotados tras recuperar un trabajo abandonado',
            fecha_siguiente_intento: null,
            procesando_desde: null,
          },
        });
      }
    });
  }

  private getBatchSize() {
    const configuredBatchSize = Number(
      process.env.PROCESSING_BATCH_SIZE ?? '5',
    );

    return Number.isInteger(configuredBatchSize) && configuredBatchSize > 0
      ? configuredBatchSize
      : 5;
  }

  private getStaleProcessingMs() {
    const configuredStaleMs = Number(
      process.env.PROCESSING_STALE_AFTER_MS ?? '30000',
    );

    return Number.isFinite(configuredStaleMs) && configuredStaleMs > 0
      ? configuredStaleMs
      : 30000;
  }
}
