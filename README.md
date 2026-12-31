# Ventas Backend

Base de una API REST para la gestión de ventas, desarrollada con **NestJS, TypeScript y módulos ES**. Utiliza **Prisma** como capa de acceso a datos y **PostgreSQL** como base de datos. El proyecto incluye configuración para pruebas con Vitest y Supertest, análisis estático con Oxlint y formato con Prettier.

## Estructura del proyecto

- **`src/main.ts`**: punto de entrada; carga las variables de `.env`, crea la aplicación NestJS y la inicia en el puerto definido por `PORT` (3000 por defecto).
- **`src/app.module.ts`**: módulo raíz, encargado de componer controladores y proveedores mediante inyección de dependencias.
- **`src/app.controller.ts`**: capa HTTP; actualmente expone `GET /`.
- **`src/app.service.ts`**: contiene la lógica invocada por el controlador, separada de la capa de transporte.
- **`src/ventas/`**: módulo REST de ventas, con controlador, servicio, DTOs y entidad.
- **`src/mock-internal-system/`**: receptor HTTP simulado, con persistencia e idempotencia independientes y escenarios de fallo controlables.
- **`src/app.controller.spec.ts`**: prueba unitaria del controlador.
- **`test/`**: pruebas de extremo a extremo de la API, la recepción idempotente y el sistema interno simulado.
- **`prisma/schema.prisma`**: define `ventas`, incluyendo identificación externa única, estado y reintentos, y `registros_internos`, la persistencia independiente del receptor simulado.
- **`prisma7.config.ts`**: configura Prisma y obtiene `DATABASE_URL` desde las variables de entorno.
- **`generated/prisma`**: cliente de Prisma generado; no se edita manualmente.
- **`dist`**: salida compilada de la aplicación.

El flujo actual es `GET /` → `AppController` → `AppService`, con respuesta `Hello World!`. El módulo de ventas integra la API con PostgreSQL mediante Prisma y `PrismaService`.

## API de ventas

| Método   | Ruta                       | Descripción                                                               |
| -------- | -------------------------- | ------------------------------------------------------------------------- |
| `POST`   | `/ventas`                  | Recibe una venta de forma idempotente y la deja pendiente de integración. |
| `GET`    | `/ventas`                  | Lista todas las ventas.                                                   |
| `GET`    | `/ventas/:id`              | Obtiene una venta por su ID.                                              |
| `GET`    | `/ventas/externalsale/:id` | Obtiene una venta por su ID externo.                                      |
| `PATCH`  | `/ventas/:id`              | Actualiza parcialmente una venta.                                         |
| `DELETE` | `/ventas/:id`              | Elimina una venta.                                                        |

Ejemplo de cuerpo JSON para crear una venta:

```json
{
  "venta_externa_id": "EXT-2026-0001",
  "vendedor_id": "VEN-001",
  "monto_venta": 1500.75,
  "fecha_compra": "2026-12-30T10:30:00.000Z"
}
```

`venta_externa_id` debe ser único y `monto_venta` debe ser positivo, con un máximo de tres decimales. `fecha_compra` es opcional; si se omite, la base de datos asigna la fecha actual. El estado no forma parte de la entrada: toda venta aceptada comienza como `PENDIENTE`.

Una venta nueva responde `202 Accepted`. Si se repite una llamada con el mismo `venta_externa_id`, la API responde `200 OK` y devuelve la venta ya persistida, sin insertar otra. La restricción única de PostgreSQL mantiene esta garantía también cuando las llamadas llegan en paralelo. Una consulta por un identificador externo inexistente responde `404 Not Found`.

La validación global transforma y valida el DTO, y rechaza la petición si contiene campos desconocidos. Por ahora se asume que quien reintenta una venta envía el mismo contenido; detectar un mismo identificador con un payload diferente queda para una iteración posterior.

## Configuración y ejecución

Se requiere Node.js, pnpm y una instancia de PostgreSQL.

1. Instala las dependencias:

   ```bash
   pnpm install
   ```

2. Crea `.env` a partir de `.env.example` y completa las credenciales de PostgreSQL.
3. Sincroniza el esquema, genera el cliente de Prisma e inicia el servidor en modo desarrollo:

   ```bash
   pnpm exec prisma db push
   pnpm exec prisma generate
   pnpm start:dev
   ```

   Para simplificar la puesta en marcha del ejercicio se utiliza `prisma db push`; el proyecto no mantiene todavía un historial de migraciones.

La aplicación queda disponible en `http://localhost:3000`.

## Sistema interno simulado

`POST /mock-internal-system/ventas` simula el receptor interno mediante HTTP real. Guarda los registros en la tabla `registros_internos`, con un UUID propio y una restricción única sobre `venta_externa_id`.

La cabecera `Idempotency-Key` es obligatoria y debe coincidir con `venta_externa_id`. La primera llamada responde `201 Created`; una repetición con la misma clave responde `200 OK` y devuelve el registro original, sin insertar otro.

El cuerpo tiene los mismos datos de la venta que el contrato de entrada. El escenario se selecciona con la cabecera opcional `x-mock-scenario`:

| Escenario       | Resultado                                        |
| --------------- | ------------------------------------------------ |
| `exito`         | Registra la venta. Es el valor predeterminado.   |
| `error-500`     | Responde 500 sin persistir.                      |
| `error-503`     | Responde 503 sin persistir.                      |
| `timeout`       | Persiste primero y retrasa después la respuesta. |
| `error-negocio` | Responde 422 sin persistir.                      |

El retardo de `timeout` se configura con `MOCK_INTERNAL_DELAY_MS` y vale 1000 ms de forma predeterminada. El caso duplicado no necesita un escenario propio: basta con repetir la misma llamada.

Ejemplo:

```bash
curl -X POST http://localhost:3000/mock-internal-system/ventas \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: EXT-MOCK-0001" \
  -H "x-mock-scenario: exito" \
  -d '{
    "venta_externa_id": "EXT-MOCK-0001",
    "vendedor_id": "VEN-001",
    "monto_venta": 1500.75,
    "fecha_compra": "2026-12-30T10:30:00.000Z"
  }'
```

## Verificación

```bash
pnpm test       # Pruebas unitarias
pnpm test:e2e   # Pruebas de extremo a extremo
pnpm lint       # Análisis estático
pnpm build      # Compilación de producción
```

## Comandos de referencia

Esta sección documenta cómo se incorporaron las dependencias y herramientas del proyecto. Sirve como referencia para reproducir o revisar esa configuración; **no es necesario ejecutarla en cada instalación**, porque las dependencias ya están declaradas en `package.json`. Para la puesta en marcha habitual, sigue los pasos de **Configuración y ejecución**.

### Prisma, PostgreSQL y variables de entorno

Instalación del cliente de Prisma, su adaptador para PostgreSQL y las utilidades empleadas para cargar `DATABASE_URL` desde `.env`:

```bash
pnpm add @prisma/client@7 @prisma/adapter-pg@7 pg
pnpm add dotenv@18 dotenv-expand@12
pnpm add -D prisma@7 @types/pg
pnpm approve-builds

pnpm prisma init --datasource-provider postgresql --no-skills

pnpm exec prisma -v
pnpm exec prisma db pull
pnpm exec prisma generate
```

El bloque también incluye la aprobación de scripts de dependencias en pnpm, la inicialización de Prisma, la comprobación de la versión instalada, la introspección de una base de datos existente y la generación del cliente tipado. La API utiliza el cliente generado en `generated/prisma` para acceder a PostgreSQL mediante `PrismaService`.

### Validación de datos e identificadores

Dependencias utilizadas para validar los DTOs de entrada y generar identificadores únicos para las ventas:

```bash
pnpm add class-validator class-transformer
pnpm add uuid
```

`class-validator` y `class-transformer` permiten validar y transformar los datos recibidos por la API, mientras que `uuid` genera el identificador interno de cada venta antes de persistirla.
