# Research: Crear Salida y lobby

## Decisión: Supabase Auth, PostgreSQL y Realtime detrás de puertos

Usar Supabase para identidad de cuenta, almacenamiento relacional y notificaciones del
lobby. Mantener interfaces de aplicación (`AuthPort` y `PartyGateway`) para que la lógica
de feature pueda usar un backend simulado y para aislar el SDK del proveedor.

### Rationale

- Las entidades y reglas son relacionales: una cuenta crea una sala, varias cuentas se
  incorporan, y solo la cuenta propietaria puede cerrar la sala.
- Supabase Auth admite correo/contraseña y proveedores sociales Google y Facebook; integra
  la identidad autenticada con políticas PostgreSQL Row Level Security (RLS).
- PostgreSQL permite validar propiedad, estado de sala y unicidad de incorporación en el
  límite de datos, incluidos intentos concurrentes.
- Supabase Realtime entrega notificaciones de cambios; usar canales privados por sala,
  manteniendo filas persistidas como fuente autoritativa para recuperación.
- Para este flujo no se necesita conversión monetaria ni almacenamiento offline de cambios.

### Alternativas consideradas

- **Firebase Auth + Cloud Firestore**: también cubre correo, proveedores sociales y
  listeners en tiempo real. Se descarta para este diseño porque ownership y membership
  forman un modelo relacional y RLS permite expresar las reglas junto a las tablas.
- **Solo backend simulado**: útil para unit tests y desarrollo local, pero no sincroniza
  dispositivos distintos ni cubre el objetivo de lobby compartido; no sirve como backend
  de producción.
- **WebSocket/SSE propio**: añade operación y autenticación de infraestructura que no es
  necesaria para el alcance inicial. El puerto permite cambiar el adaptador si el producto
  lo requiere más adelante.

## Decisión: PostgreSQL como fuente de verdad; eventos como señal de actualización

La suscripción transmite invalidaciones/eventos de sala. Después de reconectar o detectar
un hueco, el cliente vuelve a leer el estado vigente. La unión y el cierre se ejecutan como
operaciones atómicas del backend para que no haya una carrera que permita entrar tras el
cierre.

## Decisión: código QR de invitación mínimo

El QR apunta a una ruta pública de ingreso que contiene únicamente el código de sala.
La cuenta y autenticación se resuelven en la aplicación; el QR no codifica nombre,
correo ni tokens.

## Fuentes

- [Supabase Auth](https://supabase.com/docs/guides/auth) — autenticación e integración con RLS.
- [Supabase Realtime: suscripción a cambios](https://supabase.com/docs/guides/realtime/subscribing-to-database-changes) — mecanismos de eventos disponibles.
- [Supabase Realtime: Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes) — consideraciones de escala y autorización.
- [Angular Signals](https://angular.dev/guide/signals) — estado reactivo de presentación.
- [Angular control flow](https://angular.dev/guide/templates/control-flow) — sintaxis declarativa requerida.
- [Angular testing](https://angular.dev/guide/testing) — enfoque y herramientas para pruebas.
- [Angular route guards](https://angular.dev/guide/routing/route-guards) — los guards de cliente no sustituyen autorización de datos/backend.

## Configuración pendiente de implementación

Las credenciales de Google y Facebook, URLs de callback y credenciales públicas del
proyecto Supabase requieren configuración por entorno. No se incluyen secretos ni claves
privilegiadas en el código cliente.
