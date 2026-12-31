# Ventas Backend

Base de una API REST para la gestión de ventas, desarrollada con **NestJS, TypeScript y módulos ES**. Utiliza **Prisma** como capa de acceso a datos y **PostgreSQL** como base de datos. El proyecto incluye configuración para pruebas con Vitest y Supertest, análisis estático con Oxlint y formato con Prettier.

## Estructura del proyecto

- **`src/main.ts`**: punto de entrada; crea la aplicación NestJS y la inicia en el puerto definido por `PORT` (3000 por defecto).
- **`src/app.module.ts`**: módulo raíz, encargado de componer controladores y proveedores mediante inyección de dependencias.
- **`src/app.controller.ts`**: capa HTTP; actualmente expone `GET /`.
- **`src/app.service.ts`**: contiene la lógica invocada por el controlador, separada de la capa de transporte.
- **`src/app.controller.spec.ts`**: prueba unitaria del controlador.
- **`test/app.e2e-spec.ts`**: prueba de extremo a extremo del endpoint principal.
- **`prisma/schema.prisma`**: define el modelo `ventas`, incluyendo identificación externa única, datos de la operación, estado, reintentos y borrado lógico.
- **`prisma7.config.ts`**: configura Prisma y obtiene `DATABASE_URL` desde las variables de entorno.
- **`generated/prisma`**: cliente de Prisma generado; no se edita manualmente.
- **`dist`**: salida compilada de la aplicación.

El flujo actual es `GET /` → `AppController` → `AppService`, con respuesta `Hello World!`. El esquema de persistencia ya está definido; la integración de los casos de negocio de ventas con la API aún no está implementada.

## Configuración y ejecución

Se requiere Node.js, pnpm y una instancia de PostgreSQL.

1. Instala las dependencias:

   ```bash
   pnpm install
   ```

2. Crea `.env` a partir de `.env.example` y completa las credenciales de PostgreSQL.
3. Genera el cliente de Prisma e inicia el servidor en modo desarrollo:

   ```bash
   pnpm exec prisma generate
   pnpm start:dev
   ```

La aplicación queda disponible en `http://localhost:3000`.

## Verificación

```bash
pnpm test       # Pruebas unitarias
pnpm test:e2e   # Pruebas de extremo a extremo
pnpm lint       # Análisis estático
pnpm build      # Compilación de producción
```

## Comandos de referencia

Comandos originales de instalación e inicialización de Prisma:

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
