import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './database/prisma.module.js';
import { IntegrationModule } from './integration/integration.module.js';
import { MockInternalSystemModule } from './mock-internal-system/mock-internal-system.module.js';
import { VentasModule } from './ventas/ventas.module.js';

@Module({
  imports: [
    PrismaModule,
    VentasModule,
    MockInternalSystemModule,
    IntegrationModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
