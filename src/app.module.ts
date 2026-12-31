import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './database/prisma.module.js';
import { IntegrationModule } from './integration/integration.module.js';
import { MockInternalSystemModule } from './mock-internal-system/mock-internal-system.module.js';
import { ProcessingModule } from './processing/processing.module.js';
import { VentasModule } from './ventas/ventas.module.js';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    PrismaModule,
    VentasModule,
    MockInternalSystemModule,
    IntegrationModule,
    ProcessingModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
