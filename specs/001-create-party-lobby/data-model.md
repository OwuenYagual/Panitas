# Data Model: Crear Salida y lobby

## Account Profile

Supabase Auth mantiene la identidad y credenciales. La aplicación guarda el perfil público
necesario para mostrar a cada participante.

| Campo | Tipo lógico | Reglas |
|---|---|---|
| `account_id` | UUID | Igual al identificador de Auth; clave primaria. |
| `display_name` | texto | Requerido antes de unirse a una sala; nombre o alias visible en el lobby. |
| `created_at` | instante | Asignado por servidor. |

El correo y los tokens de proveedor no se copian a la lista pública de participantes.

## Party (Salida)

| Campo | Tipo lógico | Reglas |
|---|---|---|
| `id` | UUID | Clave primaria. |
| `owner_id` | UUID | Cuenta creadora; relación con Account Profile. Solo esta identidad puede cerrar ingreso. |
| `name` | texto | Requerido y no vacío tras recortar espacios. |
| `currency_code` | código ISO 4217 | Requerido; no se convierte moneda en este flujo. |
| `starts_at` | instante con zona horaria | Requerido; almacenar y comparar como instante, mostrar localmente. |
| `description` | texto nullable | Opcional. |
| `room_code` | código numérico | Generado y reservado por backend; único para prevenir que invitaciones antiguas apunten a otra sala. |
| `phase` | `LOBBY_OPEN \| WEIGHT_CONFIGURATION` | Inicial `LOBBY_OPEN`; cerrar ingreso lo cambia a `WEIGHT_CONFIGURATION`. |
| `created_at` | instante | Asignado por servidor. |

Transiciones permitidas: `LOBBY_OPEN -> WEIGHT_CONFIGURATION`. En la segunda fase no se
admiten participantes nuevos. No hay transición de reapertura definida en este feature.

## Party Participant

| Campo | Tipo lógico | Reglas |
|---|---|---|
| `party_id` | UUID | Relación con Party. |
| `account_id` | UUID | Relación con Account Profile. |
| `joined_at` | instante | Asignado por servidor al confirmar la incorporación. |

Clave única `(party_id, account_id)` hace idempotentes los reintentos y evita duplicados.
El anfitrión también tiene una fila de participante, así lista y contador coinciden; la
identidad de anfitrión se deriva de `Party.owner_id`. El contador se calcula como la cantidad
de filas de participantes confirmadas, no como conexiones de red abiertas.

## Join invitation

El QR se deriva de la URL de ingreso que contiene `room_code`; no requiere una fila propia.
El código resuelve solo salas activas y se invalida para ingreso al cambiar de fase.

## Integridad y autorización

- Crear sala requiere una sesión autenticada; `owner_id` se asigna a partir del usuario de
  sesión, nunca del payload libre del cliente.
- Unirse valida atómicamente que la sala existe, está en `LOBBY_OPEN` y que el perfil tiene
  `display_name`.
- Cerrar ingreso valida que la identidad autenticada coincide con `owner_id`.
- Los clientes solo pueden leer los campos de perfil y participantes necesarios para un
  lobby al que pertenecen; la visibilidad del lobby se limita a miembros y anfitrión.
- Las operaciones de escritura de fase, propiedad y membresía se protegen con RLS y/o
  funciones transaccionales del backend.
