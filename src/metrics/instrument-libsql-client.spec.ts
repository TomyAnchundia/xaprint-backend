import { createClient } from '@libsql/client';
import {
  ApiMetricsService,
  RequestDatabaseMetrics,
} from './api-metrics.service';
import { instrumentLibSqlClient } from './instrument-libsql-client';

describe('instrumentLibSqlClient', () => {
  it('counts statements and returned rows from queries and transactions', async () => {
    const metrics = new ApiMetricsService();
    const client = instrumentLibSqlClient(
      createClient({ url: 'file::memory:' }),
      metrics,
    );
    const requestMetrics: RequestDatabaseMetrics = {
      databaseCalls: 0,
      databaseStatements: 0,
      databaseRowsReturned: 0,
      databaseErrors: 0,
    };

    await metrics.runWithRequestContext(requestMetrics, async () => {
      await client.execute('SELECT 1');
      const transaction = await client.transaction();
      await transaction.execute('SELECT 2');
      await transaction.commit();
    });

    expect(requestMetrics).toEqual({
      databaseCalls: 3,
      databaseStatements: 2,
      databaseRowsReturned: 2,
      databaseErrors: 0,
    });
    client.close();
  });
});
