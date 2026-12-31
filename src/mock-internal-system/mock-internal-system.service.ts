import { setTimeout as delay } from 'node:timers/promises';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { v4 as uuid } from 'uuid';
import { PrismaService } from '../database/prisma.service.js';
import { CreateRegistroInternoDto } from './dto/create-registro-interno.dto.js';
import { MOCK_SCENARIOS } from './mock-internal-system.constants.js';
import type { MockScenario } from './mock-internal-system.constants.js';

@Injectable()
export class MockInternalSystemService {
  constructor(private readonly prisma: PrismaService) {}

  async registrar(
    createRegistroInternoDto: CreateRegistroInternoDto,
    idempotencyKey: string | undefined,
    requestedScenario?: string,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException(
        'La cabecera Idempotency-Key es obligatoria',
      );
    }

    if (idempotencyKey !== createRegistroInternoDto.venta_externa_id) {
      throw new BadRequestException(
        'Idempotency-Key debe coincidir con venta_externa_id',
      );
    }

    const scenario = this.normalizeScenario(requestedScenario);

    if (scenario === 'error-500') {
      throw new InternalServerErrorException(
        'Fallo interno simulado por el sistema receptor',
      );
    }

    if (scenario === 'error-503') {
      throw new ServiceUnavailableException(
        'Sistema receptor temporalmente no disponible',
      );
    }

    if (scenario === 'error-negocio') {
      throw new UnprocessableEntityException(
        'La venta no cumple una regla de negocio del sistema receptor',
      );
    }

    const result = await this.persistir(createRegistroInternoDto);

    if (scenario === 'timeout') {
      await delay(this.getTimeoutDelayMs());
    }

    return result;
  }

  private async persistir(createRegistroInternoDto: CreateRegistroInternoDto) {
    try {
      const registro = await this.prisma.registros_internos.create({
        data: {
          id: uuid(),
          venta_externa_id: createRegistroInternoDto.venta_externa_id,
          vendedor_id: createRegistroInternoDto.vendedor_id,
          monto_venta: createRegistroInternoDto.monto_venta,
          fecha_compra: createRegistroInternoDto.fecha_compra,
        },
      });

      return { registro, creado: true };
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== 'P2002'
      ) {
        throw error;
      }

      const registro = await this.prisma.registros_internos.findUnique({
        where: {
          venta_externa_id: createRegistroInternoDto.venta_externa_id,
        },
      });

      if (!registro) {
        throw error;
      }

      return { registro, creado: false };
    }
  }

  private normalizeScenario(requestedScenario?: string): MockScenario {
    if (!requestedScenario) {
      return 'exito';
    }

    if ((MOCK_SCENARIOS as readonly string[]).includes(requestedScenario)) {
      return requestedScenario as MockScenario;
    }

    throw new BadRequestException(
      `Escenario desconocido. Valores admitidos: ${MOCK_SCENARIOS.join(', ')}`,
    );
  }

  private getTimeoutDelayMs() {
    const configuredDelay = Number(
      process.env.MOCK_INTERNAL_DELAY_MS ?? '1000',
    );

    return Number.isFinite(configuredDelay) && configuredDelay >= 0
      ? configuredDelay
      : 1000;
  }
}
