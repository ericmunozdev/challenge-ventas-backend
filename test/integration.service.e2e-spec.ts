import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { IntegrationService } from '../src/integration/integration.service.js';

expand(config());

describe('IntegrationService (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let integrationService: IntegrationService;
  const externalSaleIds: string[] = [];
  const previousEnvironment = {
    INTERNAL_API_URL: process.env.INTERNAL_API_URL,
    INTERNAL_API_TIMEOUT_MS: process.env.INTERNAL_API_TIMEOUT_MS,
    INTERNAL_API_MOCK_SCENARIO: process.env.INTERNAL_API_MOCK_SCENARIO,
    INTEGRATION_MAX_ATTEMPTS: process.env.INTEGRATION_MAX_ATTEMPTS,
    INTEGRATION_RETRY_BASE_DELAY_MS:
      process.env.INTEGRATION_RETRY_BASE_DELAY_MS,
    MOCK_INTERNAL_DELAY_MS: process.env.MOCK_INTERNAL_DELAY_MS,
  };

  const createProcessingSale = (initialAttempts = 0) => {
    const externalSaleId = `INTEG-${randomUUID()}`;
    externalSaleIds.push(externalSaleId);

    return prisma.ventas.create({
      data: {
        id: randomUUID(),
        venta_externa_id: externalSaleId,
        vendedor_id: 'VEN-INTEGRATION',
        monto_venta: 1250.75,
        fecha_compra: new Date('2026-12-30T10:30:00.000Z'),
        estado: 'PROCESANDO',
        contador_intentos: initialAttempts,
        procesando_desde: new Date(),
      },
    });
  };

  const reclaim = (id: string) =>
    prisma.ventas.update({
      where: { id },
      data: {
        estado: 'PROCESANDO',
        procesando_desde: new Date(),
      },
    });

  beforeAll(async () => {
    process.env.MOCK_INTERNAL_DELAY_MS = '150';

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
  });

  beforeEach(() => {
    process.env.INTERNAL_API_TIMEOUT_MS = '500';
    process.env.INTEGRATION_MAX_ATTEMPTS = '3';
    process.env.INTEGRATION_RETRY_BASE_DELAY_MS = '50';
    delete process.env.INTERNAL_API_MOCK_SCENARIO;
  });

  afterAll(async () => {
    await prisma?.ventas.deleteMany({
      where: { venta_externa_id: { in: externalSaleIds } },
    });
    await prisma?.registros_internos.deleteMany({
      where: { venta_externa_id: { in: externalSaleIds } },
    });
    await app?.close();

    for (const [key, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('marca como REGISTRADA una integración exitosa', async () => {
    const sale = await createProcessingSale();

    const result = await integrationService.procesar(sale);
    const internalRegistration = await prisma.registros_internos.findUnique({
      where: { venta_externa_id: sale.venta_externa_id },
    });

    expect(result).toMatchObject({
      estado: 'REGISTRADA',
      registro_interno_id: internalRegistration?.id,
      ultimo_error: null,
      contador_intentos: 1,
      fecha_siguiente_intento: null,
      procesando_desde: null,
    });
    expect(result.fecha_ultimo_intento).toBeInstanceOf(Date);
  });

  it('programa un reintento ante un error temporal', async () => {
    const sale = await createProcessingSale();
    process.env.INTERNAL_API_MOCK_SCENARIO = 'error-503';

    const result = await integrationService.procesar(sale);

    expect(result).toMatchObject({
      estado: 'REINTENTO_PENDIENTE',
      registro_interno_id: null,
      contador_intentos: 1,
      procesando_desde: null,
    });
    expect(result.ultimo_error).toContain('HTTP_STATUS 503');
    expect(result.fecha_ultimo_intento).toBeInstanceOf(Date);
    expect(result.fecha_siguiente_intento).toBeInstanceOf(Date);
    expect(result.fecha_siguiente_intento!.getTime()).toBeGreaterThan(
      result.fecha_ultimo_intento!.getTime(),
    );
  });

  it.each([
    {
      name: 'un error definitivo',
      scenario: 'error-negocio',
      initialAttempts: 0,
      expectedAttempts: 1,
    },
    {
      name: 'el agotamiento de reintentos',
      scenario: 'error-500',
      initialAttempts: 2,
      expectedAttempts: 3,
    },
  ])(
    'marca como FALLIDA después de $name',
    async ({ scenario, initialAttempts, expectedAttempts }) => {
      const sale = await createProcessingSale(initialAttempts);
      process.env.INTERNAL_API_MOCK_SCENARIO = scenario;

      const result = await integrationService.procesar(sale);

      expect(result).toMatchObject({
        estado: 'FALLIDA',
        registro_interno_id: null,
        contador_intentos: expectedAttempts,
        fecha_siguiente_intento: null,
        procesando_desde: null,
      });
      expect(result.ultimo_error).toContain('HTTP_STATUS');
    },
  );

  it('recupera una venta tras un 503 y la registra en el siguiente intento', async () => {
    const sale = await createProcessingSale();
    process.env.INTERNAL_API_MOCK_SCENARIO = 'error-503';

    const failedAttempt = await integrationService.procesar(sale);
    expect(failedAttempt.estado).toBe('REINTENTO_PENDIENTE');

    delete process.env.INTERNAL_API_MOCK_SCENARIO;
    const reclaimedSale = await reclaim(sale.id);
    const result = await integrationService.procesar(reclaimedSale);

    expect(result).toMatchObject({
      estado: 'REGISTRADA',
      registro_interno_id: expect.any(String),
      ultimo_error: null,
      contador_intentos: 2,
    });
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: sale.venta_externa_id },
      }),
    ).resolves.toBe(1);
  });

  it('recupera un timeout sin duplicar el registro interno', async () => {
    const sale = await createProcessingSale();
    process.env.INTERNAL_API_TIMEOUT_MS = '25';
    process.env.INTERNAL_API_MOCK_SCENARIO = 'timeout';

    const failedAttempt = await integrationService.procesar(sale);

    expect(failedAttempt).toMatchObject({
      estado: 'REINTENTO_PENDIENTE',
      contador_intentos: 1,
    });
    expect(failedAttempt.ultimo_error).toContain('TIMEOUT');

    await vi.waitFor(async () => {
      await expect(
        prisma.registros_internos.count({
          where: { venta_externa_id: sale.venta_externa_id },
        }),
      ).resolves.toBe(1);
    });

    delete process.env.INTERNAL_API_MOCK_SCENARIO;
    process.env.INTERNAL_API_TIMEOUT_MS = '500';
    const reclaimedSale = await reclaim(sale.id);
    const result = await integrationService.procesar(reclaimedSale);
    const internalRegistration = await prisma.registros_internos.findUnique({
      where: { venta_externa_id: sale.venta_externa_id },
    });

    expect(result).toMatchObject({
      estado: 'REGISTRADA',
      registro_interno_id: internalRegistration?.id,
      contador_intentos: 2,
      ultimo_error: null,
    });
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: sale.venta_externa_id },
      }),
    ).resolves.toBe(1);
  });
});
