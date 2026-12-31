import type { Decimal } from '@prisma/client/runtime/client';

export class VentaEntity {
  public id: string;
  public venta_externa_id: string;
  public vendedor_id: string;
  public monto_venta: Decimal;
  public fecha_compra: Date;
  public estado: string;
  public registro_interno_id: string | null;
  public ultimo_error: string | null;
  public contador_intentos: number;
  public fecha_ultimo_intento: Date | null;
  public fecha_siguiente_intento: Date | null;
  public procesando_desde: Date | null;
  public created_at: Date;
  public updated_at: Date;
  public deleted_at: Date | null;
}
