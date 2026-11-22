import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestDatabaseMetrics {
  databaseCalls: number;
  databaseStatements: number;
  databaseRowsReturned: number;
  databaseErrors: number;
}

interface RouteMetrics {
  requests: number;
  errors: number;
  databaseCalls: number;
  databaseStatements: number;
  databaseRowsReturned: number;
  databaseErrors: number;
  totalDurationMs: number;
  maxDurationMs: number;
}

@Injectable()
export class ApiMetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ApiMetricsService.name);
  private readonly requestContext =
    new AsyncLocalStorage<RequestDatabaseMetrics>();
  private readonly routes = new Map<string, RouteMetrics>();
  private readonly intervalMs = Number(
    process.env.API_METRICS_INTERVAL_MS ?? 5 * 60 * 1000,
  );
  private windowStartedAt = new Date();
  private flushTimer: NodeJS.Timeout | undefined;

  onModuleInit(): void {
    if (!Number.isSafeInteger(this.intervalMs) || this.intervalMs <= 0) {
      throw new Error('API_METRICS_INTERVAL_MS debe ser un entero positivo.');
    }

    this.flushTimer = setInterval(() => this.flush(), this.intervalMs);
    this.flushTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.flushTimer) clearInterval(this.flushTimer);
    this.flush();
  }

  runWithRequestContext<T>(
    metrics: RequestDatabaseMetrics,
    callback: () => T,
  ): T {
    return this.requestContext.run(metrics, callback);
  }

  async trackDatabaseOperation<T>(
    statementCount: number,
    operation: () => Promise<T>,
  ): Promise<T> {
    const requestMetrics = this.requestContext.getStore();
    if (requestMetrics) {
      requestMetrics.databaseCalls += 1;
      requestMetrics.databaseStatements += statementCount;
    }

    try {
      const result = await operation();
      if (requestMetrics) {
        requestMetrics.databaseRowsReturned += countReturnedRows(result);
      }
      return result;
    } catch (error) {
      if (requestMetrics) requestMetrics.databaseErrors += 1;
      throw error;
    }
  }

  recordRequest(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
    databaseMetrics: RequestDatabaseMetrics,
  ): void {
    const key = `${method} ${route}`;
    const metrics = this.routes.get(key) ?? {
      requests: 0,
      errors: 0,
      databaseCalls: 0,
      databaseStatements: 0,
      databaseRowsReturned: 0,
      databaseErrors: 0,
      totalDurationMs: 0,
      maxDurationMs: 0,
    };

    metrics.requests += 1;
    if (statusCode >= 400) metrics.errors += 1;
    metrics.databaseCalls += databaseMetrics.databaseCalls;
    metrics.databaseStatements += databaseMetrics.databaseStatements;
    metrics.databaseRowsReturned += databaseMetrics.databaseRowsReturned;
    metrics.databaseErrors += databaseMetrics.databaseErrors;
    metrics.totalDurationMs += durationMs;
    metrics.maxDurationMs = Math.max(metrics.maxDurationMs, durationMs);
    this.routes.set(key, metrics);
  }

  flush(): void {
    const windowEndedAt = new Date();
    if (this.routes.size === 0) {
      this.windowStartedAt = windowEndedAt;
      return;
    }

    const routes = [...this.routes.entries()]
      .map(([route, metrics]) => ({
        route,
        requests: metrics.requests,
        errors: metrics.errors,
        databaseCalls: metrics.databaseCalls,
        databaseStatements: metrics.databaseStatements,
        databaseRowsReturned: metrics.databaseRowsReturned,
        databaseErrors: metrics.databaseErrors,
        averageDurationMs: Math.round(
          metrics.totalDurationMs / metrics.requests,
        ),
        maxDurationMs: Math.round(metrics.maxDurationMs),
      }))
      .sort((left, right) => left.route.localeCompare(right.route));

    this.logger.log(
      JSON.stringify({
        type: 'api_metrics',
        windowStartedAt: this.windowStartedAt.toISOString(),
        windowEndedAt: windowEndedAt.toISOString(),
        routes,
      }),
    );

    this.routes.clear();
    this.windowStartedAt = windowEndedAt;
  }
}

function countReturnedRows(result: unknown): number {
  if (Array.isArray(result)) {
    let total = 0;
    for (const item of result as unknown[]) {
      total += countReturnedRows(item);
    }
    return total;
  }
  if (
    typeof result === 'object' &&
    result !== null &&
    'rows' in result &&
    Array.isArray(result.rows)
  ) {
    return result.rows.length;
  }
  return 0;
}
