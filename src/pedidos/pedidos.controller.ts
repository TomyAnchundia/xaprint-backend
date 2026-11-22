import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';

import { JwtAuthGuard } from '../auth/jwt-auth/jwt-auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';

import { ActualizarPedidoDto } from './dto/actualizar-pedido.dto';
import { CambiarEstadoPedidoDto } from './dto/cambiar-estado-pedido.dto';
import { CambiarPrecioEspecialDto } from './dto/cambiar-precio-especial.dto';
import { CrearPedidoDto } from './dto/crear-pedido.dto';
import { CrearNotaVentaDto } from './dto/crear-nota-venta.dto';
import { NotasVentaService } from './notas-venta.service';
import { PedidoReferenciaService } from './pedido-referencia.service';
import type { ImagenReferenciaSubida } from './pedido-referencia.service';
import {
  TAMANO_MAXIMO_PAGINA,
  PedidosService,
  type EstadoPedido,
  type FiltrosPaginaPedidos,
} from './pedidos.service';

const TAMANO_MAXIMO_REFERENCIA = 5 * 1024 * 1024;
const TIPOS_IMAGEN_REFERENCIA = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

interface RequestConUsuario extends Request {
  user: {
    id: number;
    username: string;
    rol: string;
    area: string | null;
  };
}

@Controller('pedidos')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PedidosController {
  constructor(
    private readonly pedidosService: PedidosService,
    private readonly pedidoReferenciaService: PedidoReferenciaService,
    private readonly notasVentaService: NotasVentaService,
  ) {}

  @Get()
  async obtenerTodos(@Req() request: RequestConUsuario) {
    return this.pedidosService.obtenerTodos(request.user);
  }

  @Get('pagina')
  async obtenerPagina(
    @Req() request: RequestConUsuario,
    @Query('estado') estadoParam?: string,
    @Query('servicio') servicioParam?: string,
    @Query('busqueda') busquedaParam?: string,
    @Query('cursor') cursor?: string,
    @Query('limite') limiteParam?: string,
  ) {
    const estadosPermitidos = [
      'TODOS',
      'REVISION',
      'IMPRIMIENDO',
      'LISTO',
      'ENTREGADO',
    ] as const;
    const serviciosPermitidos = [
      'TODOS',
      'UV',
      'TEXTIL_31',
      'TEXTIL_58',
    ] as const;
    const estado = estadoParam ?? 'TODOS';
    const servicio = servicioParam ?? 'TODOS';
    const limite = Number(limiteParam ?? '50');

    if (
      !estadosPermitidos.includes(estado as (typeof estadosPermitidos)[number])
    ) {
      throw new BadRequestException('El filtro de estado no es válido.');
    }
    if (
      !serviciosPermitidos.includes(
        servicio as (typeof serviciosPermitidos)[number],
      )
    ) {
      throw new BadRequestException('El filtro de servicio no es válido.');
    }
    if (!Number.isSafeInteger(limite) || limite < 1) {
      throw new BadRequestException('El límite de pedidos no es válido.');
    }
    if ((busquedaParam?.length ?? 0) > 100) {
      throw new BadRequestException(
        'La búsqueda no puede superar 100 caracteres.',
      );
    }

    const filtros: FiltrosPaginaPedidos = {
      estado: estado as FiltrosPaginaPedidos['estado'],
      servicio: servicio as FiltrosPaginaPedidos['servicio'],
      busqueda: busquedaParam ?? '',
      cursor,
      limite: Math.min(limite, TAMANO_MAXIMO_PAGINA),
    };
    return this.pedidosService.obtenerPagina(filtros, request.user);
  }

  @Get('estadisticas')
  obtenerEstadisticas(@Req() request: RequestConUsuario) {
    return this.pedidosService.obtenerEstadisticasHoy(request.user);
  }

  @Get('pendientes-nota-venta')
  @Roles('ADMIN', 'DISENADOR', 'DISEÑADOR')
  obtenerPendientesNotaVenta(@Req() request: RequestConUsuario) {
    return this.pedidosService.obtenerPedidosPendientesNotaVenta(request.user);
  }

  @Get('historial')
  async obtenerHistorialGeneral(@Req() request: RequestConUsuario) {
    const historial = await this.pedidosService.obtenerHistorialGeneral();
    return historial.filter((item) => this.puedeAcceder(item, request.user));
  }

  @Get('notas-venta')
  @Roles('ADMIN', 'DISENADOR', 'DISEÑADOR')
  async obtenerNotasVenta(
    @Query('cursor') cursor?: string,
    @Query('nombre') nombre?: string,
  ) {
    const cursorNumerico = cursor === undefined ? undefined : Number(cursor);
    return this.notasVentaService.obtenerPagina(cursorNumerico, nombre);
  }

  @Get('notas-venta/:id')
  @Roles('ADMIN', 'DISENADOR', 'DISEÑADOR')
  async obtenerNotaVenta(@Param('id', ParseIntPipe) id: number) {
    return this.notasVentaService.obtenerPorId(id);
  }

  @Post('nota-venta')
  async emitirNotaVenta(
    @Body() datos: CrearNotaVentaDto,
    @Req() request: RequestConUsuario,
  ) {
    for (const pedidoId of datos.pedidoIds) {
      await this.obtenerPedidoPermitido(pedidoId, request.user);
    }

    return this.notasVentaService.emitir(datos.pedidoIds, datos.idempotencyKey);
  }

  @Post('nota-venta-no-pagados')
  async emitirNotaVentaNoPagados(
    @Body() datos: CrearNotaVentaDto,
    @Req() request: RequestConUsuario,
  ) {
    for (const pedidoId of datos.pedidoIds) {
      await this.obtenerPedidoPermitido(pedidoId, request.user);
    }

    return this.notasVentaService.emitirNoPagados(
      datos.pedidoIds,
      datos.idempotencyKey,
    );
  }

  @Get(':id')
  async obtenerPorId(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: RequestConUsuario,
  ) {
    const pedido = await this.pedidosService.buscarPorId(id);

    if (!pedido || !this.puedeAcceder(pedido, request.user)) {
      throw new NotFoundException('Pedido no encontrado');
    }

    return pedido;
  }

  @Get(':id/historial')
  async obtenerHistorial(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: RequestConUsuario,
  ) {
    const pedido = await this.pedidosService.buscarPorId(id);
    if (!pedido || !this.puedeAcceder(pedido, request.user)) {
      throw new NotFoundException('Pedido no encontrado');
    }

    return this.pedidosService.obtenerHistorial(id);
  }

  @Get(':id/referencia')
  @Header('Cache-Control', 'private, no-store')
  async obtenerReferencia(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: RequestConUsuario,
  ) {
    const pedido = await this.obtenerPedidoPermitido(id, request.user);
    return this.pedidoReferenciaService.obtenerUrlReferencia(pedido);
  }

  @Post(':id/referencia')
  @Roles('ADMIN', 'DISENADOR', 'DISEÑADOR')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: TAMANO_MAXIMO_REFERENCIA },
    }),
  )
  async subirReferencia(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile()
    archivo: ImagenReferenciaSubida | undefined,
    @Req() request: RequestConUsuario,
  ) {
    const pedido = await this.obtenerPedidoPermitido(id, request.user);
    if (!archivo) {
      throw new BadRequestException('Selecciona una imagen de referencia.');
    }
    this.validarImagenReferencia(archivo);
    return this.pedidoReferenciaService.subirReferencia(pedido, archivo);
  }

  @Post()
  @Roles('ADMIN', 'DISENADOR', 'DISEÑADOR')
  async crear(
    @Body() datos: CrearPedidoDto,
    @Req() request: RequestConUsuario,
  ) {
    this.exigirAccesoArea(datos, request.user);
    return this.pedidosService.crear(datos);
  }

  @Patch(':id')
  @Roles('ADMIN', 'DISENADOR', 'DISEÑADOR')
  async actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() datos: ActualizarPedidoDto,
    @Req() request: RequestConUsuario,
  ) {
    const pedido = await this.obtenerPedidoPermitido(id, request.user);
    this.exigirAccesoArea(
      {
        servicio: datos.servicio ?? pedido.servicio,
        ancho: datos.ancho ?? pedido.ancho,
      },
      request.user,
    );
    return this.pedidosService.actualizar(id, datos);
  }

  @Patch(':id/estado')
  async cambiarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body() datos: CambiarEstadoPedidoDto,
    @Req() request: RequestConUsuario,
  ) {
    await this.obtenerPedidoPermitido(id, request.user);
    if (datos.estado === 'CANCELADO' && request.user.rol === 'EMPLEADO') {
      throw new ForbiddenException('No tienes permiso para cancelar pedidos');
    }
    const pedidoActualizado = await this.pedidosService.cambiarEstado(
      id,
      datos.estado as EstadoPedido,
      request.user.id,
    );
    if (!pedidoActualizado) {
      throw new NotFoundException('Pedido no encontrado');
    }
    if (
      pedidoActualizado.estado === 'ENTREGADO' ||
      pedidoActualizado.estado === 'CANCELADO'
    ) {
      await this.pedidoReferenciaService.eliminarReferencia(pedidoActualizado);
    }
    return pedidoActualizado;
  }

  @Delete(':id')
  @Roles('ADMIN')
  async eliminar(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: RequestConUsuario,
  ) {
    const pedido = await this.obtenerPedidoPermitido(id, request.user);
    const resultado = await this.pedidosService.eliminar(id);
    await this.pedidoReferenciaService.eliminarReferencia(pedido);
    return resultado;
  }

  @Patch(':id/precio-especial')
  @Roles('ADMIN', 'DISENADOR', 'DISEÑADOR')
  async cambiarPrecioEspecial(
    @Param('id', ParseIntPipe) id: number,
    @Body() datos: CambiarPrecioEspecialDto,
    @Req() request: RequestConUsuario,
  ) {
    await this.obtenerPedidoPermitido(id, request.user);
    return this.pedidosService.cambiarPrecioEspecial(
      id,
      datos.precioEspecial,
      request.user.id,
    );
  }

  private async obtenerPedidoPermitido(
    id: number,
    usuario: RequestConUsuario['user'],
  ) {
    const pedido = await this.pedidosService.buscarPorId(id);
    if (!pedido || !this.puedeAcceder(pedido, usuario)) {
      throw new NotFoundException('Pedido no encontrado');
    }
    return pedido;
  }

  private exigirAccesoArea(
    pedido: { servicio: string; ancho: number },
    usuario: RequestConUsuario['user'],
  ) {
    if (!this.puedeAcceder(pedido, usuario)) {
      throw new ForbiddenException('No tienes acceso al área de este pedido');
    }
  }

  private puedeAcceder(
    pedido: { servicio: string; ancho: number },
    usuario: RequestConUsuario['user'],
  ) {
    if (usuario.rol !== 'EMPLEADO') return true;
    if (!usuario.area) return false;
    if (usuario.area === 'UV') return pedido.servicio === 'UV';

    return (
      pedido.servicio === 'TEXTIL' &&
      pedido.ancho === (usuario.area === 'TEXTIL31' ? 31 : 58)
    );
  }

  private validarImagenReferencia(
    archivo: ImagenReferenciaSubida,
  ): asserts archivo is ImagenReferenciaSubida {
    if (
      archivo.size > TAMANO_MAXIMO_REFERENCIA ||
      !TIPOS_IMAGEN_REFERENCIA.has(archivo.mimetype)
    ) {
      throw new BadRequestException(
        'La imagen debe ser JPG, PNG o WebP y no superar 5 MB.',
      );
    }

    const bytes = archivo.buffer;
    const esJpeg =
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff;
    const esPng =
      bytes.length >= 8 &&
      bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const esWebp =
      bytes.length >= 12 &&
      bytes.toString('ascii', 0, 4) === 'RIFF' &&
      bytes.toString('ascii', 8, 12) === 'WEBP';
    const tipoValido =
      (archivo.mimetype === 'image/jpeg' && esJpeg) ||
      (archivo.mimetype === 'image/png' && esPng) ||
      (archivo.mimetype === 'image/webp' && esWebp);

    if (!tipoValido) {
      throw new BadRequestException(
        'El contenido del archivo no coincide con una imagen JPG, PNG o WebP válida.',
      );
    }
  }
}
