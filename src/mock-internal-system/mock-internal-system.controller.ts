import {
  Body,
  Controller,
  Headers,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CreateRegistroInternoDto } from './dto/create-registro-interno.dto.js';
import { MockInternalSystemService } from './mock-internal-system.service.js';

@Controller('mock-internal-system/ventas')
export class MockInternalSystemController {
  constructor(
    private readonly mockInternalSystemService: MockInternalSystemService,
  ) {}

  @Post()
  async registrar(
    @Body() createRegistroInternoDto: CreateRegistroInternoDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Headers('x-mock-scenario') scenario: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { registro, creado } = await this.mockInternalSystemService.registrar(
      createRegistroInternoDto,
      idempotencyKey,
      scenario,
    );
    response.status(creado ? HttpStatus.CREATED : HttpStatus.OK);

    return registro;
  }
}
