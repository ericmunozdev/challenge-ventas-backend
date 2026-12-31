import { NestFactory } from '@nestjs/core';
import { config } from 'dotenv';
import { expand } from 'dotenv-expand';
import { AppModule } from './app.module.js';

expand(config());

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
