import { Test, TestingModule } from '@nestjs/testing';
import { PedidosController } from './pedidos.controller';
import { NotasVentaService } from './notas-venta.service';
import { PedidoReferenciaService } from './pedido-referencia.service';
import { PedidosService } from './pedidos.service';
import { BadRequestException } from '@nestjs/common';

jest.mock('../auth/jwt-auth/jwt-auth.guard', () => ({
  JwtAuthGuard: class JwtAuthGuard {},
}));
jest.mock('./pedidos.service', () => ({
  PedidosService: class PedidosService {},
  TAMANO_MAXIMO_PAGINA: 100,
}));
jest.mock('./pedido-referencia.service', () => ({
  PedidoReferenciaService: class PedidoReferenciaService {},
}));
jest.mock('./notas-venta.service', () => ({
  NotasVentaService: class NotasVentaService {},
}));

describe('PedidosController', () => {
  let controller: PedidosController;
  const pedidosService = {
    obtenerPagina: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PedidosController],
      providers: [
        { provide: PedidosService, useValue: pedidosService },
        { provide: PedidoReferenciaService, useValue: {} },
        { provide: NotasVentaService, useValue: {} },
      ],
    }).compile();

    controller = module.get<PedidosController>(PedidosController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('uses the default filters and page size for the first page', async () => {
    const user = {
      id: 1,
      username: 'admin',
      rol: 'ADMIN',
      area: null,
    };

    await controller.obtenerPagina({
      user,
    } as Parameters<PedidosController['obtenerPagina']>[0]);

    expect(pedidosService.obtenerPagina).toHaveBeenCalledWith(
      {
        estado: 'TODOS',
        servicio: 'TODOS',
        busqueda: '',
        cursor: undefined,
        limite: 50,
      },
      user,
    );
  });

  it('caps page size and rejects unsupported filters', async () => {
    const request = {
      user: {
        id: 1,
        username: 'admin',
        rol: 'ADMIN',
        area: null,
      },
    } as Parameters<PedidosController['obtenerPagina']>[0];

    await controller.obtenerPagina(
      request,
      'LISTO',
      'UV',
      'ana',
      'cursor',
      '500',
    );
    expect(pedidosService.obtenerPagina).toHaveBeenCalledWith(
      {
        estado: 'LISTO',
        servicio: 'UV',
        busqueda: 'ana',
        cursor: 'cursor',
        limite: 100,
      },
      request.user,
    );

    await expect(
      controller.obtenerPagina(request, 'CANCELADO'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
