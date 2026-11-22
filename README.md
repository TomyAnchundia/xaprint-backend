<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ pnpm install
```

## Desarrollo con una base de datos local

El backend puede usar `backend/local.db` en lugar de conectarse a Turso. Esta
base comienza vacía y no copia datos de producción.

```bash
# Crear o actualizar el esquema en la base local
$ pnpm run db:local:push

# Iniciar el backend apuntando exclusivamente a la base local
$ pnpm run start:local
```

Para conectar el frontend al backend local, inicia Astro con esta variable:

```bash
$ cd ../frontend
$ PUBLIC_API_URL=http://localhost:3000 npm run dev
```

`DATABASE_MODE=local` no utiliza las variables de conexión de Turso aunque estén
definidas en `.env`. Sin `DATABASE_MODE=local`, el backend conserva la
configuración de Turso existente. No uses `db:seed` para preparar la base local;
ese script está destinado a Turso.

## Notas de venta

Las notas de venta internas usan un consecutivo global almacenado en la base de
datos. Antes de desplegar esta función, aplica
`migrations/20261113042826_true_sentry/migration.sql` a la base de Turso. En la
base local, ejecuta `pnpm run db:local:push` para sincronizar el esquema.

El PDF es un comprobante interno no tributario y no reemplaza una factura
autorizada por el SRI.

## Carga de pedidos

Antes de desplegar la carga paginada de pedidos, aplica
`migrations/20261122000000_pedidos_paginacion/migration.sql` a la base de Turso.
Los índices permiten buscar el historial solo para los pedidos de cada página y
ordenar/filtrar la lista sin recorrer innecesariamente esas tablas. En la base
local, ejecuta `pnpm run db:local:push` para sincronizar el esquema. Despliega
primero el backend y después el frontend; la versión nueva del frontend usa las
rutas paginadas que incorpora el backend.

## Métricas de uso de la API

El backend registra cada cinco minutos un resumen JSON por ruta HTTP con el
número de solicitudes, errores, duración y operaciones/consultas enviadas al
cliente LibSQL. También cuenta las filas devueltas por esas operaciones. Los
registros no incluyen SQL, parámetros, tokens ni cuerpos de solicitudes. Cada
instancia del backend produce sus propios resúmenes.

`API_METRICS_INTERVAL_MS` permite cambiar el intervalo en milisegundos. El
contador de consultas y filas devueltas ayuda a comparar rutas, pero no equivale
directamente a las unidades de lectura que factura Turso. Las operaciones
ejecutadas fuera de una solicitud HTTP no se atribuyen a una ruta.

## Referencias de imagen para pedidos

Las imágenes de referencia se guardan en un bucket privado de Supabase Storage;
el contenido de la imagen no se guarda en la base de datos de pedidos. Crea un
bucket llamado `pedido-referencias` (o configura otro nombre) y limita las
cargas a JPG, PNG y WebP con un máximo de 5 MB.

Configura estas variables únicamente en el backend (por ejemplo, en Render):

```env
SUPABASE_URL=https://<project-id>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<clave-secreta-del-servidor>
SUPABASE_REFERENCE_BUCKET=pedido-referencias
```

La clave de servidor no debe exponerse en el frontend. El backend emite enlaces
privados de corta duración, aplica los permisos del pedido y elimina las
referencias al vencer a los cinco días de la creación del pedido. También las
elimina al entregar, cancelar o borrar el pedido. La limpieza de vencidas se
ejecuta al iniciar el backend y luego cada hora.

## Compile and run the project

```bash
# development
$ pnpm run start

# watch mode
$ pnpm run start:dev

# production mode
$ pnpm run start:prod
```

## Run tests

```bash
# unit tests
$ pnpm run test

# e2e tests
$ pnpm run test:e2e

# test coverage
$ pnpm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ pnpm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
