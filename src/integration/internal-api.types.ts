import type { Prisma } from '../../generated/prisma/client.js';

export interface InternalApiSale {
  venta_externa_id: string;
  vendedor_id: string;
  monto_venta: Prisma.Decimal | number | string;
  fecha_compra: Date | string;
}

export interface InternalApiRegistration {
  registroInternoId: string;
  ventaExternaId: string;
}
