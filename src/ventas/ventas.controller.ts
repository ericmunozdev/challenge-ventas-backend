import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  BadRequestException,
  HttpStatus,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { VentasService } from './ventas.service.js';
import { CreateVentaDto } from './dto/create-venta.dto.js';
import { UpdateVentaDto } from './dto/update-venta.dto.js';

@Controller('ventas')
export class VentasController {
  constructor(private readonly ventasService: VentasService) {}

  @Post()
  async create(
    @Body() createVentaDto: CreateVentaDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { venta, creada } = await this.ventasService.create(createVentaDto);
    response.status(creada ? HttpStatus.ACCEPTED : HttpStatus.OK);

    return venta;
  }

  @Get()
  findAll() {
    return this.ventasService.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.ventasService.findOne(id);
  }

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateVentaDto: UpdateVentaDto) {
    return this.ventasService.update(id, updateVentaDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.ventasService.remove(id);
  }

  @Get('externalsale/:id')
  findOneByExternalSaleId(@Param('id') externalSaleId: string) {
    if (!externalSaleId) {
      throw new BadRequestException('externalSaleId no puede estar vacío');
    }

    return this.ventasService.findOneByExternalSaleId(externalSaleId);
  }
}
