# Data Model: Gestionar cuentas de una Salida

## Relación con SPEC-001/002

Una Salida mantiene phase=WEIGHT_CONFIGURATION después de confirmar pesos. Se habilitan cuentas únicamente con party_weight_configurations.revision > 0 y confirmed_at no nulo. El conjunto de party_participants está cerrado. La primera cuenta registrada, incluso si luego se elimina, congela nuevos cambios de pesos hasta que una función futura defina recálculo. Modificar confirm_party_weights debe comprobar esa condición bajo el mismo bloqueo de parties.

## Entidades

### Cuenta (PartyBill)

| Campo | Tipo | Regla |
| --- | --- | --- |
| id | UUID | Generado al crear; identidad estable aun tras editar. |
| partyId | UUID | Salida propietaria, obligatoria. |
| title | texto | Trim, 1–40 caracteres. |
| category | enum | restaurant, arcade, transport, drinks, other; etiquetas en español. |
| baseCents | entero seguro >=1 | Monto introducido antes del cargo. |
| chargeKind | none, tip, tax | tip/tax exigen modo e importe; none implica cargo cero. |
| chargeMode | none, percent, fixed | percent usa basisPoints; fixed usa fixedCents. |
| chargeValue | entero seguro >=0 | Basis points entre 0 y 10000 o centavos fijos. |
| chargeCents | entero seguro >=0 | Derivado y guardado para auditoría. |
| totalCents | entero seguro >=1 | baseCents + chargeCents. |
| weightRevision | entero seguro >=1 | Revisión confirmada usada al crear; no cambia al editar. |
| revision | entero seguro >=1 | Creación=1, cada edición aumenta uno. |
| createdAt, updatedAt | timestamp | Servidor/store; orden por createdAt desc, id desc. |
| deletedAt | timestamp nullable | Soft delete; cuenta excluida de historial y balances vigentes. |

El título no es identificador único. Se rechazan montos con más de dos decimales, separadores ambiguos, signos negativos, NaN/infinito o cantidades fuera de entero seguro al convertir a centavos. La UI muestra formato localizado pero envía centavos enteros.

### Asignación (BillAllocation)

| Campo | Tipo | Regla |
| --- | --- | --- |
| billId | UUID | Cuenta asociada. |
| accountId | UUID | Participante de la misma Salida, único por cuenta. |
| amountCents | entero seguro >=0 | Parte exacta. |
| weightRevision | entero seguro >=1 | Igual a la cuenta. |

Clave compuesta (billId, accountId). Todas las personas del conjunto cerrado tienen una fila, incluso con cero centavos. Editar sustituye el conjunto completo en la misma transacción. Borrar conserva filas para trazabilidad, pero los balances las ignoran al tener deletedAt.

### Participantes por cuenta

La columna `party_bills.included_participant_ids` guarda una lista UUID no vacía o NULL para todos. La migración 015 deja NULL en cuentas anteriores y conserva su desglose. La RPC valida pertenencia y unicidad bajo el bloqueo de la Salida. El snapshot expone `includedParticipantIds`. Las asignaciones conservan una fila de cero para cada persona excluida.

### Estado de cuentas de Salida (PartyBillsState)

partyId PK, revision bigint >=0, updatedAt. Cada creación, edición o eliminación nueva incrementa exactamente uno; marcar un aviso como leído no incrementa esta revisión. Serializa mutaciones y ordena snapshots/eventos.

### Aviso (BillNotice)

id UUID, partyId, recipientId, billId, billsRevision, changeKind (created/updated/deleted), billTitle, newShareCents (cero al borrar), previousShareCents opcional, newBalanceCents, createdAt, readAt nullable. Una fila por participante y operación nueva. El badge cuenta filas con readAt nulo. Los importes son instantáneas del momento del cambio y no se recalculan al consultar avisos antiguos.

### Operación idempotente (BillRequest)

partyId + requestId como clave, actorId, kind, payloadHash, expectedRevision, resultingRevision, billId y createdAt. Se guarda en la transacción de la mutación. Reintentar el mismo requestId con mismo actor, clase y contenido devuelve el estado actual con replay=true y no emite avisos ni cambia revisiones. Reutilizarlo con contenido diferente da INVALID_REQUEST. Su retención debe cubrir reintentos tardíos; no se purga automáticamente en este alcance.

### Snapshot de lectura

partyId, ownerId, currencyCode, weightsRevision, billsRevision, participants ordenados, bills vigentes con allocations, balances por accountId, notices propios y unreadCount. Se compone en una lectura coherente de servidor. En demo proviene de una única lectura del documento bajo el store. Invariantes: cada cuenta tiene exactamente una asignación por participante; suma de partes=totalCents; suma de balances=suma de totalCents vigentes.

## Cálculo exacto

Parsear decimal de dos posiciones sin usar Number para aritmética monetaria. Internamente BigInt; payload JSON usa enteros Number solo dentro de Number.MAX_SAFE_INTEGER. Base y cargo fijo vienen en centavos.

- Porcentaje: basisPoints = porcentaje * 100, entero entre 0 y 10000. chargeCents = (baseCents * basisPoints + 5000) / 10000 con división entera (half-up).
- Fijo: chargeCents = fixedCents.
- Total: baseCents + chargeCents; rechazar desbordamiento del límite seguro.
- Primero se reparte el total entre los grupos con al menos un miembro activo y las personas sueltas incluidas. El peso de cada bloque activo cuenta completo. Después se reparten los centavos de cada grupo entre sus miembros activos por el peso interno confirmado en SPEC-002. En cada nivel se aplica el mismo redondeo por residuos. En el externo, los empates usan la primera persona activa de cada bloque por orden de incorporación e identificador.
- En cada nivel, se multiplica el monto que se está repartiendo por el peso de la entrada y se calcula su cociente y residuo enteros con la suma de pesos del nivel. Se asignan primero los cocientes. Los centavos restantes se distribuyen por residuo descendente y, en empate, por el orden de incorporación e identificador.
- Calcular balances sumando allocations de cuentas con deletedAt nulo. Convertir a Number solo tras verificar rango seguro; servidor usa numeric exacto o bigint y comprueba el mismo límite.

Ejemplos: 10,00 entre tres iguales => 3,34/3,33/3,33 en orden de incorporación. Par 1x + single 1x con 0,03 => partes 0,01/0,01/0,01 según desempate. Si los pesos internos son iguales, sus partes pueden diferir en un centavo.

## Persistencia y permisos

Tablas propuestas public.party_bills, public.party_bill_allocations, public.party_bills_state, public.party_bill_notices y public.party_bill_requests. FKs compuestas partyId/billId y comprobaciones de monto/rango/estado evitan asociaciones cruzadas. Índices por partyId+createdAt para historial y recipientId+readAt para badge. Habilitar RLS en todas; SELECT de bills/allocations/state solo a miembros, SELECT/UPDATE de notices solo al destinatario (UPDATE restringido a readAt); requests sin acceso directo de cliente. Revocar escrituras directas de bills, allocations, state y requests a authenticated/anon. Las RPC SECURITY DEFINER comprueban auth.uid(), membresía/propiedad, usan search_path vacío y nombres calificados. No confiar en actor, totals ni allocations enviados desde UI.

Registrar state y notices en supabase_realtime. Un evento indica refrescar el snapshot; ningún payload de Realtime modifica balances directamente. Las migraciones nuevas siguen a 011 y se incorporan al setup generado.

## Transiciones

| Desde | Acción | Resultado |
| --- | --- | --- |
| Pesos sin confirmar | Agregar cuenta | Rechazo WRONG_PHASE/WEIGHTS_UNCONFIRMED. |
| Pesos confirmados, sin cuentas | Crear | Primera cuenta, partes, avisos y revision=1; pesos congelados. |
| Cuenta vigente | Editar con revisión actual | Nuevos datos/partes, revision de cuenta y Salida +1, avisos nuevos. |
| Cuenta vigente | Eliminar confirmado | deletedAt; revision de Salida +1; asignaciones excluidas de balance; avisos nuevos. |
| Cuenta eliminada | Editar/eliminar | Rechazo BILL_NOT_FOUND. |
| Cualquier mutación | Misma requestId y payload | replay sin escrituras nuevas. |
| Cualquier mutación | expectedRevision obsoleta | VERSION_CONFLICT, sin escrituras. |
| Aviso pendiente | Consultar | readAt fijado por destinatario; badge disminuye, sin cambio de balances. |
| Conexión perdida | Reconectar | Snapshot vigente; avisos pendientes recuperados. |

