# Tasks: Crear Salida y lobby

**Input**: Design documents from `specs/001-create-party-lobby/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Se incluyen tareas unitarias, de contrato y de integración para cumplir la constitución de Panitas y validar reglas de identidad, acceso y consistencia del lobby.

**Organization**: Las tareas están agrupadas por historia de usuario para permitir incrementos independientes después de completar la infraestructura compartida.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Puede ejecutarse en paralelo porque modifica archivos distintos y no depende de tareas incompletas.
- **[Story]**: Historia del `spec.md` correspondiente.
- Cada descripción nombra la ruta exacta que implementa o valida.

## Path Conventions

- Aplicación Angular en `src/`; configuración Supabase y migraciones en `supabase/`.
- Pruebas unitarias junto al código como `*.spec.ts`; pruebas Supabase en `supabase/tests/`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Crear el proyecto Angular PWA y preparar dependencias/configuración común.

- [x] T001 Inicializar Angular standalone con TypeScript estricto, PWA, scripts npm y configuración base en `package.json`, `angular.json`, `tsconfig.json` y `src/`.
- [ ] T002 [P] Configurar lint y formato del proyecto en `eslint.config.js` y `.prettierrc.json`.
- [x] T003 [P] Crear archivos de entorno con nombres de variables públicas de Supabase, excluyendo valores secretos, en `src/environments/environment.ts`, `src/environments/environment.development.ts` y `.gitignore`.
- [x] T004 [P] Crear rutas raíz, shell mobile-first y estilos base responsivos en `src/app/app.routes.ts`, `src/app/app.component.ts` y `src/styles.scss`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Infraestructura de identidad, autorización, backend y contratos compartidos que bloquea las historias.

- [x] T005 Configurar cliente Supabase con validación de URL/clave pública y manejo de configuración faltante en `src/app/core/backend/supabase.client.ts`.
- [x] T006 [P] Crear migración de perfil ligado a Auth, nombre visible y timestamps en `supabase/migrations/001_profiles.sql`, implementando `AccountProfile.account_id`, `AccountProfile.display_name` y `AccountProfile.created_at` según `data-model.md`.
- [x] T007 Implementar los puertos `AuthPort` y `PartyGateway`, los tipos compartidos y errores tipados del contrato en `src/app/features/party/application/party-gateway.ts`, `src/app/core/auth/auth.port.ts` y `src/app/features/party/domain/party-errors.ts`.
- [x] T008 Implementar adaptador de autenticación por correo/contraseña y OAuth Google/Facebook, sesión y actualización de nombre de perfil en `src/app/core/auth/supabase-auth.adapter.ts` y `src/app/core/auth/auth-session.service.ts`.
- [x] T009 Crear flujos de registro, inicio/cierre de sesión y completar nombre de perfil con estados de carga/error en `src/app/core/auth/auth.routes.ts`, `src/app/core/auth/sign-in.component.ts`, `src/app/core/auth/sign-up.component.ts` y `src/app/core/auth/profile-name.component.ts`.
- [x] T010 [P] Crear guardas de navegación que exijan sesión/perfil completo y mantengan la ruta de retorno en `src/app/core/auth/authenticated.guard.ts` y `src/app/core/auth/profile-complete.guard.ts`.
- [x] T011 Crear políticas RLS y pruebas que aseguren que cada cuenta solo modifica su perfil, sin exponer correo/tokens en el lobby, en `supabase/migrations/002_profile_policies.sql` y `supabase/tests/profile-policies.test.sql`.
- [x] T012 [P] Implementar adaptador simulado de Auth y Party para pruebas/desarrollo sin credenciales en `src/app/core/auth/mock-auth.adapter.ts` y `src/app/features/party/data/mock-party.adapter.ts`.
- [x] T013 [P] Añadir pruebas unitarias de validación de nombre de perfil y pruebas de contrato AuthPort para los adaptadores real/simulado en `src/app/core/auth/profile-validation.spec.ts` y `src/app/core/auth/auth-adapter.contract.spec.ts`.

**Checkpoint**: Angular arranca, la sesión/identidad funciona detrás de puertos y las políticas de perfil están definidas.

---

## Phase 3: User Story 1 - Crear una Salida (Priority: P1) 🎯 MVP

**Goal**: Una persona autenticada crea una Salida válida y obtiene código numérico y QR para invitar.

**Independent Test**: Con una cuenta completa, crear una Salida con todos los campos y descripción vacía; verificar datos, código, QR y que anfitrión aparece como primer participante. Datos inválidos no crean registros.

### Tests for User Story 1

- [x] T014 [P] [US1] Añadir pruebas unitarias de validación de nombre, moneda, fecha/hora y descripción en `src/app/features/party/domain/create-party.validation.spec.ts`.
- [x] T015 [P] [US1] Añadir prueba de integración de creación autenticada, reserva única de código y participación automática del anfitrión en `src/app/features/party/data/demo-party.adapter.spec.ts`.

### Implementation for User Story 1

- [x] T016 [US1] Definir tipos Party, fase, formulario de creación y reglas de validación puras en `src/app/features/party/domain/party.model.ts` y `src/app/features/party/domain/create-party.validation.ts`; seguir `data-model.md` para `Party.id`, `Party.owner_id`, `Party.name`, `Party.currency_code`, `Party.starts_at`, `Party.description`, `Party.room_code`, `Party.phase` y `Party.created_at`.
- [x] T017 [US1] Crear migración de Salida y participante anfitrión con índice de código único, restricciones e inserción atómica inicial en `supabase/migrations/003_create_party.sql`; aplicar las definiciones de `data-model.md` a `Party.id`, `Party.owner_id`, `Party.name`, `Party.currency_code`, `Party.starts_at`, `Party.description`, `Party.room_code`, `Party.phase`, `Party.created_at`, `PartyParticipant.party_id`, `PartyParticipant.account_id` y `PartyParticipant.joined_at`.
- [x] T018 [US1] Implementar operación transaccional de creación que derive propietario de Auth, reserve el código y cree al anfitrión como participante en `supabase/migrations/004_create_party_function.sql`; respetar `Party.owner_id`, `Party.room_code`, `Party.phase` y `PartyParticipant.account_id` de `data-model.md`.
- [x] T019 [US1] Implementar adaptador Supabase para crear Salida y devolver el resumen del contrato en `src/app/features/party/data/supabase-party.adapter.ts`; mapear campos y restricciones de `Party` en `data-model.md`.
- [x] T020 [US1] Implementar caso de uso CreateParty y estado de formulario con Signals en `src/app/features/party/application/create-party.use-case.ts` y `src/app/features/party/presentation/create-party.facade.ts`.
- [x] T021 [US1] Crear formulario mobile-first para nombre, moneda, fecha/hora y descripción opcional con errores por campo en `src/app/features/party/presentation/create-party.component.ts` y `src/app/features/party/presentation/create-party.component.html`.
- [x] T022 [P] [US1] Integrar librería cliente de QR y generar invitación `/join/{roomCode}` sin datos personales en `src/app/features/party/presentation/qr-code.component.ts` y `src/app/features/party/presentation/qr-code.spec.ts`.
- [x] T023 [US1] Conectar creación exitosa con lobby anfitrión y mostrar datos de Salida, código y QR en `src/app/features/party/presentation/party.routes.ts` y `src/app/features/party/presentation/party-lobby.component.ts`.

**Checkpoint**: US1 es utilizable independientemente para crear la sala y mostrar la invitación.

---

## Phase 4: User Story 2 - Compartir y unirse a una sala (Priority: P1)

**Goal**: Una cuenta autenticada puede entrar desde QR o código y aparecer una sola vez con su nombre de perfil.

**Independent Test**: Con dos cuentas completas, entrar por código y QR; confirmar rechazo de código inválido/cerrado, rechazo de perfil incompleto y ausencia de participantes duplicados tras reintento.

### Tests for User Story 2

- [x] T024 [P] [US2] Añadir pruebas unitarias de validación/formato del código y de transición de ingreso solo en fase abierta en `src/app/features/party/domain/join-party.spec.ts`.
- [x] T025 [P] [US2] Añadir pruebas de integración para código inexistente, sala cerrada, cuenta repetida e incorporación idempotente en `src/app/features/party/data/supabase-party-join.integration.spec.ts`.

### Implementation for User Story 2

- [x] T026 [US2] Implementar ruta pública de entrada por código y lookup limitado a salas abiertas en `src/app/app.routes.ts` y `src/app/features/party/data/supabase-party.adapter.ts`; aplicar `Party.room_code` y `Party.phase` de `data-model.md`.
- [x] T027 [US2] Implementar operación backend atómica de unión que verifique sesión, perfil completo, fase abierta e idempotencia en `supabase/migrations/005_join_party_function.sql`; aplicar `PartyParticipant.party_id`, `PartyParticipant.account_id` y `PartyParticipant.joined_at` de `data-model.md`.
- [x] T028 [US2] Añadir validación/lectura del nombre de perfil y errores recuperables de código inexistente, cerrada, perfil incompleto y sesión requerida en `src/app/features/party/application/party.use-cases.ts` y `src/app/features/party/domain/party.model.ts`.
- [x] T029 [US2] Crear pantalla de ingreso por código con navegación a autenticación y retorno a la sala solicitada en `src/app/features/party/presentation/party-home.component.ts` y `src/app/features/party/presentation/party-home.component.html`.
- [x] T030 [US2] Conectar QR con ruta de ingreso, reanudar destino después de iniciar sesión y mostrar confirmación de incorporación en `src/app/features/party/presentation/party-home.component.ts` y `src/app/app.routes.ts`.
- [x] T031 [US2] Añadir políticas RLS de lectura de sala y lista solo para miembros autorizados, protegiendo datos de identidad en `supabase/migrations/006_party_read_policies.sql` y `supabase/tests/party-owner-policies.test.sql`.

**Checkpoint**: US1 y US2 permiten crear y compartir una sala con ingreso único por cuenta.

---

## Phase 5: User Story 3 - Ver lobby y cerrar ingresos (Priority: P2)

**Goal**: Los participantes ven roster/contador sincronizados; solo el anfitrión puede cerrar el ingreso y avanzar a configuración de pesos.

**Independent Test**: Dos clientes autenticados ven la misma lista/contador; el cliente invitado no puede cerrar por UI ni backend; el anfitrión cierra y todos reciben fase siguiente; un cliente reconectado recupera el snapshot sin duplicados.

### Tests for User Story 3

- [x] T032 [P] [US3] Añadir pruebas unitarias de conteo derivado, estado de conexión y transición de lobby en `src/app/features/party/presentation/party-lobby.facade.spec.ts`.
- [x] T033 [P] [US3] Añadir pruebas de lectura RLS, cierre host-only y rechazo de unión después del cierre en `supabase/tests/party-owner-policies.test.sql` y `src/app/features/party/data/demo-party.adapter.spec.ts`.
- [x] T034 [P] [US3] Añadir pruebas de componente para render de roster, igualdad de contador, estado vacío, carga/error y botón visible solo a anfitrión en `src/app/features/party/presentation/party-lobby.component.spec.ts`.

### Implementation for User Story 3

- [x] T035 [US3] Implementar consulta de snapshot y canal Realtime privado por sala con resuscripción y relectura autoritativa al reconectar en `src/app/features/party/data/supabase-party-realtime.adapter.ts`; mapear `Party.phase` y campos de `PartyParticipant` según `data-model.md`.
- [x] T036 [US3] Implementar operación atómica de cierre que verifique `owner_id`, cambie fase y rechace nuevas uniones en `supabase/migrations/007_close_party_function.sql`; seguir `Party.owner_id`, `Party.phase` y `PartyParticipant.party_id` de `data-model.md`.
- [x] T037 [US3] Añadir política RLS de actualización de fase solo para propietario y pruebas de permisos en `supabase/migrations/008_party_owner_policies.sql` y `supabase/tests/party-owner-policies.test.sql`; proteger `Party.owner_id` y `Party.phase` conforme a `data-model.md`.
- [x] T038 [US3] Implementar facade de lobby con Signals para snapshot, lista, contador derivado, fase, rol y errores de conexión en `src/app/features/party/presentation/party-lobby.facade.ts`.
- [x] T039 [US3] Implementar vista mobile-first de sala con QR/código, datos de Salida, roster, contador, reconexión y estado de acceso cerrado en `src/app/features/party/presentation/party-lobby.component.ts` y `src/app/features/party/presentation/party-lobby.component.html`.
- [x] T040 [US3] Implementar acción del anfitrión para cerrar ingreso y enrutar todos los miembros a la configuración de pesos al recibir fase `WEIGHT_CONFIGURATION` en `src/app/features/party/presentation/party-lobby.component.ts` y `src/app/features/party/presentation/party.routes.ts`.

**Checkpoint**: Las tres historias cumplen el flujo de especificación, con permisos backend y recuperación del lobby.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Verificar criterios compartidos de producto, accesibilidad y despliegue local.

- [x] T041 [P] Añadir textos/estados accesibles para formularios, QR, carga, conexión perdida y errores en `src/app/features/party/presentation/` y `src/app/core/auth/`.
- [x] T042 [P] Revisar que QR solo contiene ruta/código y que variables/configuración no incluyen claves privilegiadas en `src/app/features/party/presentation/party-invitation.component.ts`, `src/app/core/backend/supabase.client.ts` y `.gitignore`.
- [ ] T043 Ejecutar y documentar los escenarios de `quickstart.md`, verificar criterios SC-001–SC-006 y registrar resultados en `specs/001-create-party-lobby/quickstart.md`.
- [x] T044 Revisar que guía de configuración de OAuth y variables de entorno permite configurar Google, Facebook y Supabase sin comprometer secretos en `specs/001-create-party-lobby/quickstart.md` y `.env.example`.

---

## Phase 7: Authenticated Home and Compact Navigation

**Purpose**: Align the implemented screens with the updated login-first and mobile navigation requirements.

- [x] T045 Update `spec.md` for Login-first access, Inicio summaries, fixed Bottom Nav, compact all-day party creation, and invitation sharing.
- [x] T046 Start unauthenticated users on Login with a discrete register link; add authenticated Inicio and Perfil views in `src/app/features/party/presentation/party-home.component.ts` and `.html`.
- [x] T047 Add account party summaries to `PartyGateway` demo and Supabase adapters for Inicio quick links, active/recent counts, and recent activity.
- [x] T048 Replace creation inputs with name, default-today date, and optional time; preserve all-day entries in `src/app/features/party/presentation/party-home.component.html`.
- [x] T049 Add native Web Share with clipboard fallback for room invitations in `src/app/features/party/presentation/party-home.component.ts`.
- [x] T050 Replace verbose cards with compact papercraft elements and a fixed safe-area-aware three-button Bottom Nav in `src/app/features/party/presentation/party-home.component.scss`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Sin dependencias; crea la base Angular.
- **Foundational (Phase 2)**: Depende de Setup; bloquea todas las historias.
- **US1 (Phase 3)**: Depende de Foundation; produce Party, anfitrión participante, código y QR.
- **US2 (Phase 4)**: Depende de Foundation y del Party/code creado por US1 para integración completa; lookup/join puede probarse con fixtures aislados.
- **US3 (Phase 5)**: Depende del modelo y adaptador Party de US1/US2 para flujo extremo a extremo.
- **Polish (Phase 6)**: Depende de las historias que se entreguen.

### User Story Dependencies

- **US1 (P1)**: tras Foundation; primera entrega MVP.
- **US2 (P1)**: tras Foundation; funcionalidad del caso de uso de creación/invitación de US1 es necesaria para integración final, aunque el caso de unión se prueba aislado.
- **US3 (P2)**: tras las operaciones y entidades Party de US1/US2; extiende el lobby iniciado por US1 y la lista creada por US2.

### Parallel Opportunities

- Setup: T002, T003 y T004 se pueden realizar en paralelo después de iniciar el workspace (T001).
- Foundation: T006, T010, T012 y T013 pueden avanzar en paralelo tras definir estructura/puertos; T011 depende de T006.
- US1: T014 y T015 se pueden preparar en paralelo; T021 y T022 son archivos distintos una vez disponibles los tipos/contracts.
- US2: T024 y T025 se pueden preparar en paralelo; UI de código puede avanzar con adaptador simulado mientras se completa la función backend.
- US3: T032, T033 y T034 son pruebas separadas; policy, realtime adapter y facade se pueden desarrollar en paralelo una vez estén definidos Party y Participant.
- US1, US2 y US3 no deben integrarse en paralelo contra los mismos archivos; el orden de fases reduce conflictos de migraciones y contratos.

## Parallel Example: User Story 1

```text
T014: Validaciones unitarias en src/app/features/party/domain/create-party.validation.spec.ts
T015: Creación y anfitrión miembro en src/app/features/party/data/demo-party.adapter.spec.ts
T022: QR en src/app/features/party/presentation/qr-code.component.ts
```

## Implementation Strategy

### MVP First (User Story 1)

1. Completar Setup y Foundation.
2. Completar US1: alta de cuenta, creación de Salida y QR.
3. Validar independientemente creación, validación, perfil anfitrión y acceso QR.
4. Continuar a US2 para ingreso de invitados y después US3 para colaboración en tiempo real.

### Incremental Delivery

1. Setup + Foundation crean esqueleto Angular, Auth y reglas base.
2. US1 permite al anfitrión crear y compartir la invitación.
3. US2 permite a otros titulares de cuenta entrar con código o QR.
4. US3 entrega sincronización, reconexión y cierre de ingreso protegido.
5. Polish valida criterios y configuración de proveedores.

## Notes

- Los campos y restricciones de datos se definen en `data-model.md`; las tareas de esquema/casos de uso citan cada campo restringido.
- `[P]` significa archivos separados y sin dependencia incompleta; las pruebas se incluyen por la constitución técnica.
- `tasks.md` describe trabajo futuro; no se ejecutaron implementaciones ni pruebas durante su generación.
