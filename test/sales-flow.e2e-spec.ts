import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { ProcessingService } from '../src/processing/processing.service.js';

expand(config());

describe('Flujo completo de ventas (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let processingService: ProcessingService;
  const externalSaleIds: string[] = [];
  const previousEnvironment = {
    INTERNAL_API_URL: process.env.INTERNAL_API_URL,
    INTERNAL_API_TIMEOUT_MS: process.env.INTERNAL_API_TIMEOUT_MS,
    INTERNAL_API_MOCK_SCENARIO: process.env.INTERNAL_API_MOCK_SCENARIO,
    INTEGRATION_MAX_ATTEMPTS: process.env.INTEGRATION_MAX_ATTEMPTS,
    INTEGRATION_RETRY_BASE_DELAY_MS:
      process.env.INTEGRATION_RETRY_BASE_DELAY_MS,
  };

  const http = () => request(app.getHttpServer());

  const createExternalSaleId = () => {
    const externalSaleId = `FLOW-${randomUUID()}`;
    externalSaleIds.push(externalSaleId);
    return externalSaleId;
  };

  const createPayload = (externalSaleId: string) => ({
    venta_externa_id: externalSaleId,
    vendedor_id: 'VEN-FLOW',
    monto_venta: 1100.75,
    fecha_compra: '2026-12-30T10:30:00.000Z',
  });

  beforeAll(async () => {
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
    processingService = app.get(ProcessingService);
  });

  beforeEach(() => {
    process.env.INTERNAL_API_TIMEOUT_MS = '500';
    process.env.INTEGRATION_MAX_ATTEMPTS = '3';
    process.env.INTEGRATION_RETRY_BASE_DELAY_MS = '60000';
    delete process.env.INTERNAL_API_MOCK_SCENARIO;
  });

  afterEach(async () => {
    delete process.env.INTERNAL_API_MOCK_SCENARIO;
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

  it('mantiene una sola venta local e interna ante duplicados de extremo a extremo', async () => {
    const externalSaleId = createExternalSaleId();
    const payload = createPayload(externalSaleId);

    const responses = await Promise.all(
      Array.from({ length: 8 }, () => http().post('/ventas').send(payload)),
    );

    expect(
      responses.every((response) => [200, 202].includes(response.status)),
    ).toBe(true);
    expect(
      responses.filter((response) => response.status === 202),
    ).toHaveLength(1);
    expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);

    await processingService.procesarPendientes();

    const status = await http()
      .get(`/ventas/externalsale/${externalSaleId}`)
      .expect(200);
    expect(status.body).toMatchObject({
      id: responses[0].body.id,
      estado: 'REGISTRADA',
      contador_intentos: 1,
      registro_interno_id: expect.any(String),
    });

    const repeated = await http().post('/ventas').send(payload).expect(200);
    expect(repeated.body).toMatchObject({
      id: responses[0].body.id,
      estado: 'REGISTRADA',
      contador_intentos: 1,
    });

    await processingService.procesarPendientes();

    await expect(
      prisma.ventas.count({ where: { venta_externa_id: externalSaleId } }),
    ).resolves.toBe(1);
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(1);
    await expect(
      prisma.ventas.findUnique({ where: { venta_externa_id: externalSaleId } }),
    ).resolves.toMatchObject({ contador_intentos: 1 });
  });

  it('expone el fallo definitivo sin reactivarlo ante una llamada repetida', async () => {
    const externalSaleId = createExternalSaleId();
    const payload = createPayload(externalSaleId);
    process.env.INTERNAL_API_MOCK_SCENARIO = 'error-503';

    await http().post('/ventas').send(payload).expect(202);

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (attempt > 1) {
        await prisma.ventas.update({
          where: { venta_externa_id: externalSaleId },
          data: { fecha_siguiente_intento: new Date(Date.now() - 1000) },
        });
      }

      await processingService.procesarPendientes();
    }

    const status = await http()
      .get(`/ventas/externalsale/${externalSaleId}`)
      .expect(200);
    expect(status.body).toMatchObject({
      estado: 'FALLIDA',
      contador_intentos: 3,
      fecha_siguiente_intento: null,
    });
    expect(status.body.ultimo_error).toContain('HTTP_STATUS 503');

    const repeated = await http().post('/ventas').send(payload).expect(200);
    expect(repeated.body).toMatchObject({
      estado: 'FALLIDA',
      contador_intentos: 3,
    });

    await processingService.procesarPendientes();
    await expect(
      prisma.ventas.findUnique({ where: { venta_externa_id: externalSaleId } }),
    ).resolves.toMatchObject({
      estado: 'FALLIDA',
      contador_intentos: 3,
    });
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(0);
  });
});
