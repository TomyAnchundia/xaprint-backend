import { CallHandler, ExecutionContext, Logger } from '@nestjs/common';
import { from, lastValueFrom } from 'rxjs';
import { ApiMetricsInterceptor } from './api-metrics.interceptor';
import { ApiMetricsService } from './api-metrics.service';

describe('ApiMetricsInterceptor', () => {
  afterEach(() => jest.restoreAllMocks());

  it('associates database operations with the matched HTTP route', async () => {
    const apiMetrics = new ApiMetricsService();
    const logger = jest.spyOn(Logger.prototype, 'log').mockImplementation();
    const interceptor = new ApiMetricsInterceptor(apiMetrics);
    const httpContext = {
      getRequest: () => ({
        method: 'GET',
        baseUrl: '/inventario',
        route: { path: '/ventas' },
      }),
      getResponse: () => ({ statusCode: 200 }),
    };
    const context = {
      getType: () => 'http',
      switchToHttp: () => httpContext,
    } as unknown as ExecutionContext;
    const next: CallHandler = {
      handle: () =>
        from(
          apiMetrics.trackDatabaseOperation(1, () =>
            Promise.resolve({ rows: [{ id: 1 }] }),
          ),
        ),
    };

    await lastValueFrom(interceptor.intercept(context, next));
    apiMetrics.flush();

    const payload = JSON.parse(String(logger.mock.calls[0]?.[0])) as {
      routes: Array<{
        route: string;
        requests: number;
        databaseStatements: number;
        databaseRowsReturned: number;
      }>;
    };
    expect(payload.routes[0]).toMatchObject({
      route: 'GET /inventario/ventas',
      requests: 1,
      databaseStatements: 1,
      databaseRowsReturned: 1,
    });
  });
});
