import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaModule } from './database/prisma.module.js';
import { VentasModule } from './ventas/ventas.module.js';


@Module({
  imports: [PrismaModule, VentasModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
