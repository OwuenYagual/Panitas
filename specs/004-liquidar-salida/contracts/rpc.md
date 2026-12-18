# Contrato RPC y sincronización

## Formato

Nombres propuestos para Supabase. Todas las llamadas reciben p_party_id uuid y sesión autenticada. El actor procede de auth.uid(). Fechas ISO 8601, importes y revisiones como texto decimal sin signo en el JSON. Las escrituras económicas reciben p_request_id uuid y p_expected_revision de liquidación. Una respuesta de escritura contiene requestId, resultingRevision y resultId si corresponde. Releer el detalle vigente al confirmar.

| Operación | Entrada adicional | Resultado o permiso |
| --- | --- | --- |
| get_party_settlement | Ninguna | Integrante. Lectura coherente de una versión o detalle congelado. |
| set_party_payment | p_account_id, p_action report / confirm / reset | Titular para report, anfitrión para confirm y reset. |
| offer_party_coverage | p_scope, p_target | Persona por uuid, par por dos uuid, cuenta por uuid o Salida con destino nulo. El servidor deriva cuotas y oferente. Devuelve id de solicitud. |
| decide_party_coverage | p_coverage_id, p_action accept / reject / cancel, p_capacity beneficiary / host / payer | Beneficiario o representante acepta o rechaza. Solo oferente cancela. Impedir autofirma. |
| finalize_party | Ninguna | Solo propietario. Devuelve la revisión definitiva. |
| list_settlement_notices | p_before opcional con fecha e id | Solo destinatario, orden descendente por fecha e id, incluye pendientes de lectura. |
| read_settlement_notice | p_notice_id | Solo destinatario. Marca idempotente sin modificar saldo ni revisión económica. |

El detalle contiene party (id, name, currencyCode, createdAt, phase, finalizedAt, ownerId), revision, billsRevision, totalCents, receivableCents, bills (id, title, totalCents, allocations), participants (accountId, displayName, originalCents, assignedCents, dueCents, paymentStatus, coveredBy, covers), coverages (id, scope, target, payerId, lines, status, decisions, missingApprovals) e historial de pagos corregidos. Cada relación de cobertura identifica cuenta, persona e importe. Obtener final_total_cents como texto en listMine. Los avisos viajan por separado.

## Interacción con SPEC-003

Añadir preview_party_bill_impact con los datos de mutate_party_bill salvo request_id y con ambas revisiones. Simular con las mismas reglas de 016. Devolver cambios por persona, líneas invalidadas, ofertas caducadas, pagos reiniciados e impactToken ligado al actor, borrador normalizado y revisiones. Solicitar confirmación si hay efectos. Enviar el token en una nueva variante de mutate_party_bill y verificarlo bajo bloqueo. La firma antigua delega al mismo núcleo y exige vista previa si hay efectos. Mantener los reintentos de party_bill_requests y detectar reutilización con otro contenido. Retirar ejecución directa del núcleo.

## Integridad y errores

- Bloquear primero parties FOR UPDATE, luego configuración, estado de cuentas, cuentas ordenadas por id y estado de liquidación en el mismo orden en todas las escrituras aplicables. Verificar identidad y permisos antes de revelar datos. Repetir el mismo comando ya confirmado devuelve su resultado sin modificar nada. Un request_id reutilizado con otro actor o contenido produce REQUEST_CONFLICT.
- Comprobar fase, revisiones, alcance, estados y consentimiento dentro del bloqueo. Aplicar cambios, registro de solicitud, revisión y avisos en una transacción. Un fallo revierte todo. La caducidad se persiste como resultado de negocio en el comando que la provoca. Una decisión posterior devuelve COVERAGE_EXPIRED.
- UNAUTHENTICATED y FORBIDDEN protegen acceso. PARTY_FINALIZED fuerza recarga de solo lectura. VERSION_CONFLICT exige actualizar y volver a revisar antes de decidir. INVALID_TRANSITION, INVALID_SCOPE, COVERAGE_CONFLICT, PAYMENT_LOCKED e IMPACT_REQUIRED no producen cambios. Si se pierde la respuesta, reintentar con el mismo id.
- Habilitar RLS y revocar escritura directa a anon y authenticated. Limitar SELECT por is_party_member y avisos por destinatario miembro. Sin acceso de cliente a solicitudes internas. Funciones privilegiadas con search_path vacío, referencias calificadas, EXECUTE revocado a PUBLIC y anon, concedido a authenticated solo para entradas públicas. Revisar también join_party, close_party, confirm_party_weights y todas las firmas de cuentas. Ninguna puede modificar FINALIZED.
- Publicar party_settlement_state y party_settlement_notices en supabase_realtime. Escuchar también parties para refrescar historial. Suscribir antes de leer y releer al conectar, recuperar sesión o detectar salto de revisión. Si llega un evento durante la lectura, repetir hasta alcanzar la mayor revisión observada. Descartar respuestas antiguas y deduplicar avisos por id. Liberar canales al cambiar de Salida o cerrar sesión.
