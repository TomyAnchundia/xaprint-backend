import { type Client, type Transaction } from '@libsql/client';
import { ApiMetricsService } from './api-metrics.service';

export function instrumentLibSqlClient<T extends Client | Transaction>(
  client: T,
  apiMetrics: ApiMetricsService,
): T {
  return new Proxy(client, {
    get(target, property) {
      const method = Reflect.get(target, property, target);
      if (typeof method !== 'function') return method;

      if (property === 'execute') {
        return (...args: unknown[]) =>
          apiMetrics.trackDatabaseOperation(
            1,
            () => Reflect.apply(method, target, args) as Promise<unknown>,
          );
      }

      if (property === 'batch' || property === 'migrate') {
        return (...args: unknown[]) => {
          const statements = args[0];
          const statementCount = Array.isArray(statements)
            ? statements.length
            : 0;
          return apiMetrics.trackDatabaseOperation(
            statementCount,
            () => Reflect.apply(method, target, args) as Promise<unknown>,
          );
        };
      }

      if (property === 'transaction') {
        return (...args: unknown[]) =>
          apiMetrics.trackDatabaseOperation(0, async () => {
            const transaction = (await Reflect.apply(
              method,
              target,
              args,
            )) as Transaction;
            return instrumentLibSqlClient(transaction, apiMetrics);
          });
      }

      if (property === 'executeMultiple') {
        return (...args: unknown[]) =>
          apiMetrics.trackDatabaseOperation(
            1,
            () => Reflect.apply(method, target, args) as Promise<unknown>,
          );
      }

      return method.bind(target) as unknown;
    },
  });
}
