import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  lt,
  max,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { DatabaseService } from '../database/database.service';
import {
  clientes,
  historialPedidos,
  pagos,
  pagosPedidos,
  pedidos,
  usuarios,
} from '../database/schema';
import { PreciosService } from '../precios/precios.service';
import { ActualizarPedidoDto } from './dto/actualizar-pedido.dto';
import { CrearPedidoDto } from './dto/crear-pedido.dto';
import { PedidosGateway } from './pedidos.gateway';
export const ESTADOS_PEDIDO = [
  'REVISION',
  'IMPRIMIENDO',
  'LISTO',
  'ENTREGADO',
  'CANCELADO',
] as const;
export type EstadoPedido = (typeof ESTADOS_PEDIDO)[number];
export type FiltrosPaginaPedidos = {
  estado: 'TODOS' | 'REVISION' | 'IMPRIMIENDO' | 'LISTO' | 'ENTREGADO';
  servicio: 'TODOS' | 'UV' | 'TEXTIL_31' | 'TEXTIL_58';
  busqueda: string;
  cursor?: string;
  limite: number;
};
type UsuarioPedido = { rol: string; area: string | null };
type CursorPedidos = {
  createdAt: string;
  prioridad: number;
  id: number;
};
type PedidoConsulta = {
  id: number;
  clienteId: number | null;
  clienteNombre: string | null;
  clienteTelefono: string | null;
  clienteTarifaEspecial: boolean | null;
  estado: string;
  estadoPago: string;
  prioridad: number;
  servicio: string;
  aplicaPromocion: boolean;
  ancho: number;
  largo: number | null;
  precioCalculado: number | null;
  precioEspecial: number | null;
  aporteDesarrollador: number | null;
  valorCobrar: number | null;
  costoDiseno: number;
  precioEspecialUsuarioId: number | null;
  precioEspecialFecha: Date | null;
  contraer: boolean | null;
  velocidad: number | null;
  obturacion: boolean | null;
  observaciones: string | null;
  fechaEntrega: Date | null;
  createdAt: Date;
  updatedAt: Date;
  fechaUltimoCambioEstado: Date | null;
};

const ESTADOS_LISTA = ['REVISION', 'IMPRIMIENDO', 'LISTO'] as const;
const ESTADOS_NOTA_VENTA = [
  'REVISION',
  'IMPRIMIENDO',
  'LISTO',
  'ENTREGADO',
] as const;
export const TAMANO_MAXIMO_PAGINA = 100;

function normalizarTexto(valor: string) {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es');
}

function obtenerIntervaloHoyGuayaquil() {
  const partesFecha = new Intl.DateTimeFormat('en', {
    timeZone: 'America/Guayaquil',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((partes, parte) => {
      partes[parte.type] = parte.value;
      return partes;
    }, {});
  const inicio = new Date(
    Date.UTC(
      Number(partesFecha.year),
      Number(partesFecha.month) - 1,
      Number(partesFecha.day),
      5,
    ),
  );
  return { inicio, fin: new Date(inicio.getTime() + 24 * 60 * 60 * 1000) };
}

@Injectable()
export class PedidosService {
  constructor(
    private readonly database: DatabaseService,
    private readonly pedidosGateway: PedidosGateway,
    private readonly preciosService: PreciosService,
  ) {}

  async obtenerPagina(filtros: FiltrosPaginaPedidos, usuario: UsuarioPedido) {
    const condiciones = [
      eq(pedidos.archivado, false),
      this.condicionEstado(filtros.estado),
      this.condicionServicio(filtros.servicio),
      this.condicionArea(usuario),
    ].filter((condicion): condicion is SQL => condicion !== undefined);
    const busqueda = normalizarTexto(filtros.busqueda.trim());

    if (busqueda) {
      let nombreNormalizado: SQL = sql`lower(${clientes.nombre})`;
      const equivalencias = [
        ['á', 'a'],
        ['é', 'e'],
        ['í', 'i'],
        ['ó', 'o'],
        ['ú', 'u'],
        ['ü', 'u'],
        ['ñ', 'n'],
        ['Á', 'a'],
        ['É', 'e'],
        ['Í', 'i'],
        ['Ó', 'o'],
        ['Ú', 'u'],
        ['Ü', 'u'],
        ['Ñ', 'n'],
      ] as const;
      for (const [caracter, reemplazo] of equivalencias) {
        nombreNormalizado = sql`replace(${nombreNormalizado}, ${caracter}, ${reemplazo})`;
      }
      const patronBusqueda = `%${busqueda
        .replace(/!/g, '!!')
        .replace(/%/g, '!%')
        .replace(/_/g, '!_')}%`;
      condiciones.push(
        sql`${nombreNormalizado} LIKE ${patronBusqueda} ESCAPE '!'`,
      );
    }

    const cursor = filtros.cursor
      ? this.decodificarCursor(filtros.cursor)
      : null;
    if (cursor) {
      const fechaCursor = new Date(cursor.createdAt);
      condiciones.push(
        or(
          lt(pedidos.createdAt, fechaCursor),
          and(
            eq(pedidos.createdAt, fechaCursor),
            or(
              lt(pedidos.prioridad, cursor.prioridad),
              and(
                eq(pedidos.prioridad, cursor.prioridad),
                lt(pedidos.id, cursor.id),
              ),
            ),
          ),
        )!,
      );
    }

    const resultado = await this.database.db
      .select({
        id: pedidos.id,
        clienteId: clientes.id,
        clienteNombre: clientes.nombre,
        clienteTelefono: clientes.telefono,
        clienteTarifaEspecial: clientes.tarifaEspecial,
        estado: pedidos.estado,
        estadoPago: pedidos.estadoPago,
        prioridad: pedidos.prioridad,
        servicio: pedidos.servicio,
        aplicaPromocion: pedidos.aplicaPromocion,
        ancho: pedidos.ancho,
        largo: pedidos.largo,
        precioCalculado: pedidos.precioCalculado,
        precioEspecial: pedidos.precioEspecial,
        aporteDesarrollador: pedidos.aporteDesarrollador,
        valorCobrar: pedidos.valorCobrar,
        costoDiseno: pedidos.costoDiseno,
        precioEspecialUsuarioId: pedidos.precioEspecialUsuarioId,
        precioEspecialFecha: pedidos.precioEspecialFecha,
        contraer: pedidos.contraer,
        velocidad: pedidos.velocidad,
        obturacion: pedidos.obturacion,
        observaciones: pedidos.observaciones,
        fechaEntrega: pedidos.fechaEntrega,
        createdAt: pedidos.createdAt,
        updatedAt: pedidos.updatedAt,
      })
      .from(pedidos)
      .leftJoin(clientes, eq(pedidos.clienteId, clientes.id))
      .where(and(...condiciones))
      .orderBy(
        desc(pedidos.createdAt),
        desc(pedidos.prioridad),
        desc(pedidos.id),
      )
      .limit(filtros.limite + 1);

    const hayMas = resultado.length > filtros.limite;
    const pedidosPagina = resultado.slice(0, filtros.limite);
    const ids = pedidosPagina.map((pedido) => pedido.id);
    const [fechasUltimoCambio, metodosPago, abonosPorPedido] =
      ids.length > 0
        ? await Promise.all([
            this.database.db
              .select({
                pedidoId: historialPedidos.pedidoId,
                fechaUltimoCambioEstado: max(historialPedidos.createdAt),
              })
              .from(historialPedidos)
              .where(inArray(historialPedidos.pedidoId, ids))
              .groupBy(historialPedidos.pedidoId)
              .all(),
            this.obtenerMetodosPagoPorPedido(ids),
            this.obtenerMontoAbonadoPorPedido(ids),
          ])
        : [[], new Map<number, string[]>(), new Map<number, number>()];
    const fechasPorPedido = new Map(
      fechasUltimoCambio.map((registro) => [
        registro.pedidoId,
        registro.fechaUltimoCambioEstado,
      ]),
    );
    const ultimoPedido = pedidosPagina.at(-1);

    return {
      items: pedidosPagina.map((pedido) => ({
        ...this.formatearPedido(
          {
            ...pedido,
            fechaUltimoCambioEstado: fechasPorPedido.get(pedido.id) ?? null,
          },
          metodosPago.get(pedido.id) ?? [],
        ),
        montoAbonado: Number((abonosPorPedido.get(pedido.id) ?? 0).toFixed(2)),
      })),
      nextCursor:
        hayMas && ultimoPedido ? this.codificarCursor(ultimoPedido) : null,
    };
  }

  async obtenerEstadisticasHoy(usuario: UsuarioPedido) {
    const { inicio, fin } = obtenerIntervaloHoyGuayaquil();
    const condiciones = [
      eq(pedidos.archivado, false),
      gte(pedidos.updatedAt, inicio),
      lt(pedidos.updatedAt, fin),
      this.condicionArea(usuario),
    ].filter((condicion): condicion is SQL => condicion !== undefined);
    const conteos = await this.database.db
      .select({
        estado: pedidos.estado,
        cantidad: sql<number>`count(*)`,
      })
      .from(pedidos)
      .where(and(...condiciones))
      .groupBy(pedidos.estado);

    const resultado = {
      REVISION: 0,
      IMPRIMIENDO: 0,
      LISTO: 0,
      ENTREGADO: 0,
    };
    for (const conteo of conteos) {
      if (conteo.estado in resultado) {
        resultado[conteo.estado as keyof typeof resultado] = conteo.cantidad;
      }
    }
    return resultado;
  }

  async obtenerPedidosPendientesNotaVenta(usuario: UsuarioPedido) {
    const condiciones = [
      eq(pedidos.archivado, false),
      inArray(pedidos.estadoPago, ['NO_PAGADO', 'PARCIALMENTE_PAGADO']),
      inArray(pedidos.estado, [...ESTADOS_NOTA_VENTA]),
      this.condicionArea(usuario),
    ].filter((condicion): condicion is SQL => condicion !== undefined);
    const resultado = await this.database.db
      .select({
        id: pedidos.id,
        clienteId: clientes.id,
        clienteNombre: clientes.nombre,
        clienteTelefono: clientes.telefono,
        clienteTarifaEspecial: clientes.tarifaEspecial,
        estado: pedidos.estado,
        estadoPago: pedidos.estadoPago,
        prioridad: pedidos.prioridad,
        servicio: pedidos.servicio,
        aplicaPromocion: pedidos.aplicaPromocion,
        ancho: pedidos.ancho,
        largo: pedidos.largo,
        precioCalculado: pedidos.precioCalculado,
        precioEspecial: pedidos.precioEspecial,
        aporteDesarrollador: pedidos.aporteDesarrollador,
        valorCobrar: pedidos.valorCobrar,
        costoDiseno: pedidos.costoDiseno,
        precioEspecialUsuarioId: pedidos.precioEspecialUsuarioId,
        precioEspecialFecha: pedidos.precioEspecialFecha,
        contraer: pedidos.contraer,
        velocidad: pedidos.velocidad,
        obturacion: pedidos.obturacion,
        observaciones: pedidos.observaciones,
        fechaEntrega: pedidos.fechaEntrega,
        createdAt: pedidos.createdAt,
        updatedAt: pedidos.updatedAt,
      })
      .from(pedidos)
      .leftJoin(clientes, eq(pedidos.clienteId, clientes.id))
      .where(and(...condiciones))
      .orderBy(desc(pedidos.createdAt), desc(pedidos.id));

    const abonosPorPedido = await this.obtenerMontoAbonadoPorPedido(
      resultado.map((pedido) => pedido.id),
    );

    return resultado.map((pedido) => ({
      ...this.formatearPedido({ ...pedido, fechaUltimoCambioEstado: null }, []),
      montoAbonado: Number((abonosPorPedido.get(pedido.id) ?? 0).toFixed(2)),
    }));
  }

  async obtenerTodos(usuario: UsuarioPedido) {
    const condicionArea = this.condicionArea(usuario);
    const condiciones = [
      eq(pedidos.archivado, false),
      condicionArea,
    ].filter((condicion): condicion is SQL => condicion !== undefined);
    const resultado = await this.database.db
      .select({
        id: pedidos.id,
        clienteId: clientes.id,
        clienteNombre: clientes.nombre,
        clienteTelefono: clientes.telefono,
        clienteTarifaEspecial: clientes.tarifaEspecial,
        estado: pedidos.estado,
        estadoPago: pedidos.estadoPago,
        prioridad: pedidos.prioridad,
        servicio: pedidos.servicio,
        aplicaPromocion: pedidos.aplicaPromocion,
        ancho: pedidos.ancho,
        largo: pedidos.largo,
        precioCalculado: pedidos.precioCalculado,
        precioEspecial: pedidos.precioEspecial,
        aporteDesarrollador: pedidos.aporteDesarrollador,
        valorCobrar: pedidos.valorCobrar,
        costoDiseno: pedidos.costoDiseno,
        precioEspecialUsuarioId: pedidos.precioEspecialUsuarioId,
        precioEspecialFecha: pedidos.precioEspecialFecha,
        contraer: pedidos.contraer,
        velocidad: pedidos.velocidad,
        obturacion: pedidos.obturacion,
        observaciones: pedidos.observaciones,
        fechaEntrega: pedidos.fechaEntrega,
        createdAt: pedidos.createdAt,
        updatedAt: pedidos.updatedAt,
      })
      .from(pedidos)
      .leftJoin(clientes, eq(pedidos.clienteId, clientes.id))
      .where(and(...condiciones))
      .orderBy(desc(pedidos.createdAt), desc(pedidos.id));
    const ids = resultado.map((pedido) => pedido.id);
    const [fechasUltimoCambio, metodosPago] =
      ids.length > 0
        ? await Promise.all([
            this.database.db
              .select({
                pedidoId: historialPedidos.pedidoId,
                fechaUltimoCambioEstado: max(historialPedidos.createdAt),
              })
              .from(historialPedidos)
              .where(inArray(historialPedidos.pedidoId, ids))
              .groupBy(historialPedidos.pedidoId)
              .all(),
            this.obtenerMetodosPagoPorPedido(ids),
          ])
        : [[], new Map<number, string[]>()];
    const fechasPorPedido = new Map(
      fechasUltimoCambio.map((registro) => [
        registro.pedidoId,
        registro.fechaUltimoCambioEstado,
      ]),
    );
    return resultado.map((pedido) =>
      this.formatearPedido(
        {
          ...pedido,
          fechaUltimoCambioEstado: fechasPorPedido.get(pedido.id) ?? null,
        },
        metodosPago.get(pedido.id) ?? [],
      ),
    );
  }
  async buscarPorId(id: number) {
    const resultado = await this.database.db
      .select({
        id: pedidos.id,
        clienteId: clientes.id,
        clienteNombre: clientes.nombre,
        clienteTelefono: clientes.telefono,
        clienteTarifaEspecial: clientes.tarifaEspecial,
        estado: pedidos.estado,
        estadoPago: pedidos.estadoPago,
        prioridad: pedidos.prioridad,
        servicio: pedidos.servicio,
        aplicaPromocion: pedidos.aplicaPromocion,
        ancho: pedidos.ancho,
        largo: pedidos.largo,
        precioCalculado: pedidos.precioCalculado,
        precioEspecial: pedidos.precioEspecial,
        aporteDesarrollador: pedidos.aporteDesarrollador,
        valorCobrar: pedidos.valorCobrar,
        costoDiseno: pedidos.costoDiseno,
        precioEspecialUsuarioId: pedidos.precioEspecialUsuarioId,
        precioEspecialFecha: pedidos.precioEspecialFecha,
        contraer: pedidos.contraer,
        velocidad: pedidos.velocidad,
        obturacion: pedidos.obturacion,
        observaciones: pedidos.observaciones,
        fechaEntrega: pedidos.fechaEntrega,
        createdAt: pedidos.createdAt,
        updatedAt: pedidos.updatedAt,
      })
      .from(pedidos)
      .leftJoin(clientes, eq(pedidos.clienteId, clientes.id))
      .where(eq(pedidos.id, id))
      .limit(1);
    const [pedido] = resultado;
    if (!pedido) {
      return null;
    }
    const [fechaUltimoCambio, metodosPago] = await Promise.all([
      this.database.db
        .select({ fecha: max(historialPedidos.createdAt) })
        .from(historialPedidos)
        .where(eq(historialPedidos.pedidoId, pedido.id))
        .get(),
      this.obtenerMetodosPagoPorPedido([pedido.id]),
    ]);
    return this.formatearPedido(
      { ...pedido, fechaUltimoCambioEstado: fechaUltimoCambio?.fecha ?? null },
      metodosPago.get(pedido.id) ?? [],
    );
  }
  async crear(datos: CrearPedidoDto) {
    const precioCalculado = await this.calcularPrecioSiCorresponde(
      datos.servicio,
      datos.ancho,
      datos.largo,
      datos.clienteId,
      datos.aplicaPromocion ?? false,
    );
    const costoDiseno = datos.costoDiseno ?? 0;
    const valoresPrecio = this.calcularValoresPrecio(
      datos.servicio,
      datos.ancho,
      datos.largo,
      precioCalculado,
      null,
      costoDiseno,
    );
    const resultado = await this.database.db
      .insert(pedidos)
      .values({
        clienteId: datos.clienteId,
        estado: 'REVISION',
        prioridad: datos.prioridad ?? 0,
        servicio: datos.servicio,
        aplicaPromocion: datos.aplicaPromocion ?? false,
        ancho: datos.ancho,
        largo: datos.largo,
        precioCalculado,
        precioEspecial: null,
        aporteDesarrollador: valoresPrecio.aporteDesarrollador,
        valorCobrar: valoresPrecio.valorCobrar,
        costoDiseno,
        contraer: datos.contraer ?? null,
        velocidad: datos.velocidad ?? null,
        obturacion: datos.obturacion ?? null,
        observaciones: datos.observaciones ?? null,
        fechaEntrega: datos.fechaEntrega ? new Date(datos.fechaEntrega) : null,
      })
      .returning();
    const pedidoCreado = resultado[0];
    const pedidoFormateado = await this.buscarPorId(pedidoCreado.id);
    this.pedidosGateway.emitirPedidoActualizado(pedidoFormateado);
    return pedidoFormateado;
  }
  async actualizar(id: number, datos: ActualizarPedidoDto) {
    const pedidoActual = await this.buscarPorId(id);
    if (!pedidoActual) {
      throw new NotFoundException('Pedido no encontrado');
    }
    const servicioNuevo = datos.servicio ?? pedidoActual.servicio;
    const anchoNuevo = datos.ancho ?? pedidoActual.ancho;
    const largoNuevo =
      datos.largo !== undefined ? datos.largo : pedidoActual.largo;
    const aplicaPromocionNuevo =
      datos.aplicaPromocion ?? pedidoActual.aplicaPromocion;
    const costoDisenoNuevo =
      datos.costoDiseno !== undefined
        ? datos.costoDiseno
        : pedidoActual.costoDiseno;
    const cambioCliente =
      datos.clienteId !== undefined &&
      datos.clienteId !== pedidoActual.cliente?.id;
    const debeRecalcularPrecio =
      cambioCliente ||
      servicioNuevo !== pedidoActual.servicio ||
      anchoNuevo !== pedidoActual.ancho ||
      largoNuevo !== pedidoActual.largo ||
      aplicaPromocionNuevo !== pedidoActual.aplicaPromocion;
    let precioCalculado = pedidoActual.precioCalculado;
    let aporteDesarrollador = pedidoActual.aporteDesarrollador ?? 0;
    let valorCobrar = pedidoActual.valorCobrar;
    /* * Si cambia servicio, ancho o largo: * se recalcula el precio de impresión. */ if (
      debeRecalcularPrecio &&
      largoNuevo !== null
    ) {
      precioCalculado = await this.calcularPrecioSiCorresponde(
        servicioNuevo,
        anchoNuevo,
        largoNuevo,
        datos.clienteId ?? pedidoActual.cliente?.id,
        aplicaPromocionNuevo,
      );
      const valoresPrecio = this.calcularValoresPrecio(
        servicioNuevo,
        anchoNuevo,
        largoNuevo,
        precioCalculado,
        pedidoActual.precioEspecial,
        costoDisenoNuevo,
      );
      aporteDesarrollador = valoresPrecio.aporteDesarrollador;
      valorCobrar = valoresPrecio.valorCobrar;
    }
    /* * Si solamente cambia costoDiseno, * también debemos recalcular valorCobrar. * * El aporte del desarrollador NO cambia * por el costo del diseño. */ if (
      datos.costoDiseno !== undefined &&
      !debeRecalcularPrecio
    ) {
      const valoresPrecio = this.calcularValoresPrecio(
        servicioNuevo,
        anchoNuevo,
        largoNuevo ?? 0,
        precioCalculado,
        pedidoActual.precioEspecial,
        costoDisenoNuevo,
      );
      aporteDesarrollador = valoresPrecio.aporteDesarrollador;
      valorCobrar = valoresPrecio.valorCobrar;
    }
    /* * El estado NO se modifica aquí. * * Todo cambio de estado debe pasar por * cambiarEstado() para garantizar que * quede registrado en el historial. */ await this.database.db
      .update(pedidos)
      .set({
        ...(datos.clienteId !== undefined && { clienteId: datos.clienteId }),
        ...(datos.servicio !== undefined && { servicio: datos.servicio }),
        ...(datos.ancho !== undefined && { ancho: datos.ancho }),
        ...(datos.largo !== undefined && { largo: datos.largo }),
        ...(datos.aplicaPromocion !== undefined && {
          aplicaPromocion: aplicaPromocionNuevo,
        }),
        ...(debeRecalcularPrecio && {
          precioCalculado,
          aporteDesarrollador,
          valorCobrar,
        }),
        ...(datos.costoDiseno !== undefined && {
          costoDiseno: costoDisenoNuevo,
          /* * Si solo cambió costoDiseno, * necesitamos guardar el nuevo valorCobrar. */ ...(!debeRecalcularPrecio && {
            aporteDesarrollador,
            valorCobrar,
          }),
        }),
        ...(datos.contraer !== undefined && { contraer: datos.contraer }),
        ...(datos.velocidad !== undefined && { velocidad: datos.velocidad }),
        ...(datos.obturacion !== undefined && { obturacion: datos.obturacion }),
        ...(datos.observaciones !== undefined && {
          observaciones: datos.observaciones,
        }),
        ...(datos.prioridad !== undefined && { prioridad: datos.prioridad }),
        ...(datos.fechaEntrega !== undefined && {
          fechaEntrega: datos.fechaEntrega
            ? new Date(datos.fechaEntrega)
            : null,
        }),
        updatedAt: new Date(),
      })
      .where(eq(pedidos.id, id));
    const pedidoActualizado = await this.buscarPorId(id);
    this.pedidosGateway.emitirPedidoActualizado(pedidoActualizado);
    this.pedidosGateway.emitirFinanzasActualizadas();
    return pedidoActualizado;
  }
  async cambiarEstado(
    id: number,
    nuevoEstado: EstadoPedido,
    usuarioId: number,
  ) {
    const pedidoActual = await this.database.db
      .select({
        estado: pedidos.estado,
      })
      .from(pedidos)
      .where(eq(pedidos.id, id))
      .limit(1)
      .get();
    if (!pedidoActual) {
      throw new NotFoundException('Pedido no encontrado');
    }
    this.validarEstado(nuevoEstado);
    const estadoActual = pedidoActual.estado as EstadoPedido;
    if (estadoActual === nuevoEstado) {
      throw new BadRequestException(
        `El pedido ya se encuentra en ${nuevoEstado}`,
      );
    }
    const estadosPermitidos = this.obtenerEstadosPermitidos(estadoActual);
    if (!estadosPermitidos.includes(nuevoEstado)) {
      throw new BadRequestException(
        `No se puede cambiar el pedido de ${estadoActual} a ${nuevoEstado}`,
      );
    }
    await this.database.db
      .update(pedidos)
      .set({ estado: nuevoEstado, updatedAt: new Date() })
      .where(eq(pedidos.id, id));
    await this.database.db.insert(historialPedidos).values({
      pedidoId: id,
      usuarioId,
      estadoAnterior: estadoActual,
      estadoNuevo: nuevoEstado,
    });
    const pedidoActualizado = await this.buscarPorId(id);
    this.pedidosGateway.emitirPedidoActualizado(pedidoActualizado);
    this.pedidosGateway.emitirFinanzasActualizadas();
    return pedidoActualizado;
  }
  async cambiarPrecioEspecial(
    id: number,
    precioEspecial: number | null,
    usuarioId: number,
  ) {
    const pedido = await this.buscarPorId(id);
    if (!pedido) {
      throw new NotFoundException('Pedido no encontrado');
    }
    const costoDiseno = pedido.costoDiseno ?? 0;
    let aporteDesarrollador = 0;
    let valorCobrar: number | null = null;
    /* * Si existe precio especial: * * aporteDesarrollador = $0.05 * * El precio especial corresponde únicamente * a la impresión. * * El costo del diseño se suma aparte. */ if (
      precioEspecial !== null
    ) {
      aporteDesarrollador = 0.05;
      valorCobrar = this.redondear(precioEspecial + costoDiseno);
    } else if (pedido.largo !== null) {
      /* * Si se elimina el precio especial, * volvemos al precio normal. */ const valoresPrecio =
        this.calcularValoresPrecio(
          pedido.servicio,
          pedido.ancho,
          pedido.largo,
          pedido.precioCalculado,
          null,
          costoDiseno,
        );
      aporteDesarrollador = valoresPrecio.aporteDesarrollador;
      valorCobrar = valoresPrecio.valorCobrar;
    } else {
      valorCobrar = costoDiseno;
    }
    await this.database.db
      .update(pedidos)
      .set({
        precioEspecial,
        aporteDesarrollador,
        valorCobrar,
        precioEspecialUsuarioId: precioEspecial !== null ? usuarioId : null,
        precioEspecialFecha: precioEspecial !== null ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(pedidos.id, id));
    const pedidoActualizado = await this.buscarPorId(id);
    this.pedidosGateway.emitirPedidoActualizado(pedidoActualizado);
    this.pedidosGateway.emitirFinanzasActualizadas();
    return pedidoActualizado;
  }
  async obtenerHistorial(id: number) {
    return this.database.db
      .select({
        id: historialPedidos.id,
        estadoAnterior: historialPedidos.estadoAnterior,
        estadoNuevo: historialPedidos.estadoNuevo,
        estadoPagoAnterior: historialPedidos.estadoPagoAnterior,
        estadoPagoNuevo: historialPedidos.estadoPagoNuevo,
        fecha: historialPedidos.createdAt,
        usuario: usuarios.username,
      })
      .from(historialPedidos)
      .leftJoin(usuarios, eq(historialPedidos.usuarioId, usuarios.id))
      .where(eq(historialPedidos.pedidoId, id))
      .orderBy(desc(historialPedidos.createdAt), desc(historialPedidos.id));
  }
  async eliminar(id: number) {
    const resultado = await this.database.db.transaction(async (tx) => {
      const pagosRegistrados = await tx
        .select({ id: pagosPedidos.id })
        .from(pagosPedidos)
        .where(eq(pagosPedidos.pedidoId, id))
        .limit(1)
        .all();

      if (pagosRegistrados.length > 0) {
        throw new BadRequestException(
          'No se puede eliminar un pedido que tiene pagos registrados',
        );
      }

      await tx
        .delete(historialPedidos)
        .where(eq(historialPedidos.pedidoId, id))
        .run();

      return tx.delete(pedidos).where(eq(pedidos.id, id)).returning().all();
    });

    if (!resultado[0]) {
      throw new NotFoundException('Pedido no encontrado');
    }
    this.pedidosGateway.emitirPedidoActualizado({
      id,
      eliminado: true,
      clienteId: resultado[0].clienteId,
    });
    this.pedidosGateway.emitirFinanzasActualizadas();
    return resultado[0];
  }
  private async obtenerMetodosPagoPorPedido(pedidoIds: number[]) {
    if (pedidoIds.length === 0) return new Map<number, string[]>();

    const resultados = await this.database.db
      .select({
        pedidoId: pagosPedidos.pedidoId,
        metodosPago: sql<string>`group_concat(DISTINCT ${pagos.metodoPago})`,
      })
      .from(pagosPedidos)
      .innerJoin(pagos, eq(pagosPedidos.pagoId, pagos.id))
      .where(inArray(pagosPedidos.pedidoId, pedidoIds))
      .groupBy(pagosPedidos.pedidoId);

    return new Map(
      resultados.map(({ pedidoId, metodosPago }) => [
        pedidoId,
        metodosPago
          ? metodosPago
              .split(',')
              .filter(
                (metodo): metodo is 'Efectivo' | 'Transferencia' =>
                  metodo === 'Efectivo' || metodo === 'Transferencia',
              )
          : [],
      ]),
    );
  }

  private async obtenerMontoAbonadoPorPedido(
    pedidoIds: number[],
  ): Promise<Map<number, number>> {
    if (pedidoIds.length === 0) return new Map();

    const resultados = await this.database.db
      .select({
        pedidoId: pagosPedidos.pedidoId,
        montoAbonado: sql<number>`COALESCE(SUM(${pagosPedidos.monto}), 0)`,
      })
      .from(pagosPedidos)
      .where(inArray(pagosPedidos.pedidoId, pedidoIds))
      .groupBy(pagosPedidos.pedidoId)
      .all();

    return new Map(
      resultados.map(({ pedidoId, montoAbonado }) => [
        pedidoId,
        Number(montoAbonado),
      ]),
    );
  }

  private condicionEstado(estado: FiltrosPaginaPedidos['estado']): SQL {
    if (estado === 'TODOS') {
      return inArray(pedidos.estado, [...ESTADOS_LISTA]);
    }
    if (estado === 'ENTREGADO') {
      const { inicio, fin } = obtenerIntervaloHoyGuayaquil();
      return and(
        eq(pedidos.estado, estado),
        gte(pedidos.updatedAt, inicio),
        lt(pedidos.updatedAt, fin),
      )!;
    }
    return eq(pedidos.estado, estado);
  }

  private condicionServicio(
    servicio: FiltrosPaginaPedidos['servicio'],
  ): SQL | undefined {
    if (servicio === 'UV') return eq(pedidos.servicio, 'UV');
    if (servicio === 'TEXTIL_31') {
      return and(eq(pedidos.servicio, 'TEXTIL'), eq(pedidos.ancho, 31))!;
    }
    if (servicio === 'TEXTIL_58') {
      return and(eq(pedidos.servicio, 'TEXTIL'), eq(pedidos.ancho, 58))!;
    }
    return undefined;
  }

  private condicionArea(usuario: UsuarioPedido): SQL | undefined {
    if (usuario.rol !== 'EMPLEADO') return undefined;
    if (usuario.area === 'UV') return eq(pedidos.servicio, 'UV');
    if (usuario.area === 'TEXTIL31') {
      return and(eq(pedidos.servicio, 'TEXTIL'), eq(pedidos.ancho, 31))!;
    }
    if (usuario.area === 'TEXTIL58') {
      return and(eq(pedidos.servicio, 'TEXTIL'), eq(pedidos.ancho, 58))!;
    }
    return sql`0 = 1`;
  }

  private codificarCursor(pedido: {
    createdAt: Date;
    prioridad: number;
    id: number;
  }) {
    const cursor: CursorPedidos = {
      createdAt: pedido.createdAt.toISOString(),
      prioridad: pedido.prioridad,
      id: pedido.id,
    };
    return Buffer.from(JSON.stringify(cursor)).toString('base64url');
  }

  private decodificarCursor(valor: string): CursorPedidos {
    try {
      const cursor = JSON.parse(
        Buffer.from(valor, 'base64url').toString('utf8'),
      ) as Partial<CursorPedidos>;
      if (
        typeof cursor.createdAt !== 'string' ||
        !Number.isFinite(Date.parse(cursor.createdAt)) ||
        !Number.isSafeInteger(cursor.prioridad) ||
        !Number.isSafeInteger(cursor.id) ||
        cursor.id! <= 0
      ) {
        throw new Error('Cursor inválido');
      }
      return cursor as CursorPedidos;
    } catch {
      throw new BadRequestException('El cursor de pedidos no es válido.');
    }
  }

  private formatearPedido(pedido: PedidoConsulta, metodosPago: string[] = []) {
    return {
      id: pedido.id,
      cliente: pedido.clienteId
        ? {
            id: pedido.clienteId,
            nombre: pedido.clienteNombre,
            telefono: pedido.clienteTelefono,
            tarifaEspecial: pedido.clienteTarifaEspecial ?? false,
          }
        : null,
      estado: pedido.estado,
      estadoPago: pedido.estadoPago,
      metodosPago,
      prioridad: pedido.prioridad,
      servicio: pedido.servicio,
      aplicaPromocion: pedido.aplicaPromocion,
      ancho: pedido.ancho,
      largo: pedido.largo,
      precioCalculado: pedido.precioCalculado,
      precioEspecial: pedido.precioEspecial,
      costoDiseno: pedido.costoDiseno,
      aporteDesarrollador: pedido.aporteDesarrollador,
      valorCobrar: pedido.valorCobrar,
      /* * Se mantiene temporalmente por compatibilidad. * * La lógica nueva debe utilizar valorCobrar. */ precioFinal:
        pedido.precioEspecial ?? pedido.precioCalculado,
      precioEspecialUsuarioId: pedido.precioEspecialUsuarioId,
      precioEspecialFecha: pedido.precioEspecialFecha,
      contraer: pedido.contraer,
      velocidad: pedido.velocidad,
      obturacion: pedido.obturacion,
      observaciones: pedido.observaciones,
      fechaEntrega: pedido.fechaEntrega,
      createdAt: pedido.createdAt,
      updatedAt: pedido.updatedAt,
      /* * Si todavía no existe historial, * el pedido acaba de ser creado en REVISION, * por lo que usamos createdAt como referencia. */ fechaUltimoCambioEstado:
        pedido.fechaUltimoCambioEstado ?? pedido.createdAt,
    };
  }
  private calcularValoresPrecio(
    servicio: string,
    ancho: number,
    largoCm: number,
    precioCalculado: number | null,
    precioEspecial: number | null,
    costoDiseno: number = 0,
  ) {
    return this.preciosService.calcularCotizacionDesdePrecio(
      precioCalculado,
      precioEspecial,
      costoDiseno,
    );
  }
  private redondear(valor: number): number {
    return Math.round((valor + Number.EPSILON) * 100) / 100;
  }
  private async calcularPrecioSiCorresponde(
    servicio: string,
    ancho: number,
    largoCm: number | null | undefined,
    clienteId?: number,
    aplicaPromocion = false,
  ): Promise<number | null> {
    if (largoCm === null || largoCm === undefined) {
      return null;
    }
    return await this.preciosService.calcularPrecio(
      servicio as 'TEXTIL' | 'UV',
      ancho,
      largoCm,
      clienteId,
      aplicaPromocion,
    );
  }
  private validarEstado(estado: string): void {
    if (!ESTADOS_PEDIDO.includes(estado as EstadoPedido)) {
      throw new BadRequestException(`Estado de pedido no válido: ${estado}`);
    }
  }
  private obtenerEstadosPermitidos(estado: EstadoPedido): EstadoPedido[] {
    const flujo: Record<EstadoPedido, EstadoPedido[]> = {
      REVISION: ['IMPRIMIENDO', 'CANCELADO'],
      IMPRIMIENDO: ['REVISION', 'LISTO', 'CANCELADO'],
      LISTO: ['IMPRIMIENDO', 'ENTREGADO', 'CANCELADO'],
      ENTREGADO: ['LISTO'],
      CANCELADO: [],
    };
    return flujo[estado];
  }
  async obtenerHistorialGeneral() {
    const historial = await this.database.db
      .select({
        id: historialPedidos.id,
        pedidoId: historialPedidos.pedidoId,
        estadoAnterior: historialPedidos.estadoAnterior,
        estado: historialPedidos.estadoNuevo,
        estadoPago: pedidos.estadoPago,
        fecha: historialPedidos.createdAt,
        clienteId: clientes.id,
        clienteNombre: clientes.nombre,
        clienteTelefono: clientes.telefono,
        servicio: pedidos.servicio,
        ancho: pedidos.ancho,
        largo: pedidos.largo,
        precioCalculado: pedidos.precioCalculado,
        precioEspecial: pedidos.precioEspecial,
        costoDiseno: pedidos.costoDiseno,
        aporteDesarrollador: pedidos.aporteDesarrollador,
        valorCobrar: pedidos.valorCobrar,
        prioridad: pedidos.prioridad,
      })
      .from(historialPedidos)
      .innerJoin(pedidos, eq(historialPedidos.pedidoId, pedidos.id))
      .leftJoin(clientes, eq(pedidos.clienteId, clientes.id))
      .where(
        or(
          eq(historialPedidos.estadoNuevo, 'ENTREGADO'),
          eq(historialPedidos.estadoNuevo, 'CANCELADO'),
        ),
      )
      .orderBy(desc(historialPedidos.createdAt), desc(historialPedidos.id));
    const metodosPagoPorPedido = await this.obtenerMetodosPagoPorPedido(
      historial.map((item) => item.pedidoId),
    );
    /* * Un pedido solo puede aparecer una vez. * * Como los registros están ordenados del * más reciente al más antiguo, conservamos * únicamente el primero. */ const pedidosProcesados =
      new Set<number>();
    return historial
      .filter((item) => {
        if (pedidosProcesados.has(item.pedidoId)) {
          return false;
        }
        pedidosProcesados.add(item.pedidoId);
        return true;
      })
      .map((item) => ({
        id: item.id,
        pedidoId: item.pedidoId,
        estadoAnterior: item.estadoAnterior,
        estado: item.estado,
        estadoPago: item.estadoPago,
        metodosPago: metodosPagoPorPedido.get(item.pedidoId) ?? [],
        fecha: item.fecha,
        cliente: item.clienteId
          ? {
              id: item.clienteId,
              nombre: item.clienteNombre,
              telefono: item.clienteTelefono,
            }
          : null,
        servicio: item.servicio,
        ancho: item.ancho,
        largo: item.largo,
        precioCalculado: item.precioCalculado,
        precioEspecial: item.precioEspecial,
        costoDiseno: item.costoDiseno,
        aporteDesarrollador: item.aporteDesarrollador,
        valorCobrar: item.valorCobrar,
        /* * Se mantiene temporalmente * por compatibilidad. */ precioFinal:
          item.precioEspecial ?? item.precioCalculado,
        prioridad: item.prioridad,
      }));
  }
}
