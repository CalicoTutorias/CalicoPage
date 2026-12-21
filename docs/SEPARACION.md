# Separación del monolito en tres repos

> **DESCARTADA el 2026-12-11.** La separación no se va a hacer: Calico sigue
> siendo un solo monolito Next.js (este repo), desplegado como un solo servidor.
> No hay que sincronizar nada con Back-Calico, Front-Calico ni Admin-Calico, ni
> usar `scripts/split/sync.mjs`. El resto del documento queda solo como
> historia de lo que se planeó.

Calico deja de ser un solo proyecto Next.js y pasa a ser tres despliegues que
comparten una base de datos. Este documento es el mismo en los tres repos (se
copia desde el monolito) y explica cómo encajan, qué se decidió y por qué, cómo
se mantiene la copia mientras dura la migración y qué falta para salir a
producción.

> Estado al 2026-12-04: los tres repos existen en local, con commits, tests en
> verde, build y prueba de punta a punta contra una base local. **Nada está
> desplegado todavía**: producción sigue siendo el monolito.

## Los tres repos

| Repo | Qué es | Dominio propuesto | Puerto local |
|---|---|---|---|
| **Back-Calico** | La API: las 230 rutas de `src/app/api`, servicios, repositorios, Prisma y migraciones. Next.js solo con rutas, sin páginas. | `api.calico-tutorias.com` | 3001 |
| **Front-Calico** | El sitio de estudiantes y tutores: todas las páginas menos el panel. | `calico-tutorias.com` | 3000 |
| **Admin-Calico** | El panel de administración (`/home/admin/*`) y su login. | `admin.calico-tutorias.com` | 3002 |

```
Navegador ──▶ Front (calico-tutorias.com) ──┐
              páginas + /api/* reenviado    │  rewrite /api/:path*
                                            ├──▶ Back (api.calico-tutorias.com) ──▶ PostgreSQL (RDS)
Navegador ──▶ Admin (admin.calico-…) ───────┘                                  ──▶ S3, Wompi, Google, Brevo
              panel + /api/* reenviado
```

No son microservicios en sentido estricto: es **una API y dos fronts** sobre la
misma base. Para el tamaño de Calico es el objetivo razonable; partir la API por
dominios con bases separadas no se pagaría.

## Decisiones y por qué

**1. Proxy en vez de CORS.** El navegador nunca llama a la API directamente.
Front y admin piden `/api/*` a su propio origen y un `rewrite` de
`next.config.mjs` lo reenvía a `API_ORIGIN`. Consecuencias:

- La cookie de sesión (`calico_auth_token`, `HttpOnly`, `SameSite=Strict`) sigue
  siendo de primera parte. No hay CORS ni peticiones `OPTIONS` previas.
- Todo lo que ya apunta a `calico-tutorias.com/api/...` sigue sirviendo sin
  tocarlo: el webhook de Wompi, el retorno de Google Calendar
  (`GOOGLE_REDIRECT_URI`), los enlaces de los correos, el monitor de Calendar en
  Apps Script (`infra/calendar-monitor.gs`) y la herramienta de content-creator.
- `GOOGLE_REDIRECT_URI` **debe seguir en el dominio del front**: la cookie de
  estado del OAuth se guarda en ese dominio y el retorno tiene que leerla ahí.

**2. Mover, no reescribir.** La API sigue siendo rutas de Next (`route.js`), no
Express ni Fastify. Reescribir 230 rutas, sus guards y 168 archivos de test
habría sido el riesgo más grande de todo el proyecto. Con la API ya aislada, se
puede cambiar de framework o de hosting después, sin tocar los fronts.

**3. El admin conserva sus rutas.** El panel sigue en `/home/admin/*` dentro de
su propio dominio. Así las páginas se copian sin cambios y `src/routes.js` es el
mismo en los tres repos. El sitio público **no sabe nada del panel**: no lo
enlaza (el escudo que ve una cuenta ADMIN en el header del monolito no existe en
el front, `src/config/app-target.js`), no redirige a él (`/home/admin/*` es un
404 en el front) y no reenvía su API (`/api/admin/*` también es un 404 allí).
Al panel se entra por su dirección.

**4. El panel tiene su propio inicio de sesión, solo para cuentas ADMIN.** Son
dos sesiones distintas de verdad, no la misma cookie en dos dominios:

| | Sitio público | Panel |
|---|---|---|
| Login | `POST /api/auth/login`, `/google` | `POST /api/admin/auth/login`, `/google` |
| Quién entra | Cualquier cuenta verificada y activa | Solo `role = 'ADMIN'` (y activa, y verificada) |
| Cookie (`HttpOnly`, `SameSite=Strict`) | `calico_auth_token` | `calico_admin_token` |
| El JWT lleva | — | `aud: "calico-admin"` |
| Quién soy | `GET /api/auth/me` | `GET /api/admin/auth/me` |
| Salir | `POST /api/auth/logout` | `POST /api/admin/auth/logout` (borra solo la suya) |

- A una cuenta que no es ADMIN el login del panel le responde `403 NOT_ADMIN`
  **sin abrirle sesión** (ni cookie ni token). No existe "dentro del panel pero
  sin permiso". Con Google pasa igual, y el login del panel nunca crea ni
  vincula cuentas: quien no existe recibe el mismo `NOT_ADMIN`.
- En Back-Calico las rutas `/api/admin/*` aceptan **solo** la sesión del panel
  (`ADMIN_SESSION_ONLY=true`, fijado en su `next.config.mjs`). La sesión del
  sitio público no las abre, ni siquiera la de una cuenta ADMIN. Una sesión
  robada en el sitio público no sirve en el panel.
- `requireAdminUser` sigue releyendo el rol de la base en cada petición: quitarle
  el rol a alguien lo saca del panel en la siguiente llamada, sin esperar a que
  expire su sesión.
- No hay caída de una cookie a la otra. El panel usa además rutas compartidas
  (`/api/users`, `/api/courses`…); para que ahí también lo identifique su
  sesión, el `src/proxy.js` del panel marca todo `/api/*` con
  `x-calico-app: admin`, y con esa marca la API mira `calico_admin_token` en vez
  de `calico_auth_token` (`extractToken` en `src/lib/auth/middleware.js`). La
  marca no concede nada: solo dice cuál cookie leer. Por eso las dos sesiones no
  se mezclan ni en local, donde `localhost:3000` y `localhost:3002` comparten
  cookies.
- El login, la sesión (`SecureAuthContext`), el guard (`home/admin/layout.jsx`)
  y la puerta (`home/page.jsx`) del panel son **archivos propios de
  Admin-Calico**: no se copian del monolito. El panel no tiene registro,
  recuperación de contraseña ni ningún otro código del sitio de estudiantes.
- En el monolito nada cambia: no define `ADMIN_SESSION_ONLY`, su panel sigue
  entrando con la sesión de siempre y las rutas `/api/admin/auth/*` existen pero
  no las usa nadie.

**5. `src/shared`.** La lógica pura que usan a la vez el navegador y el servidor
(comisiones, duración de sesiones, reglas de eventos, formatos, banderas) vive en
`src/shared`, que es **idéntica en los tres repos**. No importa nada fuera de sí
misma (ni Next, ni React, ni Prisma) y ESLint lo impide. La API es la autoridad:
cobra con esas reglas; los fronts las usan para mostrar.

**6. IP del visitante.** La API limita intentos por IP en 12 rutas (login,
registro, verificación, invitaciones). Detrás del proxy, las cabeceras del edge
pueden traer la IP del front y todos los usuarios compartirían un balde. Por eso
el `src/proxy.js` de front y admin manda la IP real en `x-calico-client-ip`
junto con `x-calico-proxy-secret`; la API le cree solo si el secreto coincide
con `PROXY_SHARED_SECRET`. En el front pasan por el proxy de Next **solo esas
rutas** (cada paso es una invocación más); en el admin pasa todo `/api/*`,
porque ahí además se pone la marca del panel y lo usa un puñado de personas.

## Cómo se mantiene la copia: `scripts/split/sync.mjs`

Mientras dure la migración **el monolito sigue siendo la fuente**: se desarrolla
allí y se vuelve a copiar. Desde el monolito:

```bash
node scripts/split/sync.mjs back  "../Nuevos Repos/Back-Calico"
node scripts/split/sync.mjs front "../Nuevos Repos/Front-Calico"
node scripts/split/sync.mjs admin "../Nuevos Repos/Admin-Calico"
# --check no escribe: sale con 1 si el repo está desactualizado
```

Qué copia a cada repo:

1. El **cierre de imports** desde sus puntos de entrada (rutas de API, páginas
   del front o páginas del admin). Lo que nadie importa no viaja.
2. Carpetas que no se descubren por imports (`prisma`, `public`, `docs`,
   `src/shared`…).
3. Los **tests** cuyas dependencias existen completas en ese repo. Cada test va
   a un solo repo: API primero, luego front, luego admin.

Qué **no** toca: los archivos propios de cada repo. El script recuerda lo que
copió en `.monolith-sync.json`; un archivo que no está en esa lista es del repo
y gana siempre. Regla práctica:

- Está en `.monolith-sync.json` → **no lo edites en el repo nuevo**, edítalo en
  el monolito y sincroniza. La próxima sincronización lo sobrescribe.
- No está → es del repo (`package.json`, `next.config.mjs`, `src/proxy.js`,
  README, el layout del admin…): se edita ahí.

Hay rutas que existen en el monolito y que un repo necesita **distintas**. Se
declaran en `owned` dentro de `TARGETS` (hoy solo el admin: su login, su sesión
y su guard). El script no las copia, no las borra y no sigue sus imports, así lo
que solo usaba la versión del monolito no viaja; si falta alguna en el repo,
avisa y sale con error. Los tests del monolito que prueban esas rutas tampoco
viajan: cada repo trae los suyos.

Nunca copia lo que git ignora en el monolito (`.env`, credenciales) ni el cliente
generado de Prisma.

**Después del corte** (producción ya en los tres repos) el monolito se archiva,
se borran `scripts/split/` y los `.monolith-sync.json`, y cada repo evoluciona
solo. En ese momento `src/shared` pasa a ser código duplicado en tres sitios: hay
que convertirlo en un paquete con versión (o mantenerlo a mano con cuidado).

## Variables de entorno

Los secretos viven **solo en la API**. Los fronts no tienen acceso a la base, a
Wompi, a S3 ni a Google.

| Variable | Back | Front | Admin | Para qué |
|---|:-:|:-:|:-:|---|
| `DATABASE_URL`, `JWT_SECRET`, `WOMPI_*`, `AWS_*`, `BREVO_*`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ADMIN_REFRESH_TOKEN`, `CALENDAR_TOKEN_ENCRYPTION_KEY`, `ADMIN_SECRET`, `CRON_SECRET` | ✓ | | | Secretos de servidor (lista completa en `.env.example` de Back-Calico) |
| `NEXT_PUBLIC_APP_URL` | ✓ | ✓ | | URL pública **del front**. La API la usa en enlaces de correos y redirecciones |
| `GOOGLE_REDIRECT_URI` | ✓ | | | `https://<dominio del front>/api/calendar/callback` |
| `API_ORIGIN` | | ✓ | ✓ | Origen de la API. Obligatoria en producción: sin ella el build falla |
| `NEXT_PUBLIC_FRONT_URL` | | | ✓ | Opcional. Origen del sitio público, solo para el botón "Ir al sitio" de la barra del panel |
| `PROXY_SHARED_SECRET` | ✓ | ✓ | ✓ | El mismo valor en los tres (`openssl rand -hex 32`). Ver "IP del visitante" |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | | ✓ | ✓ | Botón "Entrar con Google" |
| `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | ✓ | ✓ | ✓ | Un proyecto de Sentry por repo |
| `MAINTENANCE_MODE` | | ✓ | | `true` manda todas las páginas a `/maintenance` |

## Probar los tres en local

Necesita Docker. La API usa una base local; nunca la de producción.

```bash
# 1. Base local (en Back-Calico)
docker compose up -d                 # Postgres 16 en localhost:5432
cp .env.example .env.local           # ya trae la URL de la base local
pnpm install
pnpm db:local:setup                  # esquema + catálogos + cuentas de prueba

# 2. Los tres servidores (una terminal por repo)
pnpm dev        # Back-Calico  → http://localhost:3001
pnpm dev        # Front-Calico → http://localhost:3000
pnpm dev        # Admin-Calico → http://localhost:3002

# 3. Barrido de todas las rutas de la API a través de los dos proxies (en Back-Calico)
pnpm smoke                 # solo lecturas
pnpm smoke --writes        # además escrituras con cuerpo vacío (solo localhost)
```

Cuentas del seed (`prisma/seed-testing.js`), todas con `CalicoTest123!`:
`admin.test@calico.local`, `student.test@calico.local`, `tutor.test@calico.local`.

`pnpm smoke` descubre las rutas leyendo `src/app/api`, entra con esas cuentas y
comprueba que ninguna responde 5xx, que ninguna ruta de admin abre sin sesión,
con la sesión del sitio de un estudiante **ni con la sesión del sitio de una
cuenta ADMIN**, que el login del panel rechaza sin cookie a quien no es ADMIN y
que el sitio público no reenvía `/api/admin/*`.

En local los dos sitios se abren en `http://localhost:3000` y
`http://localhost:3002/auth/login`. Con la base local, al panel se entra con
`admin.test@calico.local`.

## Qué se verificó (2026-12-04)

| Qué | Resultado |
|---|---|
| Tests del monolito | 231 suites, 3.399 tests en verde |
| Tests de Back-Calico (sin `.env`, entorno Node) | 169 suites, 2.809 tests |
| Tests de Front-Calico | 38 suites, 364 tests |
| Tests de Admin-Calico | 23 suites, 217 tests |
| Build de los tres (`next build`) | Compilan |
| Suite de integración de la API (Postgres real en Docker) | 16 suites, 186 tests en verde; 1 test viejo falla igual en el monolito (ver pendientes) |
| Barrido de las 280 rutas (método + path) por los proxies, con escrituras | 800 llamadas, ningún 5xx propio; las 117 rutas de admin responden 401 a la sesión del sitio de una cuenta ADMIN y abren solo con la sesión del panel |
| Navegador real | Sitio: login y cookie propia, sin enlace al panel. Panel: pide su login aunque haya sesión del sitio; un estudiante recibe "no tiene acceso" y ninguna cookie; un admin entra y vuelve a la pantalla que pidió; las dos sesiones conviven con cuentas distintas y salir de una no cierra la otra |

## Salida a producción

Orden recomendado: cada paso se puede deshacer y el monolito sigue vivo hasta el
final.

**0. Antes de empezar**
- [ ] Crear los tres repos en GitHub y hacer `git push` (hoy solo existen en local, rama `master`).
- [ ] Fusionar la rama `separacion-repos` del monolito a `main` y desplegar: son
      cambios de preparación que no alteran el comportamiento.
- [ ] Generar `PROXY_SHARED_SECRET` (`openssl rand -hex 32`).

**1. Back-Calico**
- [ ] Proyecto nuevo en Vercel con todas las variables de servidor del monolito más `PROXY_SHARED_SECRET`.
- [ ] Dominio `api.calico-tutorias.com`.
- [ ] `GET https://api.calico-tutorias.com/api/health/db` responde `ok`.
- [ ] El cron (`vercel.json`) queda en este proyecto. Para que no corra dos veces,
      quitarlo del monolito cuando el front ya apunte aquí.
- [ ] Vigilar las conexiones al RDS: monolito y API abren pools a la vez durante
      la transición (`PG_POOL_MAX=2` por instancia).

**2. Admin-Calico** (piloto: solo lo usa el equipo)
- [ ] Proyecto en Vercel con `API_ORIGIN`, `PROXY_SHARED_SECRET`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (y `NEXT_PUBLIC_FRONT_URL` si se quiere el botón "Ir al sitio").
- [ ] Dominio `admin.calico-tutorias.com`.
- [ ] En Google Cloud, añadir ese origen a los "Authorized JavaScript origins" del cliente OAuth (si no, "Entrar con Google" falla en el panel).
- [ ] Entrar con una cuenta ADMIN (con contraseña y con Google), recorrer las nueve secciones, subir un archivo (S3) y registrar un pago de prueba.
- [ ] Comprobar que una cuenta que no es ADMIN recibe "no tiene acceso" y no entra.
- [ ] **Comprobar la IP**: `curl -H "x-admin-secret: …" https://admin.calico-tutorias.com/api/health/client-ip`
      debe mostrar tu IP pública en `clientIp`, no una de Vercel.

**3. Front-Calico**
- [ ] Proyecto en Vercel con `API_ORIGIN`, `PROXY_SHARED_SECRET`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID`.
- [ ] Probarlo completo en su dominio temporal de Vercel (ojo: "Entrar con Google" y el retorno de Calendar solo sirven en el dominio real).
- [ ] Mover `calico-tutorias.com` del proyecto del monolito a este. **Deshacer = devolver el dominio.**
- [ ] Repetir la comprobación de IP por el front.
- [ ] Hacer un pago real pequeño de punta a punta y confirmar que llega el webhook de Wompi.

**4. Limpieza**
- [ ] Quitar el cron y pausar el proyecto del monolito en Vercel. Archivar el repo.
- [ ] Borrar `scripts/split/` y los `.monolith-sync.json`; decidir el futuro de `src/shared`.

**Regla de despliegue a partir de ahí:** ya no hay un solo despliegue atómico.
Un cambio que toca API y front sale **primero en la API, y siempre aditivo**
(campo nuevo opcional, ruta nueva); el front que lo usa sale después. Quitar o
renombrar algo de la API exige que ningún front desplegado lo use ya.

## Pendientes y detalles conocidos

- **Tests end-to-end (Playwright, `e2e/`)**: se quedan en el monolito. Recorren
  páginas del sitio y del panel en un mismo navegador y siembran la base
  directamente; hay que rediseñarlos para dos orígenes.
- **Test de contrato `booking-slot-consistency.int.test.js`**: comprueba que los
  horarios que arma el front son los que la API acepta. Importa código de los
  dos lados, así que no cabe en un solo repo y se queda en el monolito. La salida
  limpia es mover el cálculo de franjas a `src/shared`.
- **`admin-metrics-held-sessions.int.test.js`** falla en un caso
  (`sessionHistory is not a function`): el test quedó viejo respecto al
  repositorio. Falla igual en el monolito; no es de la separación.
- **Lint**: el monolito tiene ~94 errores de ESLint anteriores (reglas de
  `react-hooks`). Viajaron con el código: 71 en el front y 15 en el admin. La API
  queda en 0 errores.
- **Consola del navegador al saltar entre front y admin**: un `<Link>` de Next
  hacia una ruta que redirige a otro dominio intenta primero una carga interna,
  el CSP la bloquea y Next cae a una navegación normal. Funciona; deja un aviso
  en la consola. Se quita cambiando esos enlaces por `<a>` cuando el código deje
  de copiarse del monolito.
- **CPU en Vercel**: separar no baja el consumo; casi todo es de las funciones de
  la API, que siguen iguales. El cupo del plan es por cuenta, no por proyecto. Lo
  que sí lo baja está en `docs/BACKLOG.md` (índices, `/api/users/tutors`, N+1 de
  estadísticas) o en mover la API a un servidor siempre encendido.
- **Rate limiter en memoria**: sigue siendo por instancia (`src/lib/auth/rateLimit.js`).
  Igual que antes de separar.
