# Implementation Plan: Crear Salida y lobby

**Branch**: `001-create-party-lobby` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

## Summary

Construir el flujo autenticado de creación de Salida, invitación por código/QR,
incorporación de participantes y lobby en tiempo real. La aplicación aún no tiene
código ni dependencias; la implementación debe iniciar el esqueleto Angular PWA y
mantener el dominio detrás de puertos para cuentas, salas y actualizaciones.
Se elige Supabase Auth + PostgreSQL + Realtime para persistir estado común entre
dispositivos y hacer cumplir en backend las reglas de anfitrión y sala abierta.

## Technical Context

**Language/Version**: TypeScript con modo estricto; Angular con componentes standalone,
Signals y control de flujo `@if` / `@for`.

**Primary Dependencies**: Angular, Angular CDK (solo si se necesita en fases siguientes),
Supabase Auth/PostgreSQL/Realtime; generador QR cliente compatible con Angular.
La autenticación ofrece correo/contraseña, Google y Facebook.

**Storage**: PostgreSQL administrado por Supabase; Supabase Auth para identidad y
perfil de aplicación para el nombre visible.

**Testing**: Pruebas unitarias del dominio y de validadores; pruebas de contrato para
adaptadores de datos; pruebas de componentes y flujos con proveedores simulados.

**Target Platform**: PWA web mobile-first en navegadores móviles y de escritorio.

**Project Type**: Aplicación web Angular cliente con backend gestionado por Supabase.

**Performance Goals**: Reflejar una incorporación en lista/contador en ≤3 segundos para
al menos 95% de eventos (SC-003); alta de sala ≤60 segundos; unirse ≤30 segundos.

**Constraints**: La interfaz no es autoridad de acceso. RLS y operaciones transaccionales
deben hacer cumplir anfitrión, estado abierto, unicidad de miembros y códigos. El QR
incluye solo URL/ruta de incorporación con el código de sala, sin datos de perfil ni
credenciales. La UI mantiene un contrato de tiempo real sustituible y recupera estado
persistido tras reconexión. No guardar claves privilegiadas de Supabase en el cliente.

**Scale/Scope**: Alcance de una feature: alta, unión, lobby, reconexión y transición a
configuración de pesos. Volumen de salas/participantes no definido; aplicar canal de
Realtime por sala y mantener una consulta de estado autoritativa para re-sincronizar.

## Constitution Check

| Principio | Comprobación del plan | Estado |
|---|---|---|
| Modular Feature Architecture | Separar dominio, aplicación, datos y presentación bajo `features/party`; auth e infraestructura compartidas quedan fuera de la feature. | PASS |
| Strict Types and Reactive UI | Angular standalone, Signals derivados desde estado tipado y `@if`/`@for`; puertos y errores discriminados. | PASS |
| Financial Accuracy | No se calculan montos en esta feature; conservar moneda como código ISO y no hacer conversión. | PASS |
| Testable Domain and Unit Tests | Validadores/transiciones puros, pruebas unitarias y adaptadores probados con contratos. | PASS |
| Decoupled Real-Time Collaboration | Realtime implementado en adaptador; estado siempre recuperable por consulta; simulado detrás del mismo puerto. | PASS |
| Mobile PWA Constraints | Formularios/lobby mobile-first; QR del cliente contiene solo invitación no sensible. | PASS |
| Development Workflow | Plan separa diseño/contratos y tareas; revisión verifica permisos, latencia y rutas principales. | PASS |

**Gate pre-diseño**: PASS. No se detectan excepciones a la constitución.

## Project Structure

### Documentation (this feature)

```text
specs/001-create-party-lobby/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── party-lobby.md
└── tasks.md                 # Lo genera $speckit-tasks
```

### Source Code (repository root)

```text
src/
├── app/
│   ├── core/
│   │   ├── auth/             # sesión y adaptador de identidad
│   │   ├── routing/          # rutas protegidas por sesión
│   │   └── backend/          # cliente y configuración pública de Supabase
│   ├── shared/               # componentes UI y utilidades compartidas
│   └── features/
│       └── party/
│           ├── domain/       # entidades, reglas, errores
│           ├── application/  # casos de uso y puertos
│           ├── data/         # adaptadores Supabase y simulado
│           └── presentation/ # formularios, join, lobby, facade Signals
└── environments/

supabase/
├── migrations/               # esquema, índices y políticas RLS
└── tests/                    # validación de políticas/operaciones

src/**/*.spec.ts              # pruebas unitarias y de presentación
```

**Structure Decision**: Proyecto Angular cliente con un solo backend Supabase. Las reglas
de negocio y contratos están en `features/party`; la integración de identidad es una
capacidad compartida. Las migraciones y reglas de autorización viven junto a la
configuración del backend para que el control de acceso pueda revisarse y versionarse.

## Design Decisions

- Las filas de PostgreSQL son fuente de verdad; eventos Realtime notifican cambios y
  no reemplazan lecturas de estado al reconectar.
- El anfitrión es `owner_id` de la cuenta autenticada. El backend valida cierre de lobby.
- La unión es idempotente por `(party_id, account_id)` y solo se permite en estado abierto.
- La creación reserva el código en el backend para evitar colisiones concurrentes.
- Se usa un canal Realtime privado y acotado por sala. La aplicación mantiene un adaptador
  simulado para unit tests y desarrollo sin credenciales.

## Constitution Check (post-design)

PASS. La arquitectura sigue los límites por feature, conserva el transporte detrás de
adaptadores y aplica controles de acceso en el backend. El QR no contiene datos sensibles.
No se añaden excepciones ni complejidad fuera del alcance. Las credenciales de proveedores
OAuth y la configuración del entorno se suministran durante la implementación/despliegue;
no forman parte del repositorio cliente.

## Complexity Tracking

No se registran violaciones a la constitución.
