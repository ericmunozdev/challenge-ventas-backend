import { Module } from '@nestjs/common';
import { InternalApiClient } from './internal-api.client.js';

@Module({
  providers: [InternalApiClient],
  exports: [InternalApiClient],
})
export class IntegrationModule {}
