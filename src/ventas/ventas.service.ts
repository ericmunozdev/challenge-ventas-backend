import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { CreateVentaDto } from './dto/create-venta.dto.js';
import { UpdateVentaDto } from './dto/update-venta.dto.js';
import { v4 as uuid } from 'uuid';

@Injectable()
export class VentasService {
  constructor(private readonly prisma: PrismaService) {}

  private readonly omit = {
    created_at: true,
    updated_at: true,
    deleted_at: true,
  } as const;

  async create(createVentaDto: CreateVentaDto) {
    try {
      const venta = await this.prisma.ventas.create({
        data: {
          id: uuid(),
          venta_externa_id: createVentaDto.venta_externa_id,
          vendedor_id: createVentaDto.vendedor_id,
          monto_venta: createVentaDto.monto_venta,
          fecha_compra: createVentaDto.fecha_compra,
          estado: 'PENDIENTE',
        },
        omit: this.omit,
      });

      return { venta, creada: true };
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }

      const venta = await this.prisma.ventas.findUnique({
        where: { venta_externa_id: createVentaDto.venta_externa_id },
        omit: this.omit,
      });

      if (!venta) {
        throw error;
      }

      return { venta, creada: false };
    }
  }

  findAll() {
    return this.prisma.ventas.findMany({
      omit: this.omit,
    });
  }

  findOne(id: string) {
    return this.prisma.ventas.findUnique({
      where: { id },
      omit: this.omit,
    });
  }

  update(id: string, updateVentaDto: UpdateVentaDto) {
    return this.prisma.ventas.update({
      where: { id },
      data: updateVentaDto,
      omit: this.omit,
    });
  }

  remove(id: string) {
    return this.prisma.ventas.delete({
      where: { id },
      omit: this.omit,
    });
  }

  async findOneByExternalSaleId(externalSaleId: string) {
    const venta = await this.prisma.ventas.findUnique({
      where: { venta_externa_id: externalSaleId },
      omit: this.omit,
    });

    if (!venta) {
      throw new NotFoundException(
        `No existe una venta con identificador externo ${externalSaleId}`,
      );
    }

    return venta;
  }
}
