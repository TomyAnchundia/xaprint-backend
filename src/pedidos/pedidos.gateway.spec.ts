import type { JwtService } from '@nestjs/jwt';
import { PedidosGateway } from './pedidos.gateway';

jest.mock('@nestjs/jwt', () => ({
  JwtService: class JwtService {},
}));

describe('PedidosGateway transferencias', () => {
  let gateway: PedidosGateway;
  let obtenerSockets: jest.Mock;
  let emitirA: jest.Mock;
  let emitirEventoSala: jest.Mock;
  let emitirEventoGlobal: jest.Mock;
  let verificarToken: jest.Mock;
  type SocketTest = Parameters<PedidosGateway['invitarTransferencia']>[1];

  function crearSocket(id: string, usuario?: object, token?: string) {
    const emitir = jest.fn();
    return {
      socket: {
        id,
        data: usuario ? { usuario } : {},
        handshake: { auth: token ? { token } : {} },
        emit: emitir,
        disconnect: jest.fn(),
      } as unknown as SocketTest,
      emitir,
    };
  }

  beforeEach(() => {
    obtenerSockets = jest.fn().mockResolvedValue([]);
    emitirEventoSala = jest.fn();
    emitirA = jest.fn().mockReturnValue({ emit: emitirEventoSala });
    emitirEventoGlobal = jest.fn();

    verificarToken = jest.fn();
    const jwtService = {
      verifyAsync: verificarToken,
    } as unknown as JwtService;
    gateway = new PedidosGateway(jwtService);
    gateway.server = {
      fetchSockets: obtenerSockets,
      to: emitirA,
      emit: emitirEventoGlobal,
    } as unknown as typeof gateway.server;
  });

  it('envía el estado actual por área al conectarse un administrador', async () => {
    const admin = crearSocket('admin', undefined, 'token-admin');
    const empleadoUv = crearSocket('empleado-uv', {
      id: 2,
      username: 'uv',
      rol: 'EMPLEADO',
      area: 'UV',
    });
    const diseñador = crearSocket('diseno', {
      id: 3,
      username: 'diseno',
      rol: 'DISENADOR',
      area: null,
    });
    obtenerSockets.mockResolvedValue([
      admin.socket,
      empleadoUv.socket,
      diseñador.socket,
    ]);
    verificarToken.mockResolvedValue({
      sub: 1,
      username: 'admin',
      rol: 'ADMIN',
      area: null,
    });

    await gateway.handleConnection(admin.socket);

    expect(admin.emitir).toHaveBeenCalledWith('presencia:empleados', {
      areas: ['UV'],
    });
    expect(empleadoUv.emitir).not.toHaveBeenCalled();
    expect(diseñador.emitir).not.toHaveBeenCalled();
  });

  it('notifica a los administradores cuando un empleado entra y sale', async () => {
    const admin = crearSocket('admin', {
      id: 1,
      username: 'admin',
      rol: 'ADMIN',
      area: null,
    });
    const empleado = crearSocket('empleado-31', undefined, 'token-empleado');
    obtenerSockets.mockResolvedValue([admin.socket, empleado.socket]);
    verificarToken.mockResolvedValue({
      sub: 2,
      username: 'textil31',
      rol: 'EMPLEADO',
      area: 'TEXTIL31',
    });

    await gateway.handleConnection(empleado.socket);

    expect(admin.emitir).toHaveBeenLastCalledWith('presencia:empleados', {
      areas: ['TEXTIL31'],
    });

    obtenerSockets.mockResolvedValue([admin.socket]);
    await gateway.handleDisconnect(empleado.socket);

    expect(admin.emitir).toHaveBeenLastCalledWith('presencia:empleados', {
      areas: [],
    });
  });

  it('notifica inventario sin emitir cambios financieros', () => {
    gateway.emitirInventarioActualizado();

    expect(emitirEventoGlobal).toHaveBeenCalledTimes(1);
    expect(emitirEventoGlobal).toHaveBeenCalledWith('inventarioActualizado');
  });

  it('notifica los cambios de clientes con un evento separado', () => {
    gateway.emitirClientesActualizados();

    expect(emitirEventoGlobal).toHaveBeenCalledTimes(1);
    expect(emitirEventoGlobal).toHaveBeenCalledWith('clientesActualizados');
  });

  it('invita al área correcta y admite archivos mayores a 100 MB', async () => {
    const remitente = crearSocket('diseno', {
      id: 1,
      username: 'diseno',
      rol: 'DISENADOR',
      area: null,
    });
    const empleado31 = crearSocket('empleado-31', {
      id: 2,
      username: 'impresor31',
      rol: 'EMPLEADO',
      area: 'TEXTIL31',
    });
    const empleado58 = crearSocket('empleado-58', {
      id: 3,
      username: 'impresor58',
      rol: 'EMPLEADO',
      area: 'TEXTIL58',
    });
    obtenerSockets.mockResolvedValue([empleado31.socket, empleado58.socket]);

    const resultado = await gateway.invitarTransferencia(
      {
        area: 'TEXTIL31',
        archivos: [
          {
            id: 'archivo-1',
            nombreArchivo: 'arte.pdf',
            tamano: 150 * 1024 * 1024,
            tipo: 'application/pdf',
          },
          {
            id: 'archivo-2',
            nombreArchivo: 'referencia.png',
            tamano: 10,
            tipo: 'image/png',
          },
        ],
      },
      remitente.socket,
    );

    expect(resultado).toMatchObject({
      ok: true,
      destinatarios: [{ socketId: 'empleado-31', username: 'impresor31' }],
    });
    expect(empleado31.emitir).toHaveBeenCalledWith(
      'transferencia:solicitud',
      expect.objectContaining({
        area: 'TEXTIL31',
        remitente: 'diseno',
      }),
    );
    expect(empleado31.emitir).toHaveBeenCalledTimes(1);
    const primeraLlamada: unknown = empleado31.emitir.mock.calls[0];
    const solicitud: unknown = Reflect.get(primeraLlamada ?? {}, 1);
    expect(solicitud).toMatchObject({
      archivos: [
        { nombreArchivo: 'arte.pdf', tamano: 150 * 1024 * 1024 },
        { nombreArchivo: 'referencia.png', tamano: 10 },
      ],
    });
    expect(empleado58.emitir).not.toHaveBeenCalled();
  });

  it('impide que un empleado inicie transferencias', async () => {
    const empleado = crearSocket('empleado', {
      id: 2,
      username: 'impresor',
      rol: 'EMPLEADO',
      area: 'TEXTIL31',
    });

    const resultado = await gateway.invitarTransferencia(
      {
        area: 'TEXTIL31',
        archivos: [
          {
            id: 'archivo-1',
            nombreArchivo: 'arte.pdf',
            tamano: 0,
            tipo: 'application/pdf',
          },
        ],
      },
      empleado.socket,
    );

    expect(resultado).toEqual({
      ok: false,
      error: 'Solo diseño o administración puede enviar archivos.',
    });
  });

  it('rechaza un área de transferencia no disponible', async () => {
    const remitente = crearSocket('diseno', {
      id: 1,
      username: 'diseno',
      rol: 'DISENADOR',
      area: null,
    });

    const resultado = await gateway.invitarTransferencia(
      {
        area: 'TEXTIL',
        archivos: [
          {
            id: 'archivo-1',
            nombreArchivo: 'arte.pdf',
            tamano: 0,
            tipo: 'application/pdf',
          },
        ],
      },
      remitente.socket,
    );

    expect(resultado).toEqual({
      ok: false,
      error: 'El área o la lista de archivos no es válida.',
    });
    expect(obtenerSockets).not.toHaveBeenCalled();
  });

  it.each(['UV', 'TEXTIL58'] as const)(
    'envía la solicitud solo al área %s',
    async (area) => {
      const remitente = crearSocket('diseno', {
        id: 1,
        username: 'diseno',
        rol: 'DISENADOR',
        area: null,
      });
      const empleadoDestino = crearSocket(`empleado-${area}`, {
        id: 2,
        username: 'destino',
        rol: 'EMPLEADO',
        area,
      });
      const empleadoOtro = crearSocket('empleado-otro', {
        id: 3,
        username: 'otro',
        rol: 'EMPLEADO',
        area: area === 'UV' ? 'TEXTIL58' : 'UV',
      });
      obtenerSockets.mockResolvedValue([
        empleadoDestino.socket,
        empleadoOtro.socket,
      ]);

      const resultado = await gateway.invitarTransferencia(
        {
          area,
          archivos: [
            {
              id: 'archivo-1',
              nombreArchivo: 'arte.pdf',
              tamano: 0,
              tipo: 'application/pdf',
            },
          ],
        },
        remitente.socket,
      );

      expect(resultado).toMatchObject({
        ok: true,
        destinatarios: [{ socketId: `empleado-${area}`, username: 'destino' }],
      });
      expect(empleadoDestino.emitir).toHaveBeenCalledWith(
        'transferencia:solicitud',
        expect.objectContaining({ area }),
      );
      expect(empleadoOtro.emitir).not.toHaveBeenCalled();
    },
  );

  it('apila tres solicitudes simultáneas para un mismo empleado', async () => {
    const empleado = crearSocket('empleado-31', {
      id: 2,
      username: 'impresor31',
      rol: 'EMPLEADO',
      area: 'TEXTIL31',
    });
    obtenerSockets.mockResolvedValue([empleado.socket]);

    const invitaciones = await Promise.all(
      [1, 2, 3].map((numero) =>
        gateway.invitarTransferencia(
          {
            area: 'TEXTIL31',
            archivos: [
              {
                id: `archivo-${numero}`,
                nombreArchivo: `pedido-${numero}.pdf`,
                tamano: numero,
                tipo: 'application/pdf',
              },
            ],
          },
          crearSocket(`diseno-${numero}`, {
            id: numero,
            username: `diseno-${numero}`,
            rol: 'DISENADOR',
            area: null,
          }).socket,
        ),
      ),
    );

    expect(invitaciones.every((invitacion) => invitacion.ok)).toBe(true);
    expect(empleado.emitir).toHaveBeenCalledTimes(3);

    for (const invitacion of invitaciones) {
      if (!invitacion.ok) continue;
      expect(
        gateway.responderTransferencia(
          {
            transferenciaId: invitacion.transferenciaId,
            aceptada: true,
          },
          empleado.socket,
        ),
      ).toEqual({ ok: true });
    }
  });

  it('retransmite señalización P2P y confirma archivos sin almacenarlos', async () => {
    const remitente = crearSocket('diseno', {
      id: 1,
      username: 'diseno',
      rol: 'ADMIN',
      area: null,
    });
    const empleado = crearSocket('empleado-31', {
      id: 2,
      username: 'impresor31',
      rol: 'EMPLEADO',
      area: 'TEXTIL31',
    });
    obtenerSockets.mockResolvedValue([empleado.socket]);

    const invitacion = await gateway.invitarTransferencia(
      {
        area: 'TEXTIL31',
        archivos: [
          {
            id: 'archivo-1',
            nombreArchivo: 'arte.pdf',
            tamano: 3,
            tipo: 'application/pdf',
          },
        ],
      },
      remitente.socket,
    );
    if (!invitacion.ok) throw new Error(invitacion.error);

    expect(
      gateway.responderTransferencia(
        { transferenciaId: invitacion.transferenciaId, aceptada: true },
        empleado.socket,
      ),
    ).toEqual({ ok: true });

    expect(
      gateway.retransmitirSenal(
        {
          transferenciaId: invitacion.transferenciaId,
          destinatarioSocketId: 'empleado-31',
          tipo: 'oferta',
          valor: { type: 'offer', sdp: 'oferta-prueba' },
        },
        remitente.socket,
      ),
    ).toEqual({ ok: true });
    expect(emitirA).toHaveBeenLastCalledWith('empleado-31');
    expect(emitirEventoSala).toHaveBeenLastCalledWith(
      'transferencia:senal',
      expect.objectContaining({
        tipo: 'oferta',
        remitenteSocketId: 'diseno',
      }),
    );
    expect(
      gateway.retransmitirSenal(
        {
          transferenciaId: invitacion.transferenciaId,
          destinatarioSocketId: 'empleado-31',
          tipo: 'respuesta',
          valor: { type: 'answer', sdp: 'respuesta-prueba' },
        },
        empleado.socket,
      ),
    ).toEqual({ ok: true });

    expect(
      gateway.completarTransferencia(
        {
          transferenciaId: invitacion.transferenciaId,
          archivoId: 'archivo-1',
        },
        remitente.socket,
      ),
    ).toEqual({ ok: true });

    expect(
      gateway.confirmarArchivoRecibido(
        {
          transferenciaId: invitacion.transferenciaId,
          archivoId: 'archivo-1',
        },
        empleado.socket,
      ),
    ).toEqual({ ok: true });
    expect(emitirEventoSala).toHaveBeenLastCalledWith(
      'transferencia:estado-destinatario',
      expect.objectContaining({
        archivoId: 'archivo-1',
        username: 'impresor31',
        estado: 'recibido',
      }),
    );
  });

  it('rechaza señalización P2P desde sockets ajenos a la transferencia', async () => {
    const remitente = crearSocket('diseno', {
      id: 1,
      username: 'diseno',
      rol: 'ADMIN',
      area: null,
    });
    const empleado = crearSocket('empleado-31', {
      id: 2,
      username: 'impresor31',
      rol: 'EMPLEADO',
      area: 'TEXTIL31',
    });
    const intruso = crearSocket('intruso', {
      id: 3,
      username: 'intruso',
      rol: 'EMPLEADO',
      area: 'TEXTIL31',
    });
    obtenerSockets.mockResolvedValue([empleado.socket]);

    const invitacion = await gateway.invitarTransferencia(
      {
        area: 'TEXTIL31',
        archivos: [
          {
            id: 'archivo-1',
            nombreArchivo: 'arte.pdf',
            tamano: 3,
            tipo: 'application/pdf',
          },
        ],
      },
      remitente.socket,
    );
    if (!invitacion.ok) throw new Error(invitacion.error);
    gateway.responderTransferencia(
      { transferenciaId: invitacion.transferenciaId, aceptada: true },
      empleado.socket,
    );

    expect(
      gateway.retransmitirSenal(
        {
          transferenciaId: invitacion.transferenciaId,
          destinatarioSocketId: 'empleado-31',
          tipo: 'oferta',
          valor: { type: 'offer', sdp: 'oferta-prueba' },
        },
        intruso.socket,
      ),
    ).toEqual({
      ok: false,
      error: 'La señal de conexión no es válida.',
    });
  });
});
