import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { IntegrationModule } from '../integration/integration.module.js';
import { ProcessingService } from './processing.service.js';

@Module({
  imports: [PrismaModule, IntegrationModule],
  providers: [ProcessingService],
  exports: [ProcessingService],
})
export class ProcessingModule {}
