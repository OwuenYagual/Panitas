# Fase 1 · Modelo de liquidación

## Datos existentes y extensiones

- parties conserva owner_id, moneda, creación y nombre. Ampliar phase a LOBBY_OPEN | WEIGHT_CONFIGURATION | FINALIZED. Añadir finalized_at y final_total_cents, ambos nulos mientras siga abierta. Solo transición de abierta a FINALIZED. El propietario también es integrante.
- party_participants define la membresía. party_weight_configurations determina los pares confirmados. party_bills con deleted_at nulo y party_bill_allocations aportan total_cents y amount_cents originales. Mantener los ceros y la versión del reparto.
- party_bills_state.revision identifica la versión de cuentas. La revisión de liquidación es independiente y avanza también al cambiar cuentas, integrantes o reparto. Inicializar una fila por Salida existente y por cada nueva, con revisión cero y sin pagos declarados.

## Nuevas relaciones propuestas

Todas pertenecen a una Salida por party_id. Identificadores uuid salvo revisiones bigint, fechas timestamptz y dinero en centavos numeric sin fracción, validado como entero no negativo. Vincular personas mediante (party_id, account_id) y cuentas mediante (bill_id, party_id). Usar referencias compuestas para impedir mezclas entre Salidas.

| Relación | Clave y campos relevantes | Reglas |
| --- | --- | --- |
| party_settlement_state | party_id, revision, updated_at | Una por Salida. Señal pública solo para integrantes. |
| party_payment_events | id, account_id, revision, amount_cents, status, actor_id, reason, created_at | Historial inmutable. Último evento por persona y revisión determina el estado. Índice único por Salida, persona y revisión. |
| party_coverages | id, payer_id, scope, target_id, status, offered_at, resolved_at, revision | El oferente autenticado confirma al crear. Alcance person, pair, bill o party. El par se identifica por sus dos integrantes canónicos en el alcance guardado. |
| party_coverage_lines | coverage_id, bill_id, beneficiary_id, cents, activated_at, invalidated_at | Clave por solicitud, cuenta y beneficiario. Positiva, beneficiario distinto del pagador. Índice único parcial por cuenta y beneficiario para líneas activadas sin invalidar. |
| party_coverage_decisions | coverage_id, actor_id, decision, capacity, created_at | Una decisión por actor y solicitud. Registrar si actúa por sí mismo o como anfitrión representante. |
| party_settlement_notices | id, recipient_id, revision, kind, actor_id, coverage_id opcional, details, created_at, read_at | Índice por destinatario y fecha. Detalle con alcance, importe y resultado, incluso tras caducidad. |
| party_settlement_requests | party_id, request_id, actor_id, kind, payload_hash, resulting_revision, result_id | Clave por Salida y solicitud. Solo acceso interno. |
| party_final_snapshots | party_id, revision, finalized_at, schema_version, detail | Una fila inmutable. Congelar identidad visible, moneda, nombre, reparto opcional, cuentas, cuotas, cobertura efectiva, pagos y totales. Excluir datos de acceso y avisos privados. |

## Cálculo y estados

1. Agrupar las cuotas vigentes por persona. Restar las líneas activas como beneficiario y sumar las asumidas como pagador. Nunca transferir una cuota asumida. Comprobar suma por cuenta y global, sin importes negativos.
2. El anfitrión asume su propio importe y tiene deuda cero. Su saldo por cobrar suma los importes positivos ajenos pendientes o declarados. El gasto total incluye partes pagadas, pendientes y propias exactamente una vez.
3. Sin evento, una deuda positiva es pending. Solo su titular pasa a reported. Solo el anfitrión pasa reported a paid o devuelve reported o paid a pending. Un pago confirmado reduce la deuda abierta a cero. Conservar el importe asignado. Una cuota neta cero se clasifica por cobertura efectiva o ausencia de cuota.
4. El alcance se expande en servidor a cuotas positivas originales, excepto las propias del oferente. Para persona y par incluir todas las cuentas vigentes correspondientes. Para cuenta y Salida incluir también al anfitrión. El oferente puede haberse excluido de una cuenta. Rechazar conjunto vacío, duplicados, cuotas ya transferidas o pagos reported/paid afectados en cualquiera de los dos lados.
5. pending pasa a confirmed cuando todos los beneficiarios distintos aceptan o el anfitrión distinto del oferente acepta en representación. Una aceptación parcial conserva pending. El primer rechazo válido, cancelación del oferente o caducidad produce rejected, cancelled o expired. Estados terminales sin salida. Activar las líneas conjuntamente y caducar ofertas incompatibles.
6. Al declarar pago o cambiar cuentas revisar ofertas pendientes y caducar las incompatibles. Comparar el conjunto de líneas y personas, no solo su suma. Una cuenta nueva no amplía coberturas confirmadas. Editar o eliminar invalida solo líneas activas con cuota cambiada o eliminada. Mantener el acuerdo histórico, avisar y recalcular. Si cambia el importe asignado registrar reinicio de pago, incluso al llegar a cero. Conservar el evento anterior.
7. Al finalizar, caducar pendientes, crear avisos y fijar el detalle y los totales en la misma transacción. Solo la lectura personal de avisos puede marcarse después. Los cambios de perfil posteriores no modifican nombres del cierre.
