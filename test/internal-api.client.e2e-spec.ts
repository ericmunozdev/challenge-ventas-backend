import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { InternalApiClient } from '../src/integration/internal-api.client.js';
import type { InternalApiSale } from '../src/integration/internal-api.types.js';

expand(config());

describe('InternalApiClient (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let client: InternalApiClient;
  const externalSaleIds: string[] = [];
  const previousEnvironment = {
    INTERNAL_API_URL: process.env.INTERNAL_API_URL,
    INTERNAL_API_TIMEOUT_MS: process.env.INTERNAL_API_TIMEOUT_MS,
    INTERNAL_API_MOCK_SCENARIO: process.env.INTERNAL_API_MOCK_SCENARIO,
    MOCK_INTERNAL_DELAY_MS: process.env.MOCK_INTERNAL_DELAY_MS,
  };

  const createExternalSaleId = () => {
    const externalSaleId = `CLIENT-${randomUUID()}`;
    externalSaleIds.push(externalSaleId);
    return externalSaleId;
  };

  const createSale = (externalSaleId: string): InternalApiSale => ({
    venta_externa_id: externalSaleId,
    vendedor_id: 'VEN-CLIENT',
    monto_venta: 725.5,
    fecha_compra: '2026-12-30T10:30:00.000Z',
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
    client = app.get(InternalApiClient);
  });

  beforeEach(() => {
    process.env.INTERNAL_API_TIMEOUT_MS = '500';
    delete process.env.INTERNAL_API_MOCK_SCENARIO;
  });

  afterAll(async () => {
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

  it('registra y obtiene el mismo identificador interno al reintentar', async () => {
    const externalSaleId = createExternalSaleId();
    const sale = createSale(externalSaleId);

    const first = await client.registrar(sale);
    const repeated = await client.registrar(sale);

    expect(first.registroInternoId).toEqual(expect.any(String));
    expect(first.ventaExternaId).toBe(externalSaleId);
    expect(repeated).toEqual(first);
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(1);
  });

  it.each([
    { scenario: 'error-500', status: 500, retryable: true },
    { scenario: 'error-503', status: 503, retryable: true },
    { scenario: 'error-negocio', status: 422, retryable: false },
  ])(
    'clasifica HTTP $status del escenario $scenario',
    async ({ scenario, status, retryable }) => {
      const externalSaleId = createExternalSaleId();
      process.env.INTERNAL_API_MOCK_SCENARIO = scenario;

      await expect(
        client.registrar(createSale(externalSaleId)),
      ).rejects.toMatchObject({
        name: 'InternalApiError',
        kind: 'HTTP_STATUS',
        retryable,
        status,
      });
    },
  );

  it('reintenta un timeout con la misma clave sin duplicar el registro', async () => {
    const externalSaleId = createExternalSaleId();
    const sale = createSale(externalSaleId);
    process.env.INTERNAL_API_TIMEOUT_MS = '25';
    process.env.INTERNAL_API_MOCK_SCENARIO = 'timeout';

    await expect(client.registrar(sale)).rejects.toMatchObject({
      name: 'InternalApiError',
      kind: 'TIMEOUT',
      retryable: true,
    });

    await vi.waitFor(async () => {
      await expect(
        prisma.registros_internos.count({
          where: { venta_externa_id: externalSaleId },
        }),
      ).resolves.toBe(1);
    });

    delete process.env.INTERNAL_API_MOCK_SCENARIO;
    process.env.INTERNAL_API_TIMEOUT_MS = '500';

    const registration = await client.registrar(sale);
    const storedRegistration = await prisma.registros_internos.findUnique({
      where: { venta_externa_id: externalSaleId },
    });

    expect(registration.registroInternoId).toBe(storedRegistration?.id);
    await expect(
      prisma.registros_internos.count({
        where: { venta_externa_id: externalSaleId },
      }),
    ).resolves.toBe(1);
  });
});
