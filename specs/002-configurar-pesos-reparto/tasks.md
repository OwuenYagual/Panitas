---
description: "Tareas ejecutables para configurar pesos de reparto de una Salida"
---

# Tasks: Configurar pesos de reparto

**Input**: Documentos de `specs/002-configurar-pesos-reparto/`.

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contratos](./contracts/party-weights.md), [quickstart.md](./quickstart.md).

**Tests**: La constitución, principios III–IV y Development Workflow, exige pruebas de reglas afectadas. El plan también exige pruebas de contratos, SQL y comportamiento observable; se incluyen antes de la implementación correspondiente. No añadir pruebas de importes, gastos o liquidaciones fuera del alcance.

**Organization**: Infraestructura compartida primero; tres incrementos verificables US1, US2 y US3, todos P1. No implementar ni marcar tareas completadas durante la generación de este archivo.

## Format: `[ID] [P?] [Story] Description`

- `[P]` identifica tareas sobre archivos distintos que pueden ejecutarse juntas cuando sus prerrequisitos indicados están completos; no autoriza ejecutar tareas dependientes antes de tiempo.
- `[US1]`, `[US2]` y `[US3]` corresponden exactamente a las historias de spec.md.
- IDs globales secuenciales. Todos los caminos de código son relativos a la raíz del proyecto.

## Path Conventions

- Módulo existente: `src/app/features/party/{domain,application,data,presentation}/`.
- Integración de proveedores: `src/app/app.config.ts`.
- Backend: `supabase/migrations/` y `supabase/tests/`.
- Evidencia y documentos: `specs/002-configurar-pesos-reparto/`.
- Las referencias `data-model.md: Entity.field` dentro de tareas resuelven al documento enlazado arriba. Los nombres españoles de entidades y las variantes single/pair son los encabezados y filas canónicos del modelo; no se introduce un modelo alternativo.

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Preparar dependencia y fixtures sin regenerar la aplicación existente.

- [X] T001 Añadir Angular CDK compatible con Angular 22 a `package.json` y fijar su resolución en `pnpm-lock.yaml`, conforme a `research.md` §2, sin instalar Angular Material ni actualizar dependencias ajenas.
- [X] T002 [P] Crear fixtures reutilizables de cuentas y Salidas abiertas/cerradas con 1, 3, 6 y 50 integrantes en `src/app/features/party/testing/party-weights.fixtures.ts`; incluir nombres iguales/largos, iniciales, pares con antecedentes y revisiones distintas, usando UUID válidos en los fixtures nuevos sin modificar identidades históricas demo.

**Checkpoint**: Dependencia resuelta y fixtures listos; ningún comportamiento de producción nuevo.

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Contratos, reglas de integridad y persistencia compartidos por las tres historias. El backend completo se prepara aquí porque carga, recuperación y confirmación usan el mismo agregado; US3 entrega el flujo de aplicación/UI de confirmación.

**Blocking**: Completar T003–T018 antes de las historias. Las oleadas paralelas se detallan al final.

- [X] T003 Definir tipos estrictos y errores de dominio en `src/app/features/party/domain/party-weights.model.ts`, citando `data-model.md: Participante de la vista.accountId`, `Participante de la vista.displayName`, `Participante de la vista.joinedAt`, `Participante de la vista.avatarUrl`; `data-model.md: WeightBlock (single).kind`, `WeightBlock (single).accountId`, `WeightBlock (single).weight`, `WeightBlock (pair).kind`, `WeightBlock (pair).members`, `WeightBlock (pair).weight`, `WeightBlock (miembro de pair).accountId`, `WeightBlock (miembro de pair).previousWeight`; `data-model.md: WeightConfiguration.partyId`, `WeightConfiguration.revision`, `WeightConfiguration.blocks`, `WeightConfiguration.confirmedAt`, `WeightConfiguration.confirmedBy`, `WeightConfiguration.lastRequestId`, `WeightConfiguration.lastExpectedRevision`; y `data-model.md: WeightsSnapshot.partyId`, `WeightsSnapshot.ownerId`, `WeightsSnapshot.phase`, `WeightsSnapshot.participants`, `WeightsSnapshot.configuration`; excluir metadatos privados del DTO público.
- [X] T004 Definir token `PARTY_WEIGHTS_GATEWAY`, interfaz, comandos y eventos de conexión/error en `src/app/features/party/application/party-weights.gateway.ts`, siguiendo `contracts/party-weights.md` §Puerto de aplicación, y disponer errores tipados sin importar Angular en las reglas de dominio.
- [X] T005 [P] Escribir pruebas de integridad de snapshot y agregado en `src/app/features/party/domain/party-weights.validation.spec.ts`: forma externa desconocida, fase, identidad, duplicados/ausencias/cuentas ajenas, pesos no representables, pares inválidos y configuración vacía; usar fixtures de T002 y contratos de T003.
- [X] T006 Implementar validación runtime, configuración inicial ordenada y funciones de proyección pública en `src/app/features/party/domain/party-weights.rules.ts`; aplicar `data-model.md: WeightConfiguration.blocks`, `WeightConfiguration.revision`, `WeightConfiguration.confirmedAt` y `WeightsSnapshot.phase` con todas las invariantes de §Invariantes de validación y el orden de §Inicialización y compatibilidad; los datos corruptos producen error y nunca reinicio silencioso.
- [X] T007 [P] Escribir pruebas de exclusión, errores de almacenamiento y conservación de otras Salidas en `src/app/features/party/data/demo-party.store.spec.ts`, incluyendo escritores intercalados, falta de Web Locks y JSON corrupto; inyectar un coordinador determinista para la sección crítica real.
- [X] T008 Extraer `src/app/features/party/data/demo-party.store.ts` y adaptar `src/app/features/party/data/demo-party.adapter.ts` para que create/join/close y futuras confirmaciones compartan el lock global exclusivo y relean dentro de él; proyectar explícitamente PartySummary, emitir notificaciones solo tras guardar y conservar almacenamiento demo válido antiguo según `research.md` §6.
- [X] T009 [P] Escribir pruebas compartidas del puerto con fixtures y dobles de red en `src/app/features/party/data/party-weights.adapters.contract.spec.ts`: lectura coherente, autorización, guardado completo, reintento idéntico, revisión obsoleta, errores tipados, reinicio/reapertura, corrupción y cleanup; preparar su ejecución contra demo y Supabase con transporte simulado.
- [X] T010 [P] Crear pruebas pgTAP aisladas con rollback en `supabase/tests/party-weights.test.sql` para lectura miembro/externo, prohibición de escritura directa, cierre idempotente, inicialización/backfill, validación completa de bloques, permisos de RPC, revisión e idempotencia; seguir el contrato antes de crear las funciones nuevas.
- [X] T011 Crear tabla, checks, FK, RLS de lectura y publicación Realtime en `supabase/migrations/009_party_weight_configurations.sql` según `data-model.md: WeightConfiguration.partyId`, `WeightConfiguration.revision`, `WeightConfiguration.blocks`, `WeightConfiguration.confirmedAt`, `WeightConfiguration.confirmedBy`, `WeightConfiguration.lastRequestId`, `WeightConfiguration.lastExpectedRevision` y `WeightConfiguration.lastPayloadHash` (§Persistencia real y metadatos internos); revocar escrituras directas y no exponer el hash al cliente.
- [X] T012 Crear en `supabase/migrations/010_party_weights_functions.sql` el helper privado de validación, lectura de snapshot coherente y reemplazo de close_party que inicializa conjuntamente fase/configuración; coordinar el backfill de Salidas ya cerradas sin sobrescribir existentes, según `data-model.md: WeightsSnapshot.partyId`, `WeightsSnapshot.ownerId`, `WeightsSnapshot.phase`, `WeightsSnapshot.participants`, `WeightsSnapshot.configuration` y §Inicialización y compatibilidad; mantener el orden de bloqueo parties/configuración.
- [X] T013 Completar `confirm_party_weights` en `supabase/migrations/010_party_weights_functions.sql` con actor autenticado, validación integral, CAS, escritura conjunta y respuesta coherente según `contracts/party-weights.md` §Confirmación Supabase; aplicar `data-model.md: WeightConfiguration.revision`, `WeightConfiguration.confirmedAt`, `WeightConfiguration.confirmedBy`, `WeightConfiguration.lastRequestId`, `WeightConfiguration.lastExpectedRevision`, `WeightConfiguration.lastPayloadHash`; reconocer reintento idéntico antes de comparar revisión y rechazar reutilización distinta del requestId; asegurar search_path, nombres calificados y EXECUTE solo a authenticated.
- [X] T014 Implementar lectura, inicialización antigua y confirmación de `src/app/features/party/data/demo-party-weights.adapter.ts` con AuthPort y store de T008, misma semántica transaccional/idempotente que SQL y proyección pública validada; aplicar `data-model.md: WeightConfiguration.blocks`, `WeightConfiguration.revision`, `WeightConfiguration.confirmedAt`, `WeightConfiguration.confirmedBy`, `WeightConfiguration.lastRequestId`, `WeightConfiguration.lastExpectedRevision`, `WeightConfiguration.lastPayloadHash` sin guardar borradores ni porcentajes.
- [X] T015 [P] Implementar lectura/confirmación autenticadas, validación de respuestas y mapeo de errores en `src/app/features/party/data/supabase-party-weights.adapter.ts`, siguiendo `contracts/party-weights.md` §Lectura Supabase, §Confirmación Supabase y §Errores; no reutilizar la lectura paralela incoherente del lobby ni mostrar SQL crudo.
- [X] T016 Añadir observación demo con BroadcastChannel/storage y respaldo sin solapamientos en `src/app/features/party/data/demo-party-weights.adapter.ts`, emitiendo snapshots y conexión/error del puerto, con cierre de listeners y protección contra callbacks tardíos según `contracts/party-weights.md` §Observación y versiones.
- [X] T017 [P] Añadir suscripción Realtime filtrada, refresco completo, respaldo periódico y recuperación en `src/app/features/party/data/supabase-party-weights.adapter.ts` según `contracts/party-weights.md` §Observación y versiones, incluyendo refresco pendiente tras lectura ocupada, estados de conexión y cleanup de socket/heartbeat/timers.
- [X] T018 Registrar los adaptadores de pesos junto al modo de lobby en `src/app/app.config.ts` y actualizar regresiones del store en `src/app/features/party/data/demo-party.adapter.spec.ts`; ejecutar las pruebas de T005/T007/T009/T010 disponibles y registrar resultados o dependencias externas pendientes en `specs/002-configurar-pesos-reparto/validation.md`.

**Checkpoint**: El puerto puede cargar/observar/confirmar un agregado válido en ambos modos, sin UI nueva; SQL y demo preservan las mismas invariantes. La falta de entorno SQL se registra, no se presenta como prueba aprobada.

## Phase 3: User Story 1 - Ajustar pesos en una sola lista (Priority: P1) — MVP visual

**Goal**: Sustituir el lobby cerrado por la lista única y ajustar pesos individuales directamente.

**Independent Test**: Cerrar una Salida con tres personas, verificar tres identidades una sola vez, ajustar un peso y comprobar mínimo, nombres e iniciales; no necesita crear pares ni confirmar para demostrar esta historia.

### Tests for User Story 1

- [X] T019 [P] [US1] Añadir pruebas de cambio individual, mínimo, desbordamiento y conservación de otros bloques en `src/app/features/party/domain/party-weights.rules.spec.ts`, cubriendo FR-003/FR-004 con entradas normales y límites.
- [X] T020 [P] [US1] Crear pruebas observables de fila, avatar/iniciales, nombres repetidos, controles, carga fallida y consulta de invitado en `src/app/features/party/presentation/party-weights.component.spec.ts` con el puerto simulado; comprobar que no se exige confirmación para editar el borrador.
- [X] T021 [P] [US1] Actualizar regresión cierre/lobby en `src/app/features/party/presentation/party-home.component.spec.ts` para exigir ramas excluyentes, desaparición de QR/invitación/roster previo y una sola aparición por identidad tanto al cerrar como al reabrir una Salida cerrada.

### Implementation for User Story 1

- [X] T022 [US1] Implementar incremento/decremento individual inmutables en `src/app/features/party/domain/party-weights.rules.ts`, aplicando `data-model.md: WeightBlock (single).weight` y §Invariantes de validación; devolver el estado sin cambios ante operación inválida sin alterar otros bloques.
- [X] T023 [US1] Crear carga y edición local de `src/app/features/party/presentation/party-weights.facade.ts` con Signals y scope de componente, aplicando `data-model.md: Estado de edición.baseSnapshot`, `Estado de edición.draftBlocks`, `Estado de edición.baseRevision`, `Estado de edición.status`, `Estado de edición.dirty`, `Estado de edición.connection`; controlar propietario, errores recuperables, cambios de Salida y descarte de lecturas tardías, sin persistir borradores.
- [X] T024 [US1] Crear `src/app/features/party/presentation/party-weights.component.ts` y `src/app/features/party/presentation/party-weights.component.html` con standalone, @if/@for, filas por identidad y controles directos; proyectar `data-model.md: Participante de la vista.accountId`, `Participante de la vista.displayName`, `Participante de la vista.joinedAt`, `Participante de la vista.avatarUrl` sin añadir carga de fotos ni duplicar personas; ocultar edición a invitados y comunicar el límite representacional.
- [X] T025 [US1] Integrar ramas lobby/pesos en `src/app/features/party/presentation/party-home.component.html` y `src/app/features/party/presentation/party-home.component.ts`, manteniendo contexto de Salida y barra inferior, destruyendo la facade al salir y esperando el refresco de cierre para no dejar errores asíncronos sin manejar.
- [X] T026 [US1] Estilizar filas compactas y controles táctiles en `src/app/features/party/presentation/party-weights.component.scss` con bordes/sombras del producto, identidad multilinea y reserva inferior para navegación/safe areas; verificar T019–T021 y registrar el checkpoint US1 en `specs/002-configurar-pesos-reparto/validation.md`.

**Checkpoint**: US1 demostrable por sí sola con el flujo real de cierre y sin lista duplicada. Es el MVP de revisión visual/ajuste; la entrega completa aún requiere US2 y US3.

## Phase 4: User Story 2 - Unir y separar un par compartido (Priority: P1)

**Goal**: Fusionar dos individuales en un par reversible, mediante arrastre o selección en la misma lista.

**Independent Test**: A=2x, B=3x y C=1x; arrastrar A sobre B, verificar par compartido, ajustar su peso y separar recuperando antecedentes. Repetir sin arrastre; no necesita persistir para comprobar esta historia.

### Tests for User Story 2

- [X] T027 [P] [US2] Ampliar `src/app/features/party/domain/party-weights.rules.spec.ts` con unión/separación y proporciones racionales: orden destino/fuente, antecedentes, ajustes compartidos, cuentas duplicadas, self-pair, terceros, suma exacta y valores grandes que desbordan una suma Number pero no cada peso.
- [X] T028 [P] [US2] Ampliar `src/app/features/party/presentation/party-weights.component.spec.ts` con destino válido/inválido, arrastre cancelado, par no arrastrable, Unir/Elegir/Cancelar/Escape, foco, anuncios y ausencia de roster secundario; no confundir estas pruebas con validación geométrica en navegador.

### Implementation for User Story 2

- [X] T029 [US2] Implementar unión, separación, ajuste de par y racionales BigInt en `src/app/features/party/domain/party-weights.rules.ts` según `data-model.md: WeightBlock (pair).members`, `WeightBlock (pair).weight`, `WeightBlock (miembro de pair).accountId`, `WeightBlock (miembro de pair).previousWeight` y §Proporciones exactas; preservar orden de bloques y derivar proporciones sin persistir decimales.
- [X] T030 [US2] Añadir selección y acciones de par a `src/app/features/party/presentation/party-weights.facade.ts`, citando `data-model.md: Estado de edición.joinSourceAccountId` y `Estado de edición.draftBlocks`; unificar operaciones de drag y selección, invalidar fuente al cambiar contexto y respetar permisos/estado.
- [X] T031 [US2] Integrar CDK drag/drop por fila individual en `src/app/features/party/presentation/party-weights.component.ts` y `src/app/features/party/presentation/party-weights.component.html` según `contracts/party-weights.md` §Contrato de UI: handle, conexiones elegibles, sortingDisabled, validación por accountId y drop efectivo sobre destino; no utilizar reordenamiento de arrays por índices.
- [X] T032 [US2] Añadir bloque de par, controles compartidos, Separar y alternativa Unir/Elegir/Cancelar en `src/app/features/party/presentation/party-weights.component.html` y `src/app/features/party/presentation/party-weights.component.ts`, con etiquetas cortas, región aria-live, foco al resultado y Escape sin mutación; conservar una sola lista y deshabilitar agrupaciones no elegibles.
- [X] T033 [US2] Diseñar cinta masking tape, preview y destino resaltado en `src/app/features/party/presentation/party-weights.component.scss`, haciendo la decoración no interactiva y manteniendo legibilidad, botones y scroll táctil; ejecutar T027/T028 y registrar la comprobación de arrastre real y alternativa en `specs/002-configurar-pesos-reparto/validation.md`.

**Checkpoint**: US1+US2 permiten ajustar, unir y separar sin duplicar identidades, con mitades exactas y la misma operación accesible sin arrastre.

## Phase 5: User Story 3 - Confirmar el reparto (Priority: P1)

**Goal**: Guardar la configuración visible, recuperar el estado confirmado y resolver fallos/concurrencia sin pérdida silenciosa.

**Independent Test**: Confirmar partes iguales sin editar; luego confirmar par 1x y persona 2x, reabrir y consultar como invitado; comprobar reintento idéntico y conflicto desde otra sesión.

### Tests for User Story 3

- [X] T034 [P] [US3] Crear pruebas de casos de uso en `src/app/features/party/application/party-weights.use-cases.spec.ts`: autenticación, propietario, conjunto/fase válidos, comando completo e identidad de reintento; no depender de backend vivo.
- [X] T035 [P] [US3] Crear pruebas de máquina de estados en `src/app/features/party/presentation/party-weights.facade.spec.ts`: doble envío, respuesta perdida, evento propio antes de respuesta, revisión vieja/igual/superior, conflicto conservando draft, edición tras fallo y descarte explícito del pendingRequest, recarga y callbacks tras destrucción.
- [X] T036 [P] [US3] Añadir harness de concurrencia real de dos conexiones en `supabase/tests/party-weights-concurrency.ps1`, usando PANITAS_TEST_DB_URL y fixtures aislados con limpieza verificada; cubrir dos confirmaciones a la misma revisión y carrera join/close, comprobando estado final e idempotencia sin divulgar credenciales ni tocar Salidas ajenas de prueba.
- [X] T037 [US3] Ampliar `src/app/features/party/presentation/party-weights.component.spec.ts` con Confirmar reparto sin cambios, payload visible, bloqueo completo mientras envía, éxito solo tras guardar, fallo/reintento, Cargar reparto y consulta sin confirmación del invitado.

### Implementation for User Story 3

- [X] T038 [US3] Implementar carga/confirmación de casos de uso en `src/app/features/party/application/party-weights.use-cases.ts` sobre el puerto, validando sesión/contexto y agregado; aplicar `data-model.md: WeightConfiguration.blocks`, `WeightsSnapshot.ownerId`, `WeightsSnapshot.phase` y §Invariantes de validación antes del envío, sin confiar en identidad proporcionada por UI.
- [X] T039 [US3] Completar confirmación, reintentos y conflictos en `src/app/features/party/presentation/party-weights.facade.ts`, citando `data-model.md: Estado de edición.pendingRequest.requestId`, `Estado de edición.pendingRequest.expectedRevision`, `Estado de edición.pendingRequest.blocks`, `Estado de edición.status`, `Estado de edición.baseSnapshot`, `Estado de edición.baseRevision`, `Estado de edición.draftBlocks`, `Estado de edición.dirty`, `Estado de edición.connection`; reconocer envío propio, ignorar revisiones antiguas y preservar borrador ante revisión ajena; si el usuario edita tras un fallo ambiguo, descartar explícitamente la operación pendiente y crear un request nuevo con reconciliación de versión antes de guardar otro contenido.
- [X] T040 [US3] Añadir Confirmar reparto al final, estado de envío, Reparto confirmado, errores breves y Cargar reparto en `src/app/features/party/presentation/party-weights.component.ts` y `src/app/features/party/presentation/party-weights.component.html`; bloquear todas las mutaciones al enviar/conflicto y nunca presentar éxito optimista.
- [X] T041 [US3] Integrar recuperación del reparto confirmado y cambio de rol/Salida en `src/app/features/party/presentation/party-home.component.spec.ts` y `src/app/features/party/presentation/party-weights.facade.spec.ts`; comprobar que reabrir no reinicia pares/antecedentes y que invitados no reciben borradores sin confirmar.
- [ ] T042 [US3] Ejecutar contratos, pruebas SQL y harness concurrente de `supabase/tests/party-weights-concurrency.ps1` en entorno desechable, y registrar en `specs/002-configurar-pesos-reparto/validation.md` revisiones finales, dos escritores demo, respuesta perdida y tiempo de actualización de invitado con Realtime/fallback; indicar expresamente escenarios no ejecutados.

**Checkpoint**: US3 permite confirmar individuos sin requerir gestos de US2; el escenario completo con pares se valida sobre la integración US1+US2+US3. No se introduce pantalla posterior ni cálculos monetarios.

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Cerrar evidencias y regresiones del flujo completo.

- [ ] T043 Revisar y corregir diseño a 320/390 px, zoom/texto ampliado, nombres largos y 50 participantes en `src/app/features/party/presentation/party-weights.component.scss` y, si el solapamiento proviene del shell, `src/app/features/party/presentation/party-home.component.scss`; adjuntar referencias de capturas y resultados en `specs/002-configurar-pesos-reparto/validation.md` sin aumentar presupuestos para esconder regresiones.
- [X] T044 Ejecutar `pnpm test --watch=false` y `pnpm build` usando `package.json`, corregir fallos de la funcionalidad y registrar resultados, límites y revisión constitucional final en `specs/002-configurar-pesos-reparto/validation.md`; comprobar que los DTO no serializan BigInt ni metadatos privados y que no hay nuevas incorporaciones tras cierre.
- [X] T045 [P] Actualizar `README.md` y `specs/002-configurar-pesos-reparto/quickstart.md` con las rutas/órdenes realmente implementadas, requisitos demo, migraciones y ejecución del harness de concurrencia; separar resultados comprobados de procedimientos pendientes.
- [ ] T046 Ejecutar los escenarios de `specs/002-configurar-pesos-reparto/quickstart.md` y completar trazabilidad SC-001–SC-008 en `specs/002-configurar-pesos-reparto/validation.md`; medir la prueba de usuarios para SC-003 solo con participantes disponibles y, si no se realiza, dejarla pendiente explícita sin inventar resultados ni contactar terceros sin autorización.

**Checkpoint**: Evidencia verificable del alcance solicitado. Marcar cada tarea solo al completarla; no dar por aprobadas pruebas SQL, navegador o usuarios que no se hayan ejecutado.

## Dependencies & Execution Order

### Phase Dependencies

1. Setup: T001 y T002 pueden ejecutarse juntas.
2. Foundation: T003 -> T004; T005 -> T006; T007 -> T008; T009/T010 fijan contratos antes de adaptadores/RPC. T011 -> T012 -> T013; T006+T008+T009 -> T014; T004+T006+T009 -> T015. T014 -> T016 y T015 -> T017. T018 integra cuando ambas ramas están completas.
3. US1: todas las bases listas; pruebas T019/T020/T021 en paralelo, después T022 -> T023 -> T024 -> T025 -> T026.
4. US2: usar US1 integrado; pruebas T027/T028 en paralelo, después T029 -> T030 -> T031 -> T032 -> T033.
5. US3: backend contractual ya existe. T034/T035/T036 pueden prepararse tras foundation sin editar archivos de US1/US2; T037 y cambios UI/facade esperan US2 para evitar conflictos. Después T038 -> T039 -> T040 -> T041 -> T042.
6. Polish: T043/T044 después de las historias; T045 puede avanzar en paralelo a la revisión sin editar validation.md; T046 cierra resultados después de reunir evidencias.

### User Story Dependencies

```text
Setup -> Foundation -> US1 (lista/ajuste) -> US2 (pares) -> US3 (confirmación integrada) -> Polish
                   \-> pruebas/casos de uso aislados US3 pueden adelantarse
```

US1 se demuestra sin pares ni guardado; US2 se verifica con un snapshot de fixture sin confirmación; US3 valida confirmación de individuos con fixtures sin depender del gesto de arrastre. La secuencia recomendada evita modificar simultáneamente component/facade/rules compartidos. No prometer independencia de implementación entre historias que usan los mismos archivos.

### Within Each User Story

Pruebas de contrato/comportamiento -> reglas/casos de uso -> facade -> UI -> integración/validación. Los tests deben demostrar la ausencia del comportamiento esperado antes de su implementación; nunca introducir una prueba que pase sin ejercitar el requisito.

### Parallel Opportunities

- T001 / T002: dependencia y fixtures, sin archivos compartidos.
- Después de T004: T005 / T007 / T009 / T010, cuatro archivos de pruebas independientes.
- Después de reglas/contratos: rama SQL T011–T013, store/demo T008/T014 y transporte Supabase T015 pueden desarrollarse por separado; unir solo en T018.
- T016 / T017: observers de adaptadores distintos, con implementaciones base listas.
- US1: T019 / T020 / T021; US2: T027 / T028; US3: T034 / T035 / T036.
- No paralelizar cambios de distintas historias en party-weights.rules.ts, party-weights.facade.ts, component ni validation.md.

## Parallel Example: User Story 1

Tras foundation, ejecutar juntas T019 (`domain/party-weights.rules.spec.ts`), T020 (`presentation/party-weights.component.spec.ts`) y T021 (`presentation/party-home.component.spec.ts`). Después realizar los cambios de producción en el orden de la fase.

## Parallel Example: User Story 2

Tras US1, ejecutar juntas T027 (`domain/party-weights.rules.spec.ts`) y T028 (`presentation/party-weights.component.spec.ts`). Las reglas y la presentación se implementan después de fijar esos casos, sin escritores simultáneos del mismo componente.

## Parallel Example: User Story 3

Tras foundation, ejecutar juntas T034 (`application/party-weights.use-cases.spec.ts`), T035 (`presentation/party-weights.facade.spec.ts`) y T036 (`supabase/tests/party-weights-concurrency.ps1`). Estas tareas no tocan los mismos archivos; integrar T037–T042 después de US2.

## Implementation Strategy

### MVP First

Completar setup + foundation + US1 y demostrar la lista única/ajuste. Este es un MVP visual y no una entrega completa del requisito de confirmar. Mantener la planificación de pares y confirmación como parte del mismo alcance autorizado.

### Incremental Delivery

1. Base común: modelos, validación y backend coherente verificables sin UI.
2. US1: cierre -> lista -> ajuste, con regresión del lobby.
3. US2: pares reversibles por arrastre y alternativa accesible.
4. US3: confirmación, recuperación y colaboración robusta.
5. Validación transversal: móvil, exactitud, permisos, sincronización y evidencias.

## Notes

- 46 tareas: setup 2, foundation 16, US1 8, US2 7, US3 9, polish 4.
- Cobertura funcional: US1 FR-001/003/004/015/016; US2 FR-002/006–011; US3 FR-005/012–014/017; foundation valida identidad, permisos, persistencia y errores compartidos.
- Todos los campos restringidos del modelo aparecen citados explícitamente en tareas de implementación: participante/variantes/snapshot en T003; configuración persistida y metadatos en T011–T014; edición en T023/T030/T039. Los alias SQL snake_case se corresponden con los campos camelCase del documento canónico.
- No existe `.specify/extensions.yml`: no hay hooks previos ni posteriores registrados que ejecutar.
- Este documento no ejecuta instalación, migraciones, cambios de código ni pruebas. No presupone disponibilidad de credenciales o usuarios de prueba.




## Estado de ejecución

Implementación terminada: 43 tareas completas. T042, T043 y T046 se mantienen sin marcar por las comprobaciones reales pendientes descritas en [validation.md](./validation.md). No se modificó el checklist de requisitos para representar progreso de implementación.

Actualización de T042: el esquema y las 22 comprobaciones funcionales de `supabase/tests/verify-panitas.sql` están confirmados con PASS en Supabase real por el usuario. La tarea continúa abierta exclusivamente por la ejecución concurrente de dos conexiones y la medición de sincronización entre clientes. Véase [validation.md](./validation.md).
