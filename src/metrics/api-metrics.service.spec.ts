import { Logger } from '@nestjs/common';
import {
  ApiMetricsService,
  RequestDatabaseMetrics,
} from './api-metrics.service';

describe('ApiMetricsService', () => {
  it('aggregates database usage by route without logging request data', async () => {
    const service = new ApiMetricsService();
    const logger = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const requestMetrics: RequestDatabaseMetrics = {
      databaseCalls: 0,
      databaseStatements: 0,
      databaseRowsReturned: 0,
      databaseErrors: 0,
    };

    await service.runWithRequestContext(requestMetrics, async () => {
      await service.trackDatabaseOperation(2, () =>
        Promise.resolve({
          rows: [{ id: 1 }, { id: 2 }],
        }),
      );
      service.recordRequest(
        'GET',
        '/inventario/ventas',
        200,
        12,
        requestMetrics,
      );
    });

    service.flush();

    const payload = JSON.parse(String(logger.mock.calls[0]?.[0])) as {
      routes: Array<{
        route: string;
        requests: number;
        databaseCalls: number;
        databaseStatements: number;
        databaseRowsReturned: number;
      }>;
    };
    expect(payload.routes).toEqual([
      {
        route: 'GET /inventario/ventas',
        requests: 1,
        errors: 0,
        databaseCalls: 1,
        databaseStatements: 2,
        databaseRowsReturned: 2,
        databaseErrors: 0,
        averageDurationMs: 12,
        maxDurationMs: 12,
      },
    ]);

    logger.mockRestore();
  });
});
