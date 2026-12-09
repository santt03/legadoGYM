# Deploy de Legado Gym en Cloudflare

## Arquitectura

- El Worker `legado-gym` entrega la interfaz React/Vite desde `dist/` (Assets) y ejecuta la API Hono en `/api/*`.
- La base es **Cloudflare D1** (SQLite), expuesta al Worker mediante el binding `DB` de `wrangler.jsonc`.
- La interfaz y la API comparten dominio, por lo que la cookie de sesión sigue siendo `HttpOnly`, `Secure` y `SameSite=Strict`.
- El mismo código funciona con PostgreSQL en local y en Tauri: `server/db.ts` elige el driver `pg` o `d1` según el entorno.

## Requisitos

- Node.js 22 o superior.
- Una cuenta de Cloudflare con Workers y D1 habilitados.
- `npx wrangler login` con la cuenta correcta. Verificar con `npx wrangler whoami`.

`wrangler.jsonc` ya contiene `account_id`, `database_name`, `database_id` y el cron diario. Si se crea otra base, reemplazar el `database_id` por el que devuelve `npx wrangler d1 create legado-gym`.

## Primera puesta en marcha

1. Crear la base si no existe: `npx wrangler d1 create legado-gym`.
2. Crear las tablas: `npm run db:d1:setup:remote`.
3. Cargar los datos existentes: `npm run db:d1:import:remote`.
   - El archivo `backups/d1-data.sql` se genera desde PostgreSQL con `node scripts/export-d1.mjs` y no se versiona.
   - Para una instalación nueva sin datos, usar `npm run db:d1:seed:remote` (datos demo).
4. Generar y desplegar: `npm run cf:deploy` (equivale a `npm run build` + `wrangler deploy`).
5. Verificar `https://<worker>.workers.dev/api/health`, el login y una operación de escritura.

Para desarrollo local contra la D1 local:

```text
npm run db:d1:setup
npm run db:d1:import      # o npm run db:d1:seed
npm run cf:dev            # http://127.0.0.1:8787
```

`wrangler dev` toma las variables de `.env`, pero la base es la D1 local de `.wrangler/`, no PostgreSQL.

## Variables y secretos

- En producción solo se define `COOKIE_SECURE=true` en `vars` de `wrangler.jsonc`.
- El Worker no necesita `DATABASE_URL`, `ADMIN_USERNAME` ni `ADMIN_PASSWORD`: las credenciales viven en la tabla `users` de D1.
- No cargar secretos de Supabase ni de PostgreSQL en Cloudflare.

## Administrador

El hash de la contraseña se migra junto con los datos, así que las credenciales actuales siguen funcionando. Para cambiarlas:

```text
npm run db:d1:admin              # remoto, lee ADMIN_USERNAME y ADMIN_PASSWORD de .env
npm run db:d1:admin -- --local   # D1 local
```

El script crea el usuario si no existe, actualiza el hash con scrypt y cierra todas sus sesiones. `npm run admin:create` sigue siendo exclusivo de PostgreSQL.

## Operación y respaldos

- D1 conserva **Time Travel** durante 30 días. Se puede restaurar desde el panel de Cloudflare o con `npx wrangler d1 time-travel restore`.
- Copia manual completa (esquema + datos) directo desde D1: `npx wrangler d1 export legado-gym --remote --output backups/legado-gym-d1.sql`.
- `npm run db:d1:export` sirve solo como migración inicial desde el Postgres de `DATABASE_URL`; no refleja el estado de D1, así que no usarlo como respaldo periódico.
- El panel ya no genera respaldos: `GET /api/settings/backups` responde `{"available":false,"files":[]}` y las rutas de creación/descarga devuelven 409/404. La sección de Configuración remite a Cloudflare.
- El cron `0 12 * * *` ejecuta un `SELECT 1` desde el Worker como verificación diaria.

## Dominio

El dominio actual es `legadogym.site`, registrado en Hostinger. La zona DNS vive en Cloudflare y las rutas están declaradas en `wrangler.jsonc`:

```jsonc
"routes": [
  { "pattern": "legadogym.site", "custom_domain": true },
  { "pattern": "www.legadogym.site", "custom_domain": true }
]
```

Para un dominio nuevo registrado fuera de Cloudflare:

1. **Add a site** en Cloudflare y elegir el plan Free.
2. En el registrador (Hostinger, NIC.ar, etc.) cambiar los **nameservers** por los dos que indica Cloudflare. No se tocan los registros DNS en el registrador.
3. Esperar a que la zona pase a **Active** (minutos a 24 h).
4. Agregar las rutas en `wrangler.jsonc` y ejecutar `npm run cf:deploy`. Cloudflare crea el certificado y los registros del custom domain automáticamente.
5. Si el dominio se usa para correo, cargar MX/SPF/DKIM en Cloudflare después del cambio de nameservers.

Mientras se valida el dominio propio, `workers_dev: true` mantiene activo el acceso `https://legado-gym.ordexa-edge-api.workers.dev`. Cuando el dominio esté estable, se puede poner en `false`.

## Retiro de Vercel

Antes de apagar Vercel, validar en el dominio nuevo:

- `/api/health` responde `{"ok":true}`.
- Login, cierre de sesión y `/api/auth/me`.
- Listado y ficha de socio, alta, renovación y eliminación.
- Crear/editar/eliminar un plan y una dieta; descargar ambos PDF.
- Configuración del gimnasio y alta de entrenadores.
- Sin errores 500 en `npx wrangler tail`.

Después:

1. Quitar el dominio de Vercel y apuntar el DNS a Cloudflare.
2. Archivar o eliminar el proyecto de Vercel.
3. Hecho: `vercel.json` y `api/index.ts` ya no están en el repo.

`docs/Deploy_Vercel.md` queda solo como referencia histórica.

## Diagnóstico

```text
npx wrangler tail
npx wrangler d1 execute legado-gym --remote --command "SELECT count(*) AS members FROM members"
npx wrangler d1 execute legado-gym --remote --command "PRAGMA foreign_key_check"
npm run check:api
```

Errores habituales:

- **401 inmediato tras el login**: la cookie es `Secure` y se está probando por HTTP. Usar `https` o `COOKIE_SECURE=false` en local.
- **500 al crear/editar**: revisar `foreign_key_check` y que el schema se haya aplicado antes de los datos.
- **Login inválido**: confirmar el usuario con `SELECT username, role FROM users` y restablecer la contraseña con `npm run db:d1:admin`.
- **Datos viejos tras una escritura**: D1 es consistente; si se usó el panel, revisar que el deploy apunte al `database_id` correcto.
