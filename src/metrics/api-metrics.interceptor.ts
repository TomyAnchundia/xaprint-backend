import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { finalize, Observable, tap } from 'rxjs';
import {
  ApiMetricsService,
  RequestDatabaseMetrics,
} from './api-metrics.service';

@Injectable()
export class ApiMetricsInterceptor implements NestInterceptor {
  constructor(private readonly apiMetrics: ApiMetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const matchedRoute: unknown = request.route;
    const routePath =
      typeof matchedRoute === 'object' &&
      matchedRoute !== null &&
      'path' in matchedRoute &&
      typeof matchedRoute.path === 'string'
        ? `${request.baseUrl}${matchedRoute.path}`
        : 'unmatched';
    const databaseMetrics: RequestDatabaseMetrics = {
      databaseCalls: 0,
      databaseStatements: 0,
      databaseRowsReturned: 0,
      databaseErrors: 0,
    };
    const startedAt = performance.now();
    let statusCode = response.statusCode || 200;

    return new Observable((subscriber) =>
      this.apiMetrics.runWithRequestContext(databaseMetrics, () =>
        next.handle().subscribe(subscriber),
      ),
    ).pipe(
      tap({
        error: (error: unknown) => {
          statusCode = error instanceof HttpException ? error.getStatus() : 500;
        },
      }),
      finalize(() => {
        this.apiMetrics.recordRequest(
          request.method,
          routePath,
          response.statusCode >= 400 ? response.statusCode : statusCode,
          performance.now() - startedAt,
          databaseMetrics,
        );
      }),
    );
  }
}
