import { randomUUID } from 'node:crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';

expand(config());

describe('MockInternalSystem (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const externalSaleIds: string[] = [];
  const previousDelay = process.env.MOCK_INTERNAL_DELAY_MS;

  const http = () => request(app.getHttpServer());

  const createExternalSaleId = () => {
    const externalSaleId = `MOCK-${randomUUID()}`;
    externalSaleIds.push(externalSaleId);
    return externalSaleId;
  };

  const createPayload = (externalSaleId: string) => ({
    venta_externa_id: externalSaleId,
    vendedor_id: 'VEN-MOCK',
    monto_venta: 950.25,
    fecha_compra: '2026-12-30T10:30:00.000Z',
  });

  const register = (externalSaleId: string, scenario?: string) => {
    const pendingRequest = http()
      .post('/mock-internal-system/ventas')
      .set('Idempotency-Key', externalSaleId);

    if (scenario) {
      pendingRequest.set('x-mock-scenario', scenario);
    }

    return pendingRequest.send(createPayload(externalSaleId));
  };

  beforeAll(async () => {
    process.env.MOCK_INTERNAL_DELAY_MS = '75';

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
    await app.init();

    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma?.registros_internos.deleteMany({
      where: { venta_externa_id: { in: externalSaleIds } },
    });
    await app?.close();

    if (previousDelay === undefined) {
      delete process.env.MOCK_INTERNAL_DELAY_MS;
    } else {
      process.env.MOCK_INTERNAL_DELAY_MS = previousDelay;
    }
  });

  it('registra una venta y devuelve el mismo registro ante una repetición', async () => {
    const externalSaleId = createExternalSaleId();

    const first = await register(externalSaleId).expect(201);
    const repeated = await register(externalSaleId).expect(200);

    expect(first.body).toMatchObject({
      id: expect.any(String),
      venta_externa_id: externalSaleId,
      vendedor_id: 'VEN-MOCK',
    });
    expect(first.body.id).not.toBe(externalSaleId);
    expect(repeated.body).toEqual(first.body);
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(1);
  });

  it.each([
    { scenario: 'error-500', expectedStatus: 500 },
    { scenario: 'error-503', expectedStatus: 503 },
    { scenario: 'error-negocio', expectedStatus: 422 },
  ])(
    'devuelve $expectedStatus en el escenario $scenario sin persistir',
    async ({ scenario, expectedStatus }) => {
      const externalSaleId = createExternalSaleId();

      await register(externalSaleId, scenario).expect(expectedStatus);

      await expect(
        prisma.registros_internos.count({
          where: { venta_externa_id: externalSaleId },
        }),
      ).resolves.toBe(0);
    },
  );

  it('persiste antes de retrasar la respuesta en el escenario timeout', async () => {
    const externalSaleId = createExternalSaleId();
    const startedAt = Date.now();

    const first = await register(externalSaleId, 'timeout').expect(201);

    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(50);

    const repeated = await register(externalSaleId).expect(200);
    expect(repeated.body).toEqual(first.body);
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(1);
  });

  it('mantiene un solo registro ante llamadas concurrentes con la misma clave', async () => {
    const externalSaleId = createExternalSaleId();

    const responses = await Promise.all(
      Array.from({ length: 8 }, () => register(externalSaleId)),
    );

    expect(
      responses.every((response) => [200, 201].includes(response.status)),
    ).toBe(true);
    expect(
      responses.filter((response) => response.status === 201),
    ).toHaveLength(1);
    expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(1);
  });

  it('exige una clave de idempotencia coincidente con la venta', async () => {
    const externalSaleId = createExternalSaleId();

    await http()
      .post('/mock-internal-system/ventas')
      .send(createPayload(externalSaleId))
      .expect(400);

    await http()
      .post('/mock-internal-system/ventas')
      .set('Idempotency-Key', 'OTRA-CLAVE')
      .send(createPayload(externalSaleId))
      .expect(400);

    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(0);
  });
});
