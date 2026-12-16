# TurnoYa

Aplicación web de turnos para establecimientos. Conserva la interfaz móvil del proyecto de Figma, añade PostgreSQL compartido y un panel privado para el personal. El código de la demostración original se conserva en `/demo` y está separado de la aplicación conectada.

## Qué está implementado

- Alta, confirmación de correo, acceso y recuperación de contraseña del personal mediante Supabase Auth.
- Establecimientos independientes, propietario y personal autorizado por correo confirmado. El propietario puede revocar accesos.
- QR propio para cada establecimiento y acceso del cliente sin cuenta.
- Creación de turnos persistentes, números asignados dentro de una transacción e identificación de reintentos para no duplicar una petición.
- Cola compartida, consulta de personas delante, estimación orientativa, cancelación y confirmación de llegada.
- Panel para abrir/cerrar la entrada de turnos, llamar al siguiente, volver a llamar, iniciar/finalizar la atención y marcar ausencias.
- Servicios configurables y hasta 20 taulells/mostradores concurrentes. Un mostrador no puede tener dos turnos activos.
- Pantalla pública sin nombres de clientes, QR descargable y estadísticas de la jornada.
- Autorización en PostgreSQL, tablas con RLS y sin acceso directo desde clientes, credenciales de turno aleatorias con hash en el servidor, limitación de creación, validación de entradas y limpieza programada.
- Pruebas sobre PostgreSQL embebido y comprobación de TypeScript/compilación en GitHub Actions.

**Estado:** código preparado para desplegar; no equivale por sí solo a una instalación publicada o a una validación comercial. La puesta en marcha requiere el proyecto de Supabase, sus variables y un despliegue verificado en Vercel. La antigua URL `chatgpt.site` sigue alojando la demo anterior hasta que se sustituya expresamente.

## Desarrollo local

Requisitos: Node.js 24 y pnpm 12.18.0.

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
# Rellenar .env.local con las claves del proyecto de desarrollo.
pnpm dev
```

Vite sirve la interfaz y la misma API de Vercel en `http://127.0.0.1:5173`. Sin credenciales, la API responde 503 y nunca sustituye una cola real por datos inventados. La simulación sigue accesible explícitamente en `/demo`.

```sh
pnpm test
pnpm typecheck
pnpm build
```

Las pruebas de base de datos ejecutan la migración real con PGlite. Prueban asignación de números y reintentos, límites, aislamiento entre empresas, permisos del personal, revocación, cancelación y retención. PGlite serializa operaciones de una conexión; antes de un piloto debe repetirse una prueba de concurrencia contra el PostgreSQL desplegado.

## Configuración de Supabase

1. Crear un proyecto dedicado, con región apropiada para los establecimientos que lo usarán. Usar proyectos distintos para desarrollo y producción.
2. Ejecutar `supabase/migrations/202612150001_shared_queue.sql` mediante migraciones o el editor SQL. No ejecutar sobre la base de otro producto sin revisar la migración.
3. En Auth, activar acceso por correo y contraseña con confirmación obligatoria. Establecer mínimo 12 caracteres, revisar los límites y configurar SMTP propio antes de un uso comercial.
4. Configurar Site URL con la URL final y permitir la redirección exacta `https://TU-DOMINIO/admin`. Añadir la URL local solo al proyecto de desarrollo.
5. Obtener la URL, la clave publicable y la clave secreta de servidor. La clave secreta **nunca** se añade al frontend, al repositorio, a un QR ni a una variable con prefijo `VITE_`.

Las tablas `ty_*` no son legibles directamente por `anon` ni `authenticated`. Las funciones públicas solo proyectan datos de la cola sin identidades; las funciones administrativas comprueban `auth.uid()` y la pertenencia al establecimiento. Las operaciones del cliente requieren una credencial de 256 bits y pasan por la API; el identificador del ticket por sí solo no autoriza su consulta.

## GitHub y Vercel

1. Subir este proyecto a un repositorio propio. No subir `node_modules`, `dist`, `.env.local` ni datos/credenciales.
2. En Vercel, importar ese repositorio y seleccionar Vite. Directorio raíz: el que contiene este README. Compilación: `pnpm build`; salida: `dist`; Node.js: 24.
3. Añadir estas variables al entorno correspondiente:

| Variable | Uso |
| --- | --- |
| `SUPABASE_URL` | URL del proyecto Supabase |
| `SUPABASE_PUBLISHABLE_KEY` | Clave publicable, también usada por Auth en el navegador |
| `SUPABASE_SECRET_KEY` | Clave secreta, solo API de servidor |
| `RATE_LIMIT_SALT` | Secreto aleatorio de al menos 32 caracteres para seudonimizar la red |
| `CRON_SECRET` | Otro secreto aleatorio, al menos 32 caracteres, para autenticar la limpieza |

Generar cada secreto por separado con `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Introducirlo directamente en Vercel; no pegarlo en chats ni documentos.

4. Desplegar y comprobar `/api?op=health`: debe devolver `{"ready":true}`. La tarea de `vercel.json` ejecuta la limpieza diariamente a las 03:00 UTC. Verificar su ejecución y las restricciones del plan contratado.
5. Registrar al propietario en `/admin`, confirmar su correo, crear el establecimiento, revisar servicios/contacto y abrir la cola en Configuración.
6. Usar el QR que genera el panel. El antiguo QR del trabajo apunta a la demo anterior y **no** se actualiza al cambiar de alojamiento: debe reemplazarse en carteles/presentación después de comprobar el enlace nuevo.

Un cambio en la rama conectada a Vercel genera un nuevo despliegue. Antes de aceptar clientes, comprobar la restauración de copias, monitorización de errores y el plan de alojamiento adecuado al uso comercial.

## Prueba de aceptación antes del piloto

1. Abrir la misma URL `/v/identificador` en dos móviles o perfiles independientes. Pedir turno simultáneamente; deben recibir números distintos.
2. Recargar ambos móviles: cada uno recupera su propio turno. Repetir una petición tras interrumpir la red y verificar que no crea dos turnos.
3. Desde el personal, llamar a un cliente en el mostrador 1 y a otro en el 2. Verificar que cada móvil ve su llamada y mostrador correctos.
4. Confirmar llegada desde un móvil; el servicio sigue pendiente hasta que el personal inicia la atención. Finalizarla desde el panel.
5. Cancelar otro turno, marcar un ausente, cerrar la entrada de turnos y probar reconexión. Verificar también el cambio de día en la zona horaria del establecimiento.
6. Entrar con una segunda empresa y comprobar que no puede consultar ni modificar la primera. Revocar un empleado y comprobar que pierde sus permisos.
7. Revisar la pantalla pública: nunca debe mostrar nombres, correos o credenciales de clientes.

## Límites que siguen requiriendo trabajo comercial

La actualización usa sondeo cada tres segundos y se recupera tras errores de red. Los avisos aparecen con la página abierta: **no hay SMS ni notificaciones con la app cerrada**. Las estimaciones se basan en el número de clientes y los minutos configurados; no son promesas de hora de atención. El sistema ordena por llegada, con una cola por establecimiento; no decide prioridades médicas ni gestiona citas.

No se han añadido cobros, facturación, contrato comercial, información legal específica del titular, integración con sistemas de farmacia, auditoría independiente, pruebas de carga en infraestructura real ni SLA. Es necesario acordar esos puntos, validar costes y realizar un piloto supervisado antes de comercializar. La página de privacidad incluida explica el comportamiento técnico; el titular debe completar y validar su información legal y las obligaciones aplicables al negocio.

La limpieza redacta alias de turnos terminados después de siete días y elimina registros cerrados después de treinta. Los turnos de días anteriores se marcan ausentes. Los límites de retención dependen de que la tarea programada se ejecute; comprobarlos en el despliegue y adaptar la política si el titular requiere otra conservación.
