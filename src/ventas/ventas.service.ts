import { Injectable } from '@nestjs/common';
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

  create(createVentaDto: CreateVentaDto) {
    return this.prisma.ventas.create({
      data: {
        id: uuid(),
        ...createVentaDto,
      },
      omit: this.omit,
    });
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

  findOneByExternalSaleId(externalSaleId: string) {
    return this.prisma.ventas.findUnique({
      where: { venta_externa_id: externalSaleId },
      omit: this.omit,
    });
  }
}
