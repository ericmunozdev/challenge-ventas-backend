# Ventas Backend

Base de una API REST para la gestión de ventas, desarrollada con **NestJS, TypeScript y módulos ES**. Utiliza **Prisma** como capa de acceso a datos y **PostgreSQL** como base de datos. El proyecto incluye configuración para pruebas con Vitest y Supertest, análisis estático con Oxlint y formato con Prettier.

## Estructura del proyecto

- **`src/main.ts`**: punto de entrada; carga las variables de `.env`, crea la aplicación NestJS y la inicia en el puerto definido por `PORT` (3000 por defecto).
- **`src/app.module.ts`**: módulo raíz, encargado de componer controladores y proveedores mediante inyección de dependencias.
- **`src/app.controller.ts`**: capa HTTP; actualmente expone `GET /`.
- **`src/app.service.ts`**: contiene la lógica invocada por el controlador, separada de la capa de transporte.
- **`src/ventas/`**: módulo REST de ventas, con controlador, servicio, DTOs y entidad.
- **`src/mock-internal-system/`**: receptor HTTP simulado, con persistencia e idempotencia independientes y escenarios de fallo controlables.
- **`src/integration/`**: cliente HTTP y coordinación de intentos, con timeout, clave idempotente, clasificación de errores y persistencia del resultado.
- **`src/processing/`**: worker programado, reclamo de ventas con PostgreSQL, lotes concurrentes y recuperación de trabajos abandonados.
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

`PrismaService` configura `TimeZone=UTC` en las conexiones de `@prisma/adapter-pg`. Esto evita el desplazamiento de valores `TIMESTAMPTZ` que la versión 7 del adaptador puede producir cuando PostgreSQL usa otra zona horaria, y mantiene coherentes las fechas escritas por Prisma con las comparaciones `NOW()` del worker.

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

## Cliente de integración

`InternalApiClient` encapsula la llamada al receptor mediante `fetch` nativo. Envía `venta_externa_id` como `Idempotency-Key`, aplica `INTERNAL_API_TIMEOUT_MS` y valida que una respuesta exitosa contenga un identificador interno y el mismo identificador externo enviado.

La URL se configura con `INTERNAL_API_URL`. Para las pruebas manuales contra el mock, `INTERNAL_API_MOCK_SCENARIO` permite propagar uno de sus escenarios sin cambiar el código del cliente.

Los errores se representan como `InternalApiError` y contienen `kind`, `retryable` y, para respuestas HTTP, `status`:

| `kind`             | Significado                                 | ¿Reintentable?                      |
| ------------------ | ------------------------------------------- | ----------------------------------- |
| `TIMEOUT`          | La llamada superó el tiempo configurado.    | Sí.                                 |
| `CONNECTION`       | No fue posible completar la comunicación.   | Sí.                                 |
| `HTTP_STATUS`      | El receptor devolvió un estado no exitoso.  | Para 408, 429, 500, 502, 503 y 504. |
| `INVALID_RESPONSE` | Un 2xx no contiene una confirmación válida. | No.                                 |

El cliente no programa reintentos ni cambia estados; esas responsabilidades pertenecen a `IntegrationService`. El caso de timeout está probado de extremo a extremo: el mock persiste, el cliente aborta y un segundo intento con la misma clave recupera el mismo registro sin duplicarlo.

## Coordinación de la integración

`IntegrationService.procesar(venta)` ejecuta un intento para una venta que ya está en `PROCESANDO`. La transición desde `PENDIENTE` o `REINTENTO_PENDIENTE` y el bloqueo de la fila corresponden a `ProcessingService`; mantener esta precondición evita que la coordinación HTTP y el reclamo concurrente queden acoplados.

Cada intento incrementa `contador_intentos` y actualiza `fecha_ultimo_intento`. El resultado se conserva en PostgreSQL:

| Resultado                               | Estado y datos persistidos                                                |
| --------------------------------------- | ------------------------------------------------------------------------- |
| Registro confirmado                     | `REGISTRADA`, con `registro_interno_id` y sin error ni siguiente intento. |
| Fallo temporal con intentos disponibles | `REINTENTO_PENDIENTE`, con `ultimo_error` y `fecha_siguiente_intento`.    |
| Error definitivo o intentos agotados    | `FALLIDA`, con `ultimo_error` y sin siguiente intento.                    |

El máximo se configura con `INTEGRATION_MAX_ATTEMPTS`. La espera usa backoff exponencial a partir de `INTEGRATION_RETRY_BASE_DELAY_MS`: base, 2 × base, 4 × base, etc. Al terminar cualquier intento se limpia `procesando_desde`.

## Procesamiento asíncrono

Con `PROCESSING_ENABLED=true`, `ProcessingService` ejecuta una pasada cada segundo. Una venta aceptada por `POST /ventas` queda `PENDIENTE` y el worker la reclama sin mantener abierta la petición HTTP del sistema externo.

Cada pasada:

1. Recupera trabajos `PROCESANDO` cuya antigüedad supera `PROCESSING_STALE_AFTER_MS`. Si todavía tienen intentos disponibles vuelven a `REINTENTO_PENDIENTE`; en caso contrario quedan `FALLIDA`.
2. Reclama hasta `PROCESSING_BATCH_SIZE` ventas pendientes o reintentos cuya fecha ya llegó.
3. Las marca como `PROCESANDO` y confirma la transacción antes de ejecutar cualquier llamada HTTP.
4. Procesa el lote con concurrencia acotada por su tamaño y deja que `IntegrationService` persista cada resultado.

El reclamo utiliza `FOR UPDATE SKIP LOCKED` dentro de una transacción PostgreSQL. Si varias instancias ejecutan el scheduler, todas pueden trabajar en paralelo porque cada una bloquea y reclama filas distintas; no se utiliza un lock en memoria para coordinar instancias. El guard `running` solamente evita solapar pasadas dentro del mismo proceso.

La entrega es **al menos una vez**. La restricción única local, el reclamo con bloqueo y la clave idempotente del receptor evitan duplicados incluso cuando un timeout o una recuperación obliga a repetir una llamada.

## Verificación

```bash
pnpm test       # Pruebas unitarias
pnpm test:e2e   # Pruebas de extremo a extremo
pnpm lint       # Análisis estático
pnpm build      # Compilación de producción
```

Las pruebas E2E usan una base independiente, derivada de `DATABASE_URL` añadiendo `_test` al nombre. El setup la crea si no existe y sincroniza el esquema antes de ejecutarlas; por ello el usuario de PostgreSQL necesita permiso para crear la base la primera vez y para crear tablas en ella. `TEST_DATABASE_URL` permite indicar otra ubicación. Los archivos E2E se ejecutan en serie porque el worker consulta el conjunto completo de ventas pendientes, y el scheduler temporal se desactiva durante las pruebas para invocarlo manualmente de forma determinista.
