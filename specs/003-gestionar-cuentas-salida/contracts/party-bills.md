# Contracts: Party bills

Diseño propuesto, aún no implementado. Entidades y reglas: [data-model.md](../data-model.md).

## Puerto de aplicación

Token PARTY_BILLS_GATEWAY registrado en app.config.ts con adaptador Supabase o demo según la configuración existente. Actor obtenido de AuthPort/JWT, nunca de un campo de UI.

```typescript
type BillCategory = 'restaurant' | 'arcade' | 'transport' | 'drinks' | 'other';
type BillCharge =
  | { kind: 'none' }
  | { kind: 'tip' | 'tax'; mode: 'percent'; basisPoints: number }
  | { kind: 'tip' | 'tax'; mode: 'fixed'; fixedCents: number };
interface BillDraft { title: string; category: BillCategory; baseCents: number; charge: BillCharge; includedParticipantIds?: string[] | null }
interface BillMutation {
  partyId: string;
  requestId: string;
  expectedBillsRevision: number;
  kind: 'create' | 'update' | 'delete';
  billId?: string;
  draft?: BillDraft; // create/update only
}
interface BillsSnapshot {
  partyId: string;
  ownerId: string;
  currencyCode: string;
  weightsRevision: number;
  billsRevision: number;
  participants: WeightParticipant[];
  bills: PartyBill[];
  balances: { accountId: string; amountCents: number }[];
  notices: BillNotice[]; // only current actor
  unreadCount: number;
}
type BillsEvent =
  | { kind: 'snapshot'; snapshot: BillsSnapshot }
  | { kind: 'connection'; state: 'connected' | 'reconnecting' | 'offline' }
  | { kind: 'error'; code: BillsErrorCode; recoverable: boolean };
interface PartyBillsGateway {
  getSnapshot(partyId: string): Promise<BillsSnapshot>;
  mutate(input: BillMutation): Promise<{ snapshot: BillsSnapshot; replay: boolean }>;
  markNoticesRead(partyId: string, noticeIds: string[]): Promise<BillsSnapshot>;
  observe(partyId: string, listener: (event: BillsEvent) => void): () => void;
}
```

El contrato TS real debe usar uniones discriminadas para que delete no acepte draft y create exija draft. El cliente valida datos para feedback inmediato; servidor valida de nuevo y calcula total/partes. Todas las cifras monetarias y revisiones del JSON son enteros seguros. No se serializa BigInt.

## RPC Supabase

- `get_party_bills(p_party_id uuid)`: requiere JWT y pertenencia; devuelve BillsSnapshot de una lectura coherente. Sin pesos confirmados devuelve WEIGHTS_UNCONFIRMED. No devuelve avisos de terceros ni request ledger.
- `mutate_party_bill(p_party_id uuid, p_request_id uuid, p_expected_bills_revision bigint, p_kind text, p_bill_id uuid, p_draft jsonb)`: requiere anfitrión y pesos confirmados. El servidor genera billId en create, valida formato y rango, calcula cargo y reparto, y retorna `{snapshot,replay}`. Para delete, p_draft debe ser null; para create, p_bill_id debe ser null. Update/delete requieren billId vigente de esa Salida.
- `mark_party_bill_notices_read(p_party_id uuid, p_notice_ids uuid[])`: requiere destinatario autenticado; solo marca sus IDs de esa Salida. Idempotente. Retorna snapshot actualizado.

La propiedad `includedParticipantIds` acepta UUID únicos de miembros de la Salida o null. En alta, omitirla o enviar null incluye a todos. En edición, omitirla conserva la selección existente y enviar null vuelve a incluir a todos. Una lista vacía, con duplicados o con usuarios ajenos devuelve INVALID_BILL.

El snapshot incluye la selección y un importe de cero para los excluidos. En creación reciben aviso las personas incluidas, en edición la unión de las selecciones anterior y nueva, y en eliminación la selección anterior.

Orden transaccional de mutación: identificar actor; bloquear parties, party_weight_configurations, party_bills_state y cuenta objetivo; validar propietario y peso confirmado; buscar requestId y comprobar huella/actor; comparar expectedBillsRevision; validar cuenta/draft; calcular importes exactos; escribir cuenta, asignaciones, state, avisos y ledger; devolver snapshot. El replay se comprueba antes de comparar la revisión esperada, pero después de autorización. Un request antiguo idéntico no repite efectos aunque la revisión actual haya avanzado.

El RPC de pesos existente debe rechazar nueva confirmación si existe cualquier party_bills, incluso eliminada, bajo el bloqueo parties. Mensaje estable BILLS_EXIST; la vista de pesos puede comunicar que el reparto quedó cerrado.

## Errores

| Código | Comportamiento |
| --- | --- |
| UNAUTHENTICATED | Pedir acceso, conservar formulario durante la vista. |
| FORBIDDEN | No miembro al leer, no anfitrión al mutar o aviso ajeno. |
| ROOM_NOT_FOUND | Salida ausente/no visible, sin filtrar datos. |
| WEIGHTS_UNCONFIRMED | Volver a pantalla de pesos; no guardar cuenta. |
| INVALID_BILL | Campo, monto, porcentaje, categoría o total inválido; marcar campo. |
| INVALID_REQUEST | UUID/revisión inválida o requestId reutilizado con otro contenido. |
| BILL_NOT_FOUND | Cuenta ausente, de otra Salida o eliminada. |
| VERSION_CONFLICT | Refrescar y revisar antes de nuevo envío. |
| STORAGE_UNAVAILABLE | Mostrar error breve y permitir reintento. |

Una respuesta ambigua conserva requestId, expectedBillsRevision, kind y payload inmutables para reintentar. No mostrar éxito ni alterar balances confirmados hasta recibir snapshot o reconocer el request en una observación.

## Observación

Suscribir cambios de party_bills_state filtrados por partyId y avisos propios. Cada evento desencadena getSnapshot; usar fallback de lectura cada 1 s, sin llamadas solapadas, y refresco al reconectar. Aplicar solo billsRevision monotónica para cuentas y balances. Para igual revisión, permitir actualización de readAt/unreadCount. Si hay formulario local modificado y llega una revisión superior, conservarlo y mostrar conflicto; nunca sobrescribirlo automáticamente. Un aviso con billsRevision superior al último visto en la sesión activa produce toast una sola vez. Los avisos recuperados en carga inicial actualizan badge/lista, sin toast histórico. Dispose cierra socket, temporizadores y lecturas tardías.

## Adaptador demo

Extender StoredParty con bills, allocations, state, notices y request ledger opcionales. Inicializar estructura vacía bajo DemoPartyStore.write, sin resetear salas antiguas. Todas las mutaciones pasan por el lock global existente, leen el documento vigente, aplican las mismas reglas, escriben una vez y emiten evento después de éxito. BroadcastChannel/storage y fallback refrescan otras pestañas del mismo origen; no se promete sincronización entre dispositivos. La identidad sale del AuthPort demo.

## Contrato de UI

PartyHome muestra PartyWeightsComponent si pesos sin confirmar; si están confirmados, muestra PartyBillsComponent con historial, balances y Agregar cuenta. La navegación inferior se mantiene fija. Un botón de notificaciones en la cabecera muestra unreadCount y abre una lista de avisos propios. Cada aviso recién recibido tiene toast/banner con parte y acumulado. El formulario presenta título, cinco categorías, monto, tipo y modo opcional de cargo, cargo calculado y total previo a Guardar. El detalle lista cada persona y parte. El formulario permite personalizar la selección y bloquea el guardado sin participantes. Editar reutiliza el formulario con la selección guardada; Eliminar pide confirmación. Invitados solo consultan. Tickets con borde grueso, sombra dura, dentado inferior y sello; textos breves, foco y aria-live para cambios. A 320/390 px, reservar espacio por encima de bottom-nav y safe area para Guardar y demás acciones.

La RPC asigna primero los centavos a bloques activos por peso externo. Luego distribuye cada cuota entre sus miembros activos por peso interno. Al quedar una sola persona del grupo, recibe toda su cuota. Las asignaciones registradas antes de la migración 016 se conservan hasta que se edite la cuenta.
