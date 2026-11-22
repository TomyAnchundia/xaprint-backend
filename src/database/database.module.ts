import { Global, Module } from '@nestjs/common';
import { ApiMetricsService } from '../metrics/api-metrics.service';
import { DatabaseService } from './database.service';

@Global()
@Module({
  providers: [ApiMetricsService, DatabaseService],
  exports: [ApiMetricsService, DatabaseService],
})
export class DatabaseModule {}
