import { Type } from 'class-transformer';
import {
  IsDate,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

import type { Prisma } from '../../../generated/prisma/client.js';

export class CreateVentaDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  venta_externa_id: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  vendedor_id: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 }, { message: 'monto_venta debe ser un número con máximo 3 decimales' })
  @IsPositive()
  monto_venta: Prisma.Decimal | number | string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  estado: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fecha_compra?: Date | string;
}
