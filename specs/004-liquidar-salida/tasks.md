---
description: "Tareas de implementación de SPEC-004"
---

# Tareas de SPEC-004 · Liquidación y cierre de la Salida

**Documentos** — [Especificación](spec.md), [plan](plan.md), [investigación](research.md), [modelo](data-model.md), [RPC](contracts/rpc.md), [interfaz](contracts/ui.md) y [validación](quickstart.md).

**Formato** — [P] identifica tareas que pueden coincidir dentro del grupo indicado, una vez satisfechas sus dependencias. [US1] a [US5] vinculan cada tarea con su historia. Las rutas de código parten de la raíz del proyecto.

## Fase 1 · Preparación

Preparar la validación de SPEC-004 en el proyecto Angular y en una base aislada.

- [X] T001 Comprobar el punto de partida con `pnpm install --frozen-lockfile`, `pnpm test --watch=false` y `pnpm build` de `package.json`. Preparar las bases aisladas para instalación limpia y actualización desde 016 según `specs/004-liquidar-salida/quickstart.md`
- [X] T002 Crear fixtures reutilizables de anfitrión, par desigual, exclusiones e importes grandes en `src/app/features/party/testing/party-settlement.fixtures.ts`

## Fase 2 · Fundamentos

Establecer el contrato tipado y la infraestructura de transacciones y sincronización.

- [X] T003 [P] Definir DTO, validación de cadenas decimales y fechas, estados, comandos y errores tipados en `src/app/features/party/domain/party-settlement.model.ts`, `src/app/features/party/application/party-settlement.gateway.ts` conforme a `specs/004-liquidar-salida/contracts/rpc.md`
- [X] T004 [P] Crear la migración transaccional, instalar e inicializar la revisión por Salida existente y nueva, y aplicar RLS de integrantes en `supabase/migrations/017_party_settlement.sql` según [data-model.md](data-model.md) (`party_settlement_state.party_id`, `party_settlement_state.revision`, `party_settlement_state.updated_at`). Avanzar la revisión mediante las escrituras de membresía, reparto y cuentas
- [X] T005 Crear el núcleo de autorización por auth.uid(), orden de bloqueos, comprobación de revisiones, repetición de respuestas y registro privado sin acceso directo de cliente en `supabase/migrations/017_party_settlement.sql` según [data-model.md](data-model.md) (`party_settlement_requests.party_id`, `party_settlement_requests.request_id`, `party_settlement_requests.actor_id`, `party_settlement_requests.kind`, `party_settlement_requests.payload_hash`, `party_settlement_requests.resulting_revision`, `party_settlement_requests.result_id`)
- [X] T006 Implementar el observador versionado en `src/app/features/party/data/observe-settlement-snapshots.ts` para suscripción previa a lectura, recuperación al reconectar, eventos durante lecturas, descarte de respuestas antiguas y liberación de canales

## Fase 3 · US1 · Consultar la liquidación (P1)

Mostrar cuotas por cuenta, gasto total, importe del anfitrión y saldo por cobrar (FR-001 a FR-003).

**Prueba independiente** — Con cuentas de $10.01 y $3.00 y Luis excluido de la segunda, comprobar total $13.01, importes $4.34, $4.22 y $4.45 y por cobrar $8.67. Eliminar la segunda y recuperar el reparto inicial.

### Pruebas primero

- [X] T007 [P] [US1] Probar suma exacta mayor a Number.MAX_SAFE_INTEGER, restos y empates de 016, exclusiones, históricos y ausencia de cuentas en `src/app/features/party/domain/party-settlement.rules.spec.ts`
- [X] T008 [P] [US1] Probar get_party_settlement, lectura ajena y paridad de lectura y observación demo/Supabase en `src/app/features/party/data/party-settlement.adapters.contract.spec.ts`, `src/app/features/party/data/supabase-party-settlement.adapter.spec.ts` y `supabase/tests/party-settlement.test.sql`

### Implementación e integración

- [X] T009 [P] [US1] Proyectar totales y saldos con bigint y formato por división y resto en `src/app/features/party/domain/party-settlement.rules.ts`
- [X] T010 [P] [US1] Implementar get_party_settlement y publicación de revisión en `supabase/migrations/017_party_settlement.sql`. Sumar las asignaciones persistidas con numeric y devolver cadenas según el contrato según [data-model.md](data-model.md) (`party_bills.deleted_at`, `party_bills.total_cents`) según [data-model.md](data-model.md) (`party_bill_allocations.amount_cents`) según [data-model.md](data-model.md) (`party_bills_state.revision`)
- [X] T011 [US1] Implementar y registrar ambos adaptadores y la fachada Signals en `src/app/features/party/data/demo-party-settlement.adapter.ts`, `src/app/features/party/data/supabase-party-settlement.adapter.ts`, `src/app/features/party/data/demo-party.store.ts`, `src/app/features/party/presentation/party-settlement.facade.ts` y `src/app/app.config.ts`. Conservar último detalle confirmado y exponer conexión, conflicto y error
- [X] T012 [US1] Integrar «Liquidación» y regreso a cuentas desde `src/app/features/party/presentation/party-home.component.html`, `src/app/features/party/presentation/party-bills.component.html`, `src/app/features/party/presentation/party-settlement.component.ts`, `src/app/features/party/presentation/party-settlement.component.html`, `src/app/features/party/presentation/party-settlement.component.scss`. montar desglose y tickets accesibles con total y por cobrar

**Punto de control** — Ejecutar la prueba independiente de US1 antes de pasar al siguiente incremento.

## Fase 4 · US2 · Registrar y verificar un pago (P1)

Declarar, confirmar y corregir un pago completo con sincronización (FR-004, FR-012 y FR-013).

**Prueba independiente** — Ana declara $4.22 y conserva su deuda. Confirmar como anfitrión reduce el saldo por cobrar a $4.45. Recargar y revertir para recuperar $8.67.

### Pruebas primero

- [X] T013 [P] [US2] Probar la máquina de pagos, permisos, cero, reintento y recarga en `src/app/features/party/domain/party-payment.rules.spec.ts`, `src/app/features/party/data/party-settlement.adapters.contract.spec.ts`, `src/app/features/party/data/supabase-party-settlement.adapter.spec.ts` y `supabase/tests/party-settlement.test.sql`
- [X] T014 [P] [US2] Implementar reglas de transición y proyección de deuda para demo en `src/app/features/party/domain/party-payment.rules.ts`

### Implementación e integración

- [X] T015 [P] [US2] Implementar set_party_payment, historial y cálculo del saldo abierto en `supabase/migrations/017_party_settlement.sql` según [data-model.md](data-model.md) (`party_payment_events.party_id`, `party_payment_events.id`, `party_payment_events.account_id`, `party_payment_events.revision`, `party_payment_events.amount_cents`, `party_payment_events.status`, `party_payment_events.actor_id`, `party_payment_events.reason`, `party_payment_events.created_at`). Validar montos y rol bajo bloqueo y avanzar revisión en el mismo cambio
- [X] T016 [US2] Integrar los comandos en `src/app/features/party/data/demo-party-settlement.adapter.ts`, `src/app/features/party/data/supabase-party-settlement.adapter.ts`, `src/app/features/party/presentation/party-settlement.facade.ts`. confirmar con datos persistidos y conciliar respuestas tardías
- [X] T017 [US2] Añadir «Ya pagué», confirmación y devolución con permisos, estados y sellos en `src/app/features/party/presentation/party-settlement.component.html`, `src/app/features/party/presentation/party-settlement.component.scss`, `src/app/features/party/presentation/party-settlement.component.spec.ts`

**Punto de control** — Ejecutar la prueba independiente de US2 antes de pasar al siguiente incremento.

## Fase 5 · US3 · Cubrir cuotas con consentimiento (P1)

Transferir cuotas por doble consentimiento, conservar el historial y notificar (FR-005 a FR-013).

**Prueba independiente** — Probar persona, par, cuenta y Salida. Una aprobación parcial no cambia el saldo. La aprobación completa transfiere una vez. Rechazo y cancelación conservan el saldo. Editar la segunda cuenta invalida solo su línea cambiada.

### Pruebas primero

- [X] T018 [P] [US3] Probar cuatro alcances, roles, autofirma, montos sin transferir, coberturas parciales y cambios de cuotas en `src/app/features/party/domain/party-coverage.rules.spec.ts`, `src/app/features/party/data/party-settlement.adapters.contract.spec.ts`
- [X] T019 [P] [US3] Probar RPC, destinatarios, decisiones simultáneas, cambios de revisión, aviso privado e impacto de edición según el contrato en `supabase/tests/party-settlement.test.sql` y `supabase/tests/party-settlement-concurrency.ps1`

### Implementación e integración

- [X] T020 [P] [US3] Implementar expansión y resolución puras de cobertura, comparación de líneas e impacto de cuentas para demo en `src/app/features/party/domain/party-coverage.rules.ts`
- [X] T021 [P] [US3] Crear persistencia y restricciones de coberturas y decisiones en `supabase/migrations/017_party_settlement.sql` según [data-model.md](data-model.md) (`party_coverages.party_id`, `party_coverages.id`, `party_coverages.payer_id`, `party_coverages.scope`, `party_coverages.target_id`, `party_coverages.status`, `party_coverages.offered_at`, `party_coverages.resolved_at`, `party_coverages.revision`) según [data-model.md](data-model.md) (`party_coverage_lines.party_id`, `party_coverage_lines.coverage_id`, `party_coverage_lines.bill_id`, `party_coverage_lines.beneficiary_id`, `party_coverage_lines.cents`, `party_coverage_lines.activated_at`, `party_coverage_lines.invalidated_at`) según [data-model.md](data-model.md) (`party_coverage_decisions.party_id`, `party_coverage_decisions.coverage_id`, `party_coverage_decisions.actor_id`, `party_coverage_decisions.decision`, `party_coverage_decisions.capacity`, `party_coverage_decisions.created_at`). Referenciar cuentas y participantes con claves compuestas y conservar líneas pese al reemplazo de asignaciones. Validar id individual o de cuenta, los dos integrantes canónicos del par y destino nulo para Salida conforme al contrato RPC
- [X] T022 [US3] Implementar persistencia, RLS, publicación, consulta y marca idempotente de avisos en `supabase/migrations/017_party_settlement.sql` según [data-model.md](data-model.md) (`party_settlement_notices.party_id`, `party_settlement_notices.id`, `party_settlement_notices.recipient_id`, `party_settlement_notices.revision`, `party_settlement_notices.kind`, `party_settlement_notices.actor_id`, `party_settlement_notices.coverage_id`, `party_settlement_notices.details`, `party_settlement_notices.created_at`, `party_settlement_notices.read_at`)
- [X] T023 [US3] Implementar offer_party_coverage y decide_party_coverage en `supabase/migrations/017_party_settlement.sql`. Revalidar las cuotas y pagos de ambos lados, activar todas las líneas juntas, impedir cadenas y duplicados, caducar ofertas incompatibles y generar avisos por transición
- [X] T024 [US3] Implementar preview_party_bill_impact y ambas firmas de mutate_party_bill en `supabase/migrations/017_party_settlement.sql`. vincular aviso previo al actor, borrador y ambas revisiones, impedir omisión por firma antigua e invalidar solo líneas afectadas. Registrar reinicios e historial y avisar en la misma transacción
- [X] T025 [US3] Integrar cobertura y avisos con el observador compartido en `src/app/features/party/data/demo-party-settlement.adapter.ts`, `src/app/features/party/data/supabase-party-settlement.adapter.ts`, `src/app/features/party/presentation/party-settlement.facade.ts`. Deduplicar avisos, recuperar los pendientes y actualizar saldos confirmados
- [X] T026 [US3] Mostrar alcance, cuotas, confirmación explícita, aprobaciones faltantes, acciones por rol, avisos y relaciones de cobertura en `src/app/features/party/presentation/party-settlement.component.ts`, `src/app/features/party/presentation/party-settlement.component.html`, `src/app/features/party/presentation/party-settlement.component.scss`
- [X] T027 [US3] Integrar vista previa y cancelación en las operaciones de cuentas de `src/app/features/party/application/party-bills.gateway.ts`, `src/app/features/party/data/demo-party-bills.adapter.ts`, `src/app/features/party/data/supabase-party-bills.adapter.ts`, `src/app/features/party/presentation/party-bills.facade.ts`, `src/app/features/party/presentation/party-bills.component.html`, `src/app/features/party/presentation/party-bills.component.spec.ts`. Sincronizar con la revisión de liquidación y pedir nueva revisión si la anterior caduca

**Punto de control** — Ejecutar la prueba independiente de US3 antes de pasar al siguiente incremento.

## Fase 6 · US4 · Finalizar y consultar el historial (P1)

Fijar el detalle definitivo y exponerlo en Inicio y Perfil (FR-014 a FR-016).

**Prueba independiente** — Cerrar una Salida con pagos y ofertas pendientes y otra sin cuentas. Verificar que una edición tardía falla y que ambos historiales muestran el mismo detalle, incluso si cambian los nombres de perfil.

### Pruebas primero

- [X] T028 [P] [US4] Probar cierre, repetición, permisos, edición simultánea, escrituras tardías por cada RPC y conservación del detalle en `supabase/tests/party-settlement.test.sql` y `supabase/tests/party-settlement-concurrency.ps1`
- [X] T029 [P] [US4] Probar cancelar cierre, roles, historial único y navegación de solo lectura en `src/app/features/party/presentation/party-home.component.spec.ts` y `src/app/features/party/presentation/party-settlement.component.spec.ts`

### Implementación e integración

- [X] T030 [US4] Agregar FINALIZED y finalize_party desde cualquier fase abierta en `supabase/migrations/017_party_settlement.sql` según [data-model.md](data-model.md) (`parties.owner_id`, `parties.phase`, `parties.finalized_at`, `parties.final_total_cents`) según [data-model.md](data-model.md) (`party_final_snapshots.party_id`, `party_final_snapshots.revision`, `party_final_snapshots.finalized_at`, `party_final_snapshots.schema_version`, `party_final_snapshots.detail`). Caducar ofertas pendientes, congelar datos y publicar cierre atómicamente. Revisar join, cierre de ingreso, pesos y todas las firmas de cuentas y liquidación para bloquear cambios tardíos. Mantener las lecturas vigentes y permitir marcar avisos propios tras cerrar
- [X] T031 [US4] Actualizar PartyPhase, PartySummary, listMine y los adaptadores de party y liquidación en `src/app/features/party/domain/party.model.ts`, `src/app/features/party/data/demo-party.adapter.ts`, `src/app/features/party/data/supabase-party.adapter.ts`, `src/app/features/party/data/demo-party-settlement.adapter.ts`, `src/app/features/party/data/supabase-party-settlement.adapter.ts`, `src/app/features/party/presentation/party-settlement.facade.ts`. transportar total como cadena y respetar el detalle congelado al reconectar
- [X] T032 [US4] Integrar diálogo irreversible y actualización del historial en Inicio y Perfil con orden por cierre y sin duplicados en `src/app/features/party/presentation/party-home.component.ts`, `src/app/features/party/presentation/party-home.component.html`, `src/app/features/party/presentation/party-home.component.scss`, `src/app/features/party/presentation/party-settlement.component.html`. resolver FINALIZED antes de montar editores

**Punto de control** — Ejecutar la prueba independiente de US4 antes de pasar al siguiente incremento.

## Fase 7 · US5 · Compartir el resultado (P2)

Compartir un texto compacto desde liquidación e historial (FR-017 y FR-018).

**Prueba independiente** — Comparar el texto nativo, copiado y seleccionable con el detalle final. Al cancelar el menú verificar que no cambia el portapapeles.

### Pruebas primero

- [X] T033 [P] [US5] Probar formato de detalle provisional y final, precisión, relaciones de cobertura y exclusión de datos privados en `src/app/features/party/domain/party-settlement-summary.spec.ts`
- [X] T034 [P] [US5] Probar menú nativo, AbortError, copia y denegación con dobles de navegador en `src/app/features/party/data/party-settlement-share.spec.ts`

### Implementación e integración

- [X] T035 [P] [US5] Implementar formato puro de cuentas, personas, fecha, total y coberturas en `src/app/features/party/domain/party-settlement-summary.ts`
- [X] T036 [P] [US5] Implementar adaptador Web Share, copia y resultado seleccionable en `src/app/features/party/data/party-settlement-share.ts`
- [X] T037 [US5] Conectar «Compartir resumen» al gesto y al detalle vigente o congelado en `src/app/features/party/presentation/party-settlement.component.ts`, `src/app/features/party/presentation/party-settlement.component.html`, `src/app/features/party/presentation/party-settlement.component.spec.ts`. Anunciar copia exitosa o mostrar texto seleccionable

**Punto de control** — Ejecutar la prueba independiente de US5 antes de pasar al siguiente incremento.

## Fase 8 · Validación transversal

Verificar el comportamiento integrado, la actualización de bases y la experiencia móvil (FR-019, FR-020 y SC-001 a SC-005).

- [X] T038 [P] Ajustar el compositor y verificadores para incluir 017, documentar actualización desde 016 y regenerar el setup en `supabase/scripts/build-setup.ps1`, `supabase/scripts/setup-preflight.sql`, `supabase/tests/check-schema.sql`, `supabase/setup-panitas.sql` y `supabase/SETUP.md`
- [ ] T039 [P] Verificar y ajustar foco, avisos accesibles, nombres largos, sellos y navegación fija a 320 y 390 px en `src/app/features/party/presentation/party-home.component.scss`, `src/app/features/party/presentation/party-settlement.component.scss`, `src/app/features/party/presentation/party-bills.component.scss`
- [ ] T040 Ejecutar pruebas unitarias, compilación, instalación limpia, actualización con datos, pgTAP, concurrencia y recorrido entre sesiones. Registrar evidencia de los criterios SC-001 a SC-005 en `specs/004-liquidar-salida/quickstart.md` y distinguir comprobaciones pendientes de las ejecutadas

**Estado tras la validación de staging:** T001 completada: instalación congelada, pruebas y build correctos. T039 tiene la corrección responsive y el hit-test aprobados en ambos anchos; el toque real lo validará el usuario. T040 tiene SQL, concurrencia y Realtime real con cuatro identidades aprobados; quedan recorrido manual de interfaz, prueba de cinco personas (a cargo del usuario) y registro de sus resultados. La publicación del frontend queda aplazada por indicación del usuario. Ver [evidencia](quickstart.md).

## Dependencias y orden de ejecución

Preparación (T001–T002) → Fundamentos (T003–T006) → US1 → US2 → US3 → US4 → US5 → Validación transversal.

US2 amplía los saldos de US1. US3 requiere las reglas de deuda y corrección de US2. US4 congela los estados de US2 y US3. US5 usa el detalle de US1 y el registro final de US4. Cada fase comienza con pruebas específicas que deben detectar el comportamiento aún pendiente. Completar las integraciones antes del punto de control.

### Ejemplos de trabajo en paralelo

| Historia | Trabajo que puede avanzar a la vez |
| --- | --- |
| US1 | T007 y T008 para pruebas. Después, T009 y T010 para proyección y lectura SQL. |
| US2 | Tras T013, T014 en el dominio y T015 en SQL. |
| US3 | T018 y T019 para pruebas. Después, T020 y T021 para cálculo demo y esquema. Las escrituras siguientes de la migración van en serie. |
| US4 | T028 y T029 para pruebas de transacciones e interfaz. |
| US5 | T033 y T034 para pruebas. Después, T035 y T036 para formato y capacidades del navegador. |

En fundamentos, T003 y T004 pueden avanzar en paralelo. En validación transversal, T038 y T039 pueden coincidir antes del ensayo integrado.

## Estrategia de implementación

**MVP** — Completar preparación, fundamentos y US1. Demostrar el total de $13.01 y la conservación de cuotas por cuenta con exclusiones.

**Entrega incremental** — Integrar pagos, cobertura, cierre y resumen en el orden anterior. Probar cada historia con sus datos iniciales. Mantener 017 como una migración atómica y validar instalación limpia y actualización antes de publicar el cliente.

