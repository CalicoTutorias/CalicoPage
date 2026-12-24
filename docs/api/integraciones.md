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
{ "success": true, "name": "Panel central", "scopes": ["sessions:read", "events:read", "courses:read", "metrics:read"] }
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

**Parámetros**

- `status`: `Pending`, `Accepted`, `Rejected`, `Completed` o `Canceled`.
- `upcoming=true`: solo tutorías que no han empezado, la más próxima primero.
- `filter`: `all`, `draft`, `published`, `finished` o `canceled`.
- `bucket`: `week` (por defecto) o `month`.
- `limit`: de 1 a 100 (50 por defecto). `offset`: cuántos resultados saltar.
- `from` y `to`: días `YYYY-MM-DD` en hora de Bogotá. En `/sessions` los dos días se incluyen. En `/metrics`, `to` **no** se incluye: diciembre de 2026 es `from=2026-12-01&to=2027-01-01`.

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

## 4. Qué no entrega

Correos, teléfonos, llaves de pago, nombres de estudiantes, enlaces de Meet o WhatsApp, notas, motivos de cancelación, pagos y finanzas. Tampoco permite crear, cambiar ni borrar nada.

## 5. Errores

| Código | `error` | Qué hacer |
|---|---|---|
| 400 | `INVALID_QUERY` | Corregir el parámetro indicado en `field` |
| 401 | `KEY_REQUIRED`, `INVALID_KEY` | Revisar el encabezado; la llave puede estar anulada |
| 403 | `SCOPE_REQUIRED` | La llave no tiene el permiso indicado en `scope` |
| 429 | `RATE_LIMITED` | Esperar los segundos del encabezado `Retry-After`. El límite es de 60 consultas por minuto por llave |
| 500 | `INTERNAL_ERROR` | Reintentar más tarde y avisar a Calico si continúa |

Calico guarda durante 90 días qué ruta consultó cada llave, cuándo, desde qué IP y con qué resultado.
