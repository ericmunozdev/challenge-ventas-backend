import { Module } from '@nestjs/common';
import { PrismaModule } from '../database/prisma.module.js';
import { MockInternalSystemController } from './mock-internal-system.controller.js';
import { MockInternalSystemService } from './mock-internal-system.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [MockInternalSystemController],
  providers: [MockInternalSystemService],
})
export class MockInternalSystemModule {}
