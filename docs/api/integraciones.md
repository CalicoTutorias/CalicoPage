# Conectar una aplicación a Calico

Guía para quien desarrolla una aplicación que consulta datos de Calico. La API es **de solo lectura**.

## 1. Conseguir la llave

Una persona administradora la crea en el panel: **Auditoría → Integraciones → Crear llave**. La llave empieza por `cik_` y se muestra una sola vez.

- Guárdala como secreto **en el servidor** de tu aplicación (variable de entorno).
- No la pongas en código que llegue al navegador o a una app móvil, ni en un repositorio. La API no admite llamadas desde el navegador de otro sitio.
- Si se pierde o se filtra, pide que la anulen y creen otra. La anulada deja de funcionar en la siguiente consulta.

## 2. Hacer la primera consulta

```bash
curl https://calico-tutorias.com/api/integrations/v1/me \
  -H "Authorization: Bearer $CALICO_API_KEY"
```

```json
{ "success": true, "name": "Panel central", "scopes": ["sessions:read", "events:read", "courses:read", "metrics:read", "applications:read"] }
```

## 3. Qué se puede consultar

Todas las rutas son `GET` y cuelgan de `https://calico-tutorias.com/api/integrations/v1`.

| Ruta | Permiso | Parámetros | Devuelve |
|---|---|---|---|
| `/me` | cualquiera | ninguno | `name`, `scopes` |
| `/sessions` | `sessions:read` | `status`, `from`, `to`, `upcoming`, `limit`, `offset` | `sessions[]`, `total` |
| `/events` | `events:read` | `filter` | `events[]`, `total` |
| `/courses` | `courses:read` | `search`, `limit`, `offset` | `courses[]`, `total` |
| `/metrics` | `metrics:read` | `from` y `to` (obligatorios), `bucket` | `current`, `previous`, `buckets[]`, `topCourses[]`, `topTutors[]` |
| `/applications` | `applications:read` | `status`, `from`, `to`, `limit`, `offset` | `applications[]`, `total` |

**Parámetros**

- `status`: `Pending`, `Accepted`, `Rejected`, `Completed` o `Canceled`. En `/applications`: `Pending`, `Approved` o `Rejected`.
- `upcoming=true`: solo tutorías que no han empezado, la más próxima primero.
- `filter`: `all`, `draft`, `published`, `finished` o `canceled`.
- `bucket`: `week` (por defecto) o `month`.
- `limit`: de 1 a 100 (50 por defecto). `offset`: cuántos resultados saltar.
- `from` y `to`: días `YYYY-MM-DD` en hora de Bogotá. En `/sessions` y `/applications` los dos días se incluyen; en `/applications` cuentan por el día en que se envió la postulación. En `/metrics`, `to` **no** se incluye: diciembre de 2026 es `from=2026-12-01&to=2027-01-01`.

Las fechas de las respuestas vienen en UTC (ISO 8601) y los precios en pesos colombianos. Un parámetro desconocido devuelve un error 400.

**Ejemplo de tutoría**

```json
{
  "id": "0b0c…",
  "status": "Accepted",
  "source": "Platform",
  "startsAt": "2026-12-22T20:00:00.000Z",
  "endsAt": "2026-12-22T21:00:00.000Z",
  "createdAt": "2026-12-20T15:12:00.000Z",
  "course": { "id": "…", "code": "ISIS2211", "name": "…" },
  "tutor": { "id": "…", "name": "…" },
  "studentsCount": 1,
  "canceledAt": null
}
```

**Ejemplo de postulación de tutor** (la más reciente primero)

```json
{
  "id": "5a1f…",
  "status": "Pending",
  "createdAt": "2027-01-02T15:12:00.000Z",
  "reviewedAt": null,
  "applicant": {
    "id": "…",
    "name": "…",
    "email": "ana@ejemplo.com",
    "phone": "+57 3000000000",
    "career": { "id": "…", "code": "ISIS", "name": "…" }
  },
  "reasonsToTeach": "Me gusta explicar con ejemplos…",
  "monitoringExperience": "Monitoría de Cálculo, 2026-1",
  "hasGrades": true,
  "courses": [
    { "id": "…", "code": "MATE1203", "name": "…", "experience": "La vi con 4,8", "hasVideo": false }
  ]
}
```

- `reasonsToTeach`, `monitoringExperience` y `experience` son textos que escribió la persona: muéstralos como texto, nunca como HTML. Pueden incluir datos personales.
- `experience` y `hasVideo` solo vienen en la postulación más reciente de cada persona. En las anteriores son `null` y `false`.
- `hasGrades` y `hasVideo` dicen si adjuntó notas o video. Los archivos y enlaces se ven en el panel de Calico.
- `email` y `phone` son para contactar a quien se postuló. `phone` es el número actual de su cuenta.
- `career`, `phone`, `reviewedAt` y `monitoringExperience` pueden ser `null`.

## 4. Qué no entrega

Correos y teléfonos (salvo los de quienes se postulan como tutores), llaves de pago, nombres de estudiantes, enlaces de Meet o WhatsApp, notas, motivos de cancelación o de rechazo, archivos de notas universitarias, videos de postulantes, pagos y finanzas. Tampoco permite crear, cambiar ni borrar nada.

## 5. Errores

| Código | `error` | Qué hacer |
|---|---|---|
| 400 | `INVALID_QUERY` | Corregir el parámetro indicado en `field` |
| 401 | `KEY_REQUIRED`, `INVALID_KEY` | Revisar el encabezado; la llave puede estar anulada |
| 403 | `SCOPE_REQUIRED` | La llave no tiene el permiso indicado en `scope` |
| 429 | `RATE_LIMITED` | Esperar los segundos del encabezado `Retry-After`. El límite es de 60 consultas por minuto por llave |
| 500 | `INTERNAL_ERROR` | Reintentar más tarde y avisar a Calico si continúa |

Calico guarda durante 90 días qué ruta consultó cada llave, cuándo, desde qué IP y con qué resultado.
