# NFC Reviews v2 — CRM + Admin Web

Nueva arquitectura: **React/Vite en Netlify** para la interfaz, **Cloudflare Worker** como API y **Cloudflare D1** como base de datos. La ruta pública de cada dispositivo sigue siendo `/r/:code`.

## Qué incluye

- Dashboard: clientes/dispositivos activos, ingresos y gastos del mes, resultado neto, cuentas por cobrar, crédito sin aplicar, vencimientos y escaneos.
- Clientes: alta, edición, estados, plan y ciclo de cobro.
- Dispositivos: alta, edición, asignación a cliente, URL de Google, texto/imagen de la página NFC y activación.
- Finanzas: facturas, pagos y gastos.
- Pagos parciales: se asignan automáticamente por antigüedad a las facturas abiertas del cliente. Si sobra dinero, queda como crédito no aplicado, visible en el dashboard.
- Auditoría de cambios de clientes, dispositivos, facturas, pagos y gastos.
- Importes almacenados como céntimos enteros (`amount_cents`), evitando errores típicos de decimales.
- Sesiones aleatorias guardadas como hash, cookie `HttpOnly; Secure; SameSite=Strict`, token CSRF, comprobación estricta de `Origin`, límite de intentos y cabeceras de seguridad.
- `/test` ya no existe y no expone la base de datos.
- No se actualizan los nombres de todas las tarjetas al editar un cliente; cada dispositivo conserva su texto personalizado.

## Archivos

- `worker/index.js`: API y página pública NFC.
- `worker/migrations/0001_nfc_crm.sql`: migración inicial desde las tablas originales `cards` y `scans`.
- `worker/worker-original-backup.md`: copia del Worker original proporcionado.
- `frontend/`: aplicación React/Vite lista para conectar a Netlify.
- `tests/schema.test.mjs`: prueba de migración y lógica de pagos con SQLite local.
- `tests/worker-smoke.mjs`: prueba básica de rutas del Worker.
- `worker/*-export-reference.csv`: referencias de exportación compartidas; contienen datos de los dispositivos actuales, no credenciales.

## Requisitos

- Node.js 22 o superior para ejecutar todas las pruebas incluidas (`node:sqlite`).
- Una base Cloudflare D1 con las tablas originales `cards` y `scans`.
- Un Worker con binding D1 exactamente llamado `database-binding`.
- Secreto `ADMIN_PASSWORD` de al menos 16 caracteres.
- Variable `ADMIN_ORIGIN` con el origen exacto de Netlify, por ejemplo `https://nfc-reviews-admin.netlify.app` (sin `/` al final).

## 1. Preparar la base de datos de desarrollo

Primero crea una copia/exportación de la base real. No uses producción para las primeras pruebas.

```bash
cd worker
cp wrangler.toml.example wrangler.toml
```

Edita `worker/wrangler.toml` y coloca el nombre e ID de la base D1 de **desarrollo**. Luego copia `worker/.dev.vars.example` a `worker/.dev.vars` y configura una contraseña local propia. Para probar el panel con Vite, usa `ADMIN_ORIGIN="http://localhost:5173"`. En una D1 local vacía, primero carga el esquema y los cinco dispositivos de prueba (este archivo es solo para desarrollo):

```bash
npx wrangler d1 execute NOMBRE_D1_DESARROLLO --local --file=./dev_seed.sql --config wrangler.toml
```

Después aplica la migración y levanta el Worker en una terminal:

```bash
npx wrangler d1 migrations apply NOMBRE_D1_DESARROLLO --local --config wrangler.toml
npx wrangler dev --config wrangler.toml
```

En otra terminal ejecuta desde `frontend/`:

```bash
npm install
npm run dev
```

Abre `http://localhost:5173`. Vite reenvía `/api/*` al Worker local en `127.0.0.1:8787`.

El archivo `0001_nfc_crm.sql` es una migración inicial y debe aplicarse una sola vez. Añade `cards.client_id`, pero no elimina ni reescribe `cards`, `scans`, códigos, URLs ni escaneos existentes. En la exportación proporcionada se esperan cinco dispositivos: `001` a `005`; Bombolato y El Gatito se convierten en clientes y las tres tarjetas `Disponible` quedan sin asignar.

**No ejecutes esta migración si ya aplicaste la migración del borrador CRM anterior** (la que creaba `clients`, `plans`, `payments` y `expenses` y añadía `cards.client_id`). En ese caso, primero inspecciona `PRAGMA table_info(...)` y crea una migración de actualización desde el esquema que realmente tengas. No fuerces una segunda columna `client_id`.

## 2. Configurar Cloudflare

En `wrangler.toml` configura el binding `database-binding`. Agrega o configura la variable no secreta `ADMIN_ORIGIN`:

```toml
[vars]
ADMIN_ORIGIN = "https://TU-SITIO-ADMIN.netlify.app"
```

Configura el secreto interactivamente:

```bash
npx wrangler secret put ADMIN_PASSWORD --config wrangler.toml
```

Usa una contraseña nueva, larga y única. La contraseña antigua estuvo expuesta en una URL; no la reutilices. No la escribas en el código, en GitHub ni en variables `VITE_*`.

## 3. Configurar Netlify

1. Crea un repositorio GitHub nuevo y sube la carpeta completa `NFC_Reviews_v2` (no solo `frontend`), para conservar Worker, migración, pruebas y documentación.
2. En Netlify conecta ese repositorio completo.
3. El `netlify.toml` de la raíz ya configura Base directory `frontend`, Build command `npm run build` y Publish directory `dist`.
4. En el `netlify.toml` de la raíz, reemplaza `https://REEMPLAZAR-WORKER.workers.dev` por el host real del Worker, manteniendo `/api/:splat`.
5. En Cloudflare configura `ADMIN_ORIGIN` con el dominio público exacto del sitio Netlify.

La aplicación llama siempre a `/api/*` en el mismo origen. Netlify lo reenvía al Worker mediante el proxy. Esto permite que la cookie de sesión quede asociada al dominio del panel sin exponer secretos en el navegador. No agregues CORS abierto ni `Access-Control-Allow-Origin: *`.

## 4. Verificaciones antes de producción

- Comprueba que `https://TU-WORKER/health` devuelva `{"ok":true,...}`.
- Comprueba que `/r/001` siga mostrando Bombolato y abra la URL de Google correcta.
- Comprueba que `/test` devuelva 404.
- Abre el panel Netlify, inicia sesión y confirma que la cookie `__Host-nfc_admin` se crea con `Secure`, `HttpOnly`, `SameSite=Strict` y `Path=/`.
- Prueba crear/editar un cliente, crear/editar un dispositivo, emitir una factura, registrar un abono parcial, completar el pago, registrar un gasto y revisar el dashboard.
- Confirma que un pago superior a la deuda deja el excedente como crédito no aplicado.
- Confirma que los enlaces y códigos NFC antiguos siguen iguales.

## 5. Pruebas incluidas

Desde la raíz del proyecto:

```bash
node --check worker/index.js
node --experimental-sqlite tests/schema.test.mjs
node tests/worker-smoke.mjs
```

La prueba SQLite ejecutada durante la preparación verificó: migración sobre el esquema original, conservación de las cinco tarjetas y de un escaneo de muestra, dos clientes importados, tres tarjetas disponibles sin asignar, planes S/40 y S/90, pagos parciales, pago completo y crédito sobrante. La prueba de Worker verificó health, ruta NFC, escritura de escaneo, cierre de `/test` y protección de la API.

No fue posible ejecutar `npm install`/`vite build` en este entorno porque la instalación de paquetes excedió el tiempo disponible. Netlify hará la instalación durante su primer build; si el build reporta errores, no publiques hasta corregirlos. El código JSX sí pasó el análisis sintáctico de TypeScript.

## Límites deliberados de esta versión

- No hay integración automática con Yape, Plin ni bancos: los pagos se registran manualmente.
- No se generan facturas recurrentes automáticamente; el administrador crea cada factura/periodo desde Finanzas.
- No hay todavía anulación/edición de pagos o gastos desde la interfaz. La auditoría registra operaciones, y no se permite borrar movimientos para no perder trazabilidad.
- Un único administrador; no hay roles para empleados.
- El excedente de pagos se muestra como crédito no aplicado, pero no se reasigna automáticamente a facturas futuras.
- No se ha desplegado en tu cuenta de Cloudflare ni se ha conectado a tu D1 real. La configuración real, el proxy y las cookies deben probarse en un entorno de staging.

## Restauración

Conserva el Worker original y la exportación D1 fuera de Git. Para volver atrás, despliega el Worker original y restaura el respaldo en una base D1 separada; cambia el binding al ID restaurado. No importes un backup encima de la base activa sin un plan de recuperación probado.
