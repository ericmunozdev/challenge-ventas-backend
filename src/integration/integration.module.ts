import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { IntegrationService } from './integration.service.js';
import { InternalApiClient } from './internal-api.client.js';

@Module({
  imports: [PrismaModule],
  providers: [InternalApiClient, IntegrationService],
  exports: [InternalApiClient, IntegrationService],
})
export class IntegrationModule {}
