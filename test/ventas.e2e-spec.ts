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

describe('Ventas (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const externalSaleIds: string[] = [];

  const http = () => request(app.getHttpServer());

  const createExternalSaleId = () => {
    const externalSaleId = `E2E-${randomUUID()}`;
    externalSaleIds.push(externalSaleId);
    return externalSaleId;
  };

  const createPayload = (externalSaleId: string) => ({
    venta_externa_id: externalSaleId,
    vendedor_id: 'VEN-E2E',
    monto_venta: 1500.75,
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
    await app.init();

    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await prisma?.ventas.deleteMany({
      where: { venta_externa_id: { in: externalSaleIds } },
    });
    await app?.close();
  });

  it('crea una venta pendiente y la consulta por su identificador externo', async () => {
    const externalSaleId = createExternalSaleId();

    const created = await http()
      .post('/ventas')
      .send(createPayload(externalSaleId))
      .expect(202);

    expect(created.body).toMatchObject({
      id: expect.any(String),
      venta_externa_id: externalSaleId,
      vendedor_id: 'VEN-E2E',
      estado: 'PENDIENTE',
      contador_intentos: 0,
    });

    const found = await http()
      .get(`/ventas/externalsale/${externalSaleId}`)
      .expect(200);

    expect(found.body).toEqual(created.body);
  });

  it('rechaza contenido inválido sin persistir la venta', async () => {
    const externalSaleId = createExternalSaleId();

    await http()
      .post('/ventas')
      .send({
        ...createPayload(externalSaleId),
        vendedor_id: '',
        monto_venta: 0,
        campo_desconocido: true,
      })
      .expect(400);

    await expect(
      prisma.ventas.count({ where: { venta_externa_id: externalSaleId } }),
    ).resolves.toBe(0);
  });

  it('no permite que el cliente imponga el estado de la venta', async () => {
    const externalSaleId = createExternalSaleId();

    await http()
      .post('/ventas')
      .send({ ...createPayload(externalSaleId), estado: 'REGISTRADA' })
      .expect(400);

    await expect(
      prisma.ventas.count({ where: { venta_externa_id: externalSaleId } }),
    ).resolves.toBe(0);
  });

  it('devuelve la misma venta cuando la llamada llega repetida', async () => {
    const externalSaleId = createExternalSaleId();
    const payload = createPayload(externalSaleId);

    const first = await http().post('/ventas').send(payload).expect(202);
    const repeated = await http().post('/ventas').send(payload).expect(200);

    expect(repeated.body).toEqual(first.body);
    await expect(
      prisma.ventas.count({ where: { venta_externa_id: externalSaleId } }),
    ).resolves.toBe(1);
  });

  it('persiste una sola venta ante llamadas duplicadas concurrentes', async () => {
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
    await expect(
      prisma.ventas.count({ where: { venta_externa_id: externalSaleId } }),
    ).resolves.toBe(1);
  });

  it('devuelve 404 si el identificador externo no existe', async () => {
    const externalSaleId = createExternalSaleId();

    await http().get(`/ventas/externalsale/${externalSaleId}`).expect(404);
  });
});
