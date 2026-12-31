import { InternalApiClient } from './internal-api.client.js';
import type { InternalApiSale } from './internal-api.types.js';

describe('InternalApiClient', () => {
  let client: InternalApiClient;
  const previousEnvironment = {
    INTERNAL_API_URL: process.env.INTERNAL_API_URL,
    INTERNAL_API_TIMEOUT_MS: process.env.INTERNAL_API_TIMEOUT_MS,
    INTERNAL_API_MOCK_SCENARIO: process.env.INTERNAL_API_MOCK_SCENARIO,
  };
  const sale: InternalApiSale = {
    venta_externa_id: 'EXT-UNIT-001',
    vendedor_id: 'VEN-UNIT',
    monto_venta: 100,
    fecha_compra: '2026-12-30T10:30:00.000Z',
  };

  beforeEach(() => {
    client = new InternalApiClient();
    process.env.INTERNAL_API_URL = 'http://internal.test/ventas';
    process.env.INTERNAL_API_TIMEOUT_MS = '100';
    delete process.env.INTERNAL_API_MOCK_SCENARIO;
  });

  afterEach(() => {
    vi.unstubAllGlobals();

    for (const [key, value] of Object.entries(previousEnvironment)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });

  it('clasifica un fallo de comunicación como reintentable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new Error('Conexión rechazada')),
    );

    await expect(client.registrar(sale)).rejects.toMatchObject({
      name: 'InternalApiError',
      kind: 'CONNECTION',
      retryable: true,
    });
  });

  it('clasifica HTTP 429 como reintentable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('', { status: 429 })),
    );

    await expect(client.registrar(sale)).rejects.toMatchObject({
      name: 'InternalApiError',
      kind: 'HTTP_STATUS',
      retryable: true,
      status: 429,
    });
  });

  it('rechaza una respuesta exitosa que no contiene JSON válido', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('no-json', { status: 201 })),
    );

    await expect(client.registrar(sale)).rejects.toMatchObject({
      name: 'InternalApiError',
      kind: 'INVALID_RESPONSE',
      retryable: false,
    });
  });

  it('rechaza una confirmación perteneciente a otra venta', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            id: '5e4bb735-4f2c-4b0d-a158-50f8267d574e',
            venta_externa_id: 'OTRA-VENTA',
          }),
          { status: 200 },
        ),
      ),
    );

    await expect(client.registrar(sale)).rejects.toMatchObject({
      name: 'InternalApiError',
      kind: 'INVALID_RESPONSE',
      retryable: false,
    });
  });
});
