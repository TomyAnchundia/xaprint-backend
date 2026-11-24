import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { and, eq, inArray, lt } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import { pedidos } from '../database/schema';

const DIAS_RETENCION = 90;
const MILISEGUNDOS_DIA = 24 * 60 * 60 * 1000;

@Injectable()
export class ArchivarPedidosService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(ArchivarPedidosService.name);
  private temporizador: NodeJS.Timeout | null = null;

  constructor(private readonly database: DatabaseService) {}

  onModuleInit() {
    void this.archivarPedidosAntiguos();
    this.programarProximaEjecucion();
  }

  onModuleDestroy() {
    if (this.temporizador) {
      clearTimeout(this.temporizador);
    }
  }

  async archivarPedidosAntiguos(): Promise<{ archivados: number }> {
    const ahora = new Date();
    const fechaCorte = new Date(
      ahora.getTime() - DIAS_RETENCION * MILISEGUNDOS_DIA,
    );

    const resultado = await this.database.db
      .update(pedidos)
      .set({
        archivado: true,
        archivadoAt: ahora,
      })
      .where(
        and(
          eq(pedidos.archivado, false),
          lt(pedidos.updatedAt, fechaCorte),
          eq(pedidos.estadoPago, 'PAGADO'),
          inArray(pedidos.estado, ['ENTREGADO', 'CANCELADO']),
        ),
      )
      .returning({ id: pedidos.id });

    this.logger.log(
      `Limpieza diaria completada: ${resultado.length} pedidos archivados.`,
    );
    return { archivados: resultado.length };
  }

  private programarProximaEjecucion() {
    if (this.temporizador) {
      clearTimeout(this.temporizador);
    }

    const ahora = new Date();
    const partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Guayaquil',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(ahora);
    const valores = Object.fromEntries(
      partes
        .filter((parte) => parte.type !== 'literal')
        .map((parte) => [parte.type, parte.value]),
    );

    const diaActualGuayaquil = new Date(
      Date.UTC(
        Number(valores.year),
        Number(valores.month) - 1,
        Number(valores.day),
        23,
        59,
        0,
      ) + 5 * 60 * 60 * 1000,
    );

    let siguienteEjecucion = diaActualGuayaquil;
    if (siguienteEjecucion.getTime() <= ahora.getTime()) {
      siguienteEjecucion = new Date(
        siguienteEjecucion.getTime() + MILISEGUNDOS_DIA,
      );
    }

    this.temporizador = setTimeout(() => {
      void this.archivarPedidosAntiguos().finally(() => {
        this.programarProximaEjecucion();
      });
    }, siguienteEjecucion.getTime() - ahora.getTime());
  }
}
