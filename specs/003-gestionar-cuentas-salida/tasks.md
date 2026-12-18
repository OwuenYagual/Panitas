# Tasks: Gestionar cuentas de una Salida

**Input**: Documentos de diseño en `specs/003-gestionar-cuentas-salida/`  
**Prerequisitos**: plan.md, spec.md, research.md, data-model.md y contracts/party-bills.md

**Organización**: Tareas separadas por historia para entregar incrementos revisables. Las pruebas de dominio están incluidas por el requisito constitucional de exactitud financiera.

## Fase 1: Preparación

**Propósito**: Preparar las rutas y puntos de composición compartidos.

- [X] T001 Crear archivos base de dominio, aplicación, datos y presentación bajo `src/app/features/party/` conforme a las rutas de plan.md
- [X] T002 Registrar `PARTY_BILLS_GATEWAY` y los adaptadores demo/Supabase en `src/app/app.config.ts`
- [X] T003 [P] Crear la migración de esquema `supabase/migrations/012_party_bills_tables.sql` después de revisar tablas y RLS en data-model.md
- [X] T004 [P] Crear el archivo de pruebas SQL `supabase/tests/party-bills.test.sql` siguiendo el patrón pgTAP de SPEC-002

---

## Fase 2: Fundamentos

**Propósito**: Reglas monetarias y contratos compartidos que bloquean todos los flujos.

- [X] T005 Implementar tipos de cuenta, cargos, asignaciones, avisos, mutaciones y snapshots en `src/app/features/party/domain/party-bills.model.ts`
- [X] T006 Implementar validación y parseo exacto de importes, porcentajes, cargos y total en `src/app/features/party/domain/party-bills.rules.ts`; resolver cada campo de PartyBill en data-model.md (PartyBill.title, PartyBill.category, PartyBill.baseCents, PartyBill.chargeKind, PartyBill.chargeMode, PartyBill.chargeValue, PartyBill.chargeCents, PartyBill.totalCents, PartyBill.weightRevision, PartyBill.revision, PartyBill.deletedAt)
- [X] T007 Implementar reparto BigInt por mayores residuos, orden joinedAt/accountId y balance acumulado en `src/app/features/party/domain/party-bills.rules.ts`; resolver cada campo de BillAllocation en data-model.md (BillAllocation.billId, BillAllocation.accountId, BillAllocation.amountCents, BillAllocation.weightRevision)
- [X] T008 Crear los puertos tipados de lectura, mutación, observación y lectura de avisos en `src/app/features/party/application/party-bills.gateway.ts`
- [X] T009 Implementar casos de uso para cargar snapshots, crear/editar/eliminar cuentas y marcar avisos consultados en `src/app/features/party/application/party-bills.use-cases.ts`
- [X] T010 Implementar entidades de persistencia, asignaciones, estado, avisos y ledger idempotente con FK, índices y RLS en `supabase/migrations/012_party_bills_tables.sql`; usar PartyBill.id/partyId/createdAt/updatedAt; PartyBillsState.partyId/revision/updatedAt; BillNotice.id/partyId/recipientId/billId/billsRevision/changeKind/billTitle/newShareCents/previousShareCents/newBalanceCents/createdAt/readAt; y BillRequest.partyId/requestId/actorId/kind/payloadHash/expectedRevision/resultingRevision/billId/createdAt de data-model.md
- [X] T011 Implementar las RPC transaccionales de snapshot, mutación y marcado de avisos en `supabase/migrations/013_party_bills_functions.sql`, con autorización, cálculo exacto y errores del contrato
- [X] T012 Extender la RPC de confirmación de pesos para rechazar cambios tras existir una cuenta en `supabase/migrations/013_party_bills_functions.sql`
- [X] T013 Crear reglas comunes del adaptador demo bajo el store coordinado existente en `src/app/features/party/data/demo-party-bills.adapter.ts`
- [X] T014 Configurar observación realtime, snapshot completo y fallback de lectura con la interfaz compartida en `src/app/features/party/data/supabase-party-bills.adapter.ts`
- [X] T015 Regenerar el setup de Supabase desde migraciones y actualizar pasos de instalación en `supabase/setup-panitas.sql` y `supabase/SETUP.md`

**Checkpoint**: dominio exacto, permisos y puertos listos para las historias.

---

## Fase 3: Historia 1 — Registrar y repartir cuentas (P1, MVP)

**Objetivo**: El anfitrión agrega cuentas con cargo opcional y ve las asignaciones exactas según los pesos confirmados.

**Prueba independiente**: Confirmar pesos con un par y una persona individual; guardar cuentas de 10,00 más 10% y de 0,03; comprobar totales y asignaciones que cuadran al centavo.

### Implementación

- [X] T016 [P] [US1] Crear pruebas unitarias de cargos, redondeo half-up, montos inválidos y desbordamiento en `src/app/features/party/domain/party-bills.rules.spec.ts`
- [X] T017 [P] [US1] Crear pruebas unitarias de reparto para iguales, pares, cero residuos y empates determinísticos en `src/app/features/party/domain/party-bills.rules.spec.ts`
- [X] T018 [US1] Implementar validación de título/categoría/cargo y cálculo de total en `src/app/features/party/domain/party-bills.rules.ts`
- [X] T019 [US1] Implementar asignaciones según configuración confirmada y validación de snapshot en `src/app/features/party/domain/party-bills.rules.ts`
- [X] T020 [US1] Implementar interfaz de creación de cuenta, vista previa de cargo/total y acciones del anfitrión en `src/app/features/party/presentation/party-bills.component.ts` y `party-bills.component.html`
- [X] T021 [US1] Implementar la operación atómica de crear cuenta, allocations, revisión, avisos y ledger en `supabase/migrations/013_party_bills_functions.sql`
- [X] T022 [US1] Implementar persistencia demo coordinada de cuentas y asignaciones con las mismas reglas en `src/app/features/party/data/demo-party-bills.adapter.ts`
- [X] T023 [US1] Conectar formulario y confirmación al gateway y conservar el formulario ante fallos en `src/app/features/party/presentation/party-bills.facade.ts`
- [X] T024 [US1] Mostrar la vista de cuentas solo tras confirmar pesos, manteniendo el shell y la navegación inferior en `src/app/features/party/presentation/party-home.component.html`

**Checkpoint**: un anfitrión puede agregar al menos una cuenta y verificar partes precisas independientemente.

---

## Fase 4: Historia 2 — Consultar historial y balances (P1)

**Objetivo**: Participantes consultan cuentas vigentes, detalles por persona y balances acumulados.

**Prueba independiente**: Crear dos cuentas; validar detalles, partes por persona, total por participante y suma general; abrir la vista de invitado.

### Implementación

- [X] T025 [P] [US2] Implementar snapshot coherente con historial, asignaciones y balances en `supabase/migrations/013_party_bills_functions.sql`
- [X] T026 [P] [US2] Implementar composición equivalente del snapshot en `src/app/features/party/data/demo-party-bills.adapter.ts`
- [X] T027 [US2] Implementar lista de tickets, detalle de cuenta, partes y balance acumulado en `src/app/features/party/presentation/party-bills.component.html` y `party-bills.component.ts`
- [X] T028 [US2] Implementar dentado inferior, sello de categoría, borde grueso y sombra dura para tickets en `src/app/features/party/presentation/party-bills.component.scss`
- [X] T029 [US2] Integrar el snapshot de cuentas al estado de pantalla y al resumen de participantes en `src/app/features/party/presentation/party-bills.facade.ts`

**Checkpoint**: anfitrión e invitados pueden revisar importes por cuenta y total sin acceso a edición para invitados.

---

## Fase 5: Historia 3 — Corregir una cuenta (P1)

**Objetivo**: El anfitrión edita o elimina cuentas y actualiza todas las asignaciones y balances.

**Prueba independiente**: Editar cargo y monto; verificar reemplazo de partes; eliminar la cuenta y comprobar su exclusión del historial y balance.

### Implementación

- [X] T030 [P] [US3] Implementar edición con revisión y reemplazo transaccional de asignaciones en `supabase/migrations/013_party_bills_functions.sql`
- [X] T031 [P] [US3] Implementar eliminación confirmada y exclusión de balance en `supabase/migrations/013_party_bills_functions.sql`
- [X] T032 [US3] Implementar edición y eliminación serializadas con Web Locks en `src/app/features/party/data/demo-party-bills.adapter.ts`
- [X] T033 [US3] Añadir formulario de edición y confirmación de eliminación solo para anfitrión en `src/app/features/party/presentation/party-bills.component.html` y `party-bills.component.ts`
- [X] T034 [US3] Resolver conflicto de revisión y preservar el estado confirmado/formulario local ante fallos en `src/app/features/party/presentation/party-bills.facade.ts`

**Checkpoint**: edición/eliminación cambian el balance solo tras confirmación y no permiten sobrescritura obsoleta.

---

## Fase 6: Historia 4 — Recibir cambios en tiempo real (P2)

**Objetivo**: Participantes conectados ven los nuevos importes y reciben avisos y badge pendientes.

**Prueba independiente**: Abrir dos sesiones; crear, editar y eliminar como anfitrión; verificar aviso, badge e importes del invitado dentro de 3 segundos.

### Implementación

- [X] T035 [P] [US4] Publicar estado de cuentas y avisos para Supabase Realtime en `supabase/migrations/012_party_bills_tables.sql`
- [X] T036 [P] [US4] Emitir eventos de cambios de cuenta entre pestañas demo mediante store/BroadcastChannel en `src/app/features/party/data/demo-party-bills.adapter.ts`
- [X] T037 [US4] Implementar creación de avisos por destinatario junto a cada mutación confirmada en `supabase/migrations/013_party_bills_functions.sql`
- [X] T038 [US4] Implementar lista de avisos privados, badge de pendientes y marcado de lectura en `src/app/features/party/presentation/party-bills.facade.ts`
- [X] T039 [US4] Implementar toast/banner para avisos recién recibidos sin repetirlos al cargar historial en `src/app/features/party/presentation/party-home.component.html` y `party-home.component.ts`
- [X] T040 [US4] Integrar botón de notificaciones accesible con unreadCount en `src/app/features/party/presentation/party-home.component.html` y `party-home.component.scss`
- [X] T041 [US4] Implementar refresco monotónico, reconexión y cleanup de suscripción en `src/app/features/party/data/supabase-party-bills.adapter.ts`

**Checkpoint**: clientes recuperan snapshot y avisos pendientes al reconectar; el badge baja al consultar avisos.

---

## Fase 7: Pulido y validación transversal

- [X] T042 [P] Revisar navegación fija, safe areas, campos y acciones a 320 y 390 px en `src/app/features/party/presentation/party-bills.component.scss`
- [X] T043 [P] Aplicar restricciones de lectura/escritura y privacidad de avisos con pgTAP en `supabase/tests/party-bills.test.sql`
- [X] T044 [P] Asegurar en `supabase/tests/party-bills.test.sql` que la confirmación de pesos se bloquea tras crear una cuenta
- [X] T045 [P] Añadir validación accesible de teclado, lectores de pantalla y roles en `src/app/features/party/presentation/party-bills.component.html`
- [X] T046 Ejecutar escenarios de quickstart y documentar resultados/puntos pendientes en `specs/003-gestionar-cuentas-salida/quickstart.md`

---

## Dependencias y orden de ejecución

- **Setup (Fase 1)**: T001–T004; T003 y T004 pueden avanzar en paralelo con la estructura de UI.
- **Fundamentos (Fase 2)**: depende de Setup. T006–T007 preceden al uso de reglas; T010 precede a las RPC; T008 precede al facade; T011–T015 deben estar antes de integración end-to-end.
- **US1**: depende de Fundamentos; MVP funcional con creación y reparto.
- **US2**: depende de los contratos de US1; puede trabajarse en paralelo en SQL de snapshot y composición demo después de Fundamentos.
- **US3**: requiere el historial de US2 para exponer edición/eliminación y compartir mutación base.
- **US4**: requiere eventos/notices del backend de US1; visualización del badge puede avanzarse junto a US2.
- **Polish**: después de las historias que se entreguen.

### Oportunidades en paralelo

- T003 y T004 pueden trabajarse en paralelo.
- T006 y T008 pueden trabajarse en paralelo; T007 espera las definiciones de pesos de T005/T006.
- T016 y T017 son independientes como archivos de prueba distintos conceptualmente, pero comparten archivo y deben integrarse sin escritura simultánea.
- T021 y T022 pueden trabajarse en paralelo una vez cerrados los contratos.
- T025 y T026 pueden trabajarse en paralelo.
- T030 y T031 afectan el mismo archivo SQL, así que deben secuenciarse.
- T035 y T036 pueden trabajarse en paralelo.
- Historias pueden paralelizarse parcialmente después de Fundamentos; integración al mismo componente/facade debe secuenciarse para evitar conflictos.

## Ejemplos de ejecución paralela

**US1**, una vez disponibles reglas y contratos:

```text
Task: Implementar pruebas del reparto en src/app/features/party/domain/party-bills.rules.spec.ts
Task: Implementar mutación transaccional Supabase en supabase/migrations/013_party_bills_functions.sql
Task: Implementar adaptador demo en src/app/features/party/data/demo-party-bills.adapter.ts
```

**US2**, una vez creado el contrato de snapshot:

```text
Task: Implementar snapshot SQL en supabase/migrations/013_party_bills_functions.sql
Task: Implementar snapshot demo en src/app/features/party/data/demo-party-bills.adapter.ts
Task: Implementar tickets en src/app/features/party/presentation/party-bills.component.html
```

## Estrategia de implementación

1. Completar preparación y fundamentos para reglas, contratos y permisos.
2. Entregar US1 como MVP: agregar una cuenta con cargo y reparto verificable.
3. Añadir US2 para historia y balances visibles a todos.
4. Añadir US3 para corregir importes de forma segura.
5. Añadir US4 para avisos y actualizaciones en vivo.
6. Completar validación móvil, accesibilidad, permisos y quickstart.

## Notes

- Cada tarea tiene ID secuencial, checkbox, ruta de archivo y etiqueta de historia cuando pertenece a una historia.
- [P] indica archivos distintos y trabajo sin dependencia pendiente.
- Las reglas financieras se validan en dominio y nuevamente en Supabase.
- No se incluye liquidación de deudas ni cobros.

## Participantes por cuenta

- [X] T047 Añadir interruptor, lista editable, validación y sticker por cuenta.
- [X] T048 Aplicar selección y pesos individuales recuperados a las asignaciones y avisos en demo.
- [X] T049 Añadir migración incremental, actualizar las RPC y regenerar el setup.
- [X] T050 Verificar el formulario, las reglas de reparto y la migración en una base local de prueba.
