import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { IntegrationService } from '../src/integration/integration.service.js';
import { ProcessingService } from '../src/processing/processing.service.js';

expand(config());

interface CreateSaleOptions {
  estado?: string;
  initialAttempts?: number;
  nextAttempt?: Date | null;
  processingSince?: Date | null;
}

describe('ProcessingService (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let integrationService: IntegrationService;
  let processingService: ProcessingService;
  let schedulerRegistry: SchedulerRegistry;
  const externalSaleIds: string[] = [];
  const previousEnvironment = {
    INTERNAL_API_URL: process.env.INTERNAL_API_URL,
    INTERNAL_API_TIMEOUT_MS: process.env.INTERNAL_API_TIMEOUT_MS,
    INTERNAL_API_MOCK_SCENARIO: process.env.INTERNAL_API_MOCK_SCENARIO,
    INTEGRATION_MAX_ATTEMPTS: process.env.INTEGRATION_MAX_ATTEMPTS,
    INTEGRATION_RETRY_BASE_DELAY_MS:
      process.env.INTEGRATION_RETRY_BASE_DELAY_MS,
    PROCESSING_BATCH_SIZE: process.env.PROCESSING_BATCH_SIZE,
    PROCESSING_STALE_AFTER_MS: process.env.PROCESSING_STALE_AFTER_MS,
    PROCESSING_POLL_INTERVAL_MS: process.env.PROCESSING_POLL_INTERVAL_MS,
  };

  const createSale = (options: CreateSaleOptions = {}) => {
    const externalSaleId = `WORKER-${randomUUID()}`;
    externalSaleIds.push(externalSaleId);

    return prisma.ventas.create({
      data: {
        id: randomUUID(),
        venta_externa_id: externalSaleId,
        vendedor_id: 'VEN-WORKER',
        monto_venta: 800.5,
        fecha_compra: new Date('2026-12-30T10:30:00.000Z'),
        estado: options.estado ?? 'PENDIENTE',
        contador_intentos: options.initialAttempts ?? 0,
        fecha_siguiente_intento: options.nextAttempt ?? null,
        procesando_desde: options.processingSince ?? null,
      },
    });
  };

  beforeAll(async () => {
    process.env.PROCESSING_POLL_INTERVAL_MS = '50';

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0, '127.0.0.1');

    const address = (app.getHttpServer() as Server).address() as AddressInfo;
    process.env.INTERNAL_API_URL = `http://127.0.0.1:${address.port}/mock-internal-system/ventas`;

    prisma = app.get(PrismaService);
    integrationService = app.get(IntegrationService);
    processingService = app.get(ProcessingService);
    schedulerRegistry = app.get(SchedulerRegistry);
  });

  beforeEach(() => {
    process.env.PROCESSING_ENABLED = 'false';
    process.env.INTERNAL_API_TIMEOUT_MS = '500';
    process.env.INTEGRATION_MAX_ATTEMPTS = '3';
    process.env.INTEGRATION_RETRY_BASE_DELAY_MS = '60000';
    process.env.PROCESSING_BATCH_SIZE = '5';
    process.env.PROCESSING_STALE_AFTER_MS = '50';
    delete process.env.INTERNAL_API_MOCK_SCENARIO;
  });

  afterEach(async () => {
    process.env.PROCESSING_ENABLED = 'false';
    await prisma.ventas.deleteMany({
      where: { venta_externa_id: { in: externalSaleIds } },
    });
    await prisma.registros_internos.deleteMany({
      where: { venta_externa_id: { in: externalSaleIds } },
    });
    externalSaleIds.length = 0;
  });

  afterAll(async () => {
    await app?.close();

    for (const [key, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('reclama una venta pendiente y la registra', async () => {
    const sale = await createSale();

    await processingService.procesarPendientes();

    const result = await prisma.ventas.findUnique({ where: { id: sale.id } });
    expect(result).toMatchObject({
      estado: 'REGISTRADA',
      registro_interno_id: expect.any(String),
      contador_intentos: 1,
      procesando_desde: null,
    });
  });

  it('no reclama un reintento hasta que llegue su fecha', async () => {
    const sale = await createSale({
      estado: 'REINTENTO_PENDIENTE',
      nextAttempt: new Date(Date.now() + 60_000),
    });

    await processingService.procesarPendientes();

    const notDue = await prisma.ventas.findUnique({ where: { id: sale.id } });
    expect(notDue).toMatchObject({
      estado: 'REINTENTO_PENDIENTE',
      contador_intentos: 0,
      procesando_desde: null,
    });

    await prisma.ventas.update({
      where: { id: sale.id },
      data: { fecha_siguiente_intento: new Date(Date.now() - 1000) },
    });
    await processingService.procesarPendientes();

    const processed = await prisma.ventas.findUnique({
      where: { id: sale.id },
    });
    expect(processed).toMatchObject({
      estado: 'REGISTRADA',
      contador_intentos: 1,
    });
  });

  it('respeta el backoff y procesa el reintento cuando vence', async () => {
    const sale = await createSale();
    process.env.INTERNAL_API_MOCK_SCENARIO = 'error-503';

    await processingService.procesarPendientes();

    const failed = await prisma.ventas.findUnique({ where: { id: sale.id } });
    expect(failed).toMatchObject({
      estado: 'REINTENTO_PENDIENTE',
      contador_intentos: 1,
    });

    await processingService.procesarPendientes();
    const stillWaiting = await prisma.ventas.findUnique({
      where: { id: sale.id },
    });
    expect(stillWaiting?.contador_intentos).toBe(1);

    delete process.env.INTERNAL_API_MOCK_SCENARIO;
    await prisma.ventas.update({
      where: { id: sale.id },
      data: { fecha_siguiente_intento: new Date(Date.now() - 1000) },
    });
    await processingService.procesarPendientes();

    const recovered = await prisma.ventas.findUnique({
      where: { id: sale.id },
    });
    expect(recovered).toMatchObject({
      estado: 'REGISTRADA',
      contador_intentos: 2,
    });
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: sale.venta_externa_id },
      }),
    ).resolves.toBe(1);
  });

  it('recupera y procesa un trabajo abandonado', async () => {
    const sale = await createSale({
      estado: 'PROCESANDO',
      processingSince: new Date(Date.now() - 1000),
    });

    await processingService.procesarPendientes();

    const result = await prisma.ventas.findUnique({ where: { id: sale.id } });
    expect(result).toMatchObject({
      estado: 'REGISTRADA',
      contador_intentos: 1,
      ultimo_error: null,
      procesando_desde: null,
    });
  });

  it('marca como FALLIDA un trabajo abandonado sin intentos disponibles', async () => {
    const sale = await createSale({
      estado: 'PROCESANDO',
      initialAttempts: 3,
      processingSince: new Date(Date.now() - 1000),
    });

    await processingService.procesarPendientes();

    const result = await prisma.ventas.findUnique({ where: { id: sale.id } });
    expect(result).toMatchObject({
      estado: 'FALLIDA',
      contador_intentos: 3,
      fecha_siguiente_intento: null,
      procesando_desde: null,
    });
    expect(result?.ultimo_error).toContain('PROCESAMIENTO_INTERRUMPIDO');
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: sale.venta_externa_id },
      }),
    ).resolves.toBe(0);
  });

  it('permite que dos workers reclamen sin tomar la misma venta', async () => {
    const sale = await createSale();
    const firstWorker = new ProcessingService(
      prisma,
      integrationService,
      schedulerRegistry,
    );
    const secondWorker = new ProcessingService(
      prisma,
      integrationService,
      schedulerRegistry,
    );

    const [firstBatch, secondBatch] = await Promise.all([
      firstWorker.reclamarLote(),
      secondWorker.reclamarLote(),
    ]);

    expect(firstBatch.length + secondBatch.length).toBe(1);
    const claimedSale = await prisma.ventas.findUnique({
      where: { id: sale.id },
    });
    expect(claimedSale).toMatchObject({
      estado: 'PROCESANDO',
      contador_intentos: 0,
      procesando_desde: expect.any(Date),
    });
  });

  it('limita la cantidad de ventas reclamadas por pasada', async () => {
    await Promise.all(Array.from({ length: 8 }, () => createSale()));
    process.env.PROCESSING_BATCH_SIZE = '3';

    await processingService.procesarPendientes();
    await expect(
      prisma.ventas.count({
        where: {
          venta_externa_id: { in: externalSaleIds },
          estado: 'REGISTRADA',
        },
      }),
    ).resolves.toBe(3);
  });

  it('procesa automáticamente mediante el intervalo registrado', async () => {
    const sale = await createSale();
    process.env.PROCESSING_ENABLED = 'true';

    await vi.waitFor(
      async () => {
        const result = await prisma.ventas.findUnique({
          where: { id: sale.id },
        });
        expect(result).toMatchObject({
          estado: 'REGISTRADA',
          contador_intentos: 1,
        });
      },
      { timeout: 500, interval: 20 },
    );
  });
});
