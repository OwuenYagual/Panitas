# Contracts: Party weights

Contratos propuestos para implementación. Modelos e invariantes: [data-model.md](../data-model.md). No representan endpoints ya implementados.

## Puerto de aplicación

Token `PARTY_WEIGHTS_GATEWAY`, seleccionado junto al adaptador de lobby en app.config.ts. Identidad del actor obtenida de AuthPort/JWT, nunca confiada a un ownerId recibido desde UI.

```typescript
interface PartyWeightsGateway {
  getSnapshot(partyId: string): Promise<WeightsSnapshot>;
  confirm(input: ConfirmWeightsInput): Promise<WeightsSnapshot>;
  observe(partyId: string, listener: (event: WeightsEvent) => void): () => void;
}
interface ConfirmWeightsInput {
  partyId: string;
  expectedRevision: number;
  requestId: string;
  blocks: readonly WeightBlock[];
}
type WeightsEvent =
  | { kind: 'snapshot'; snapshot: WeightsSnapshot }
  | { kind: 'connection'; state: 'connected' | 'reconnecting' | 'offline' }
  | { kind: 'error'; code: WeightsErrorCode; recoverable: boolean };
```

Tipos concretos de WeightBlock y WeightsSnapshot según data-model.md; contratos TS del módulo sin imports de transporte. Los casos de uso validan actor/contexto y reglas antes de enviar; los adaptadores validan forma de respuesta en runtime. El servidor repite todas las validaciones de negocio.

## Lectura Supabase

`POST /rest/v1/rpc/get_party_weights` con `{ "p_party_id": "UUID" }`.

- Requiere JWT válido y pertenencia a la Salida.
- Retorna un objeto WeightsSnapshot con campos camelCase, configuration y participants coherentes en una sola sentencia.
- Si fase abierta: WRONG_PHASE. Configuración ausente en fase cerrada después de migración: INVALID_CONFIGURATION; no crear filas desde esta lectura.
- No devuelve secretos, request hashes ni información de otras Salidas.
- RLS permite SELECT de la tabla a miembros. Si la función usa SECURITY DEFINER para componer el snapshot, debe comprobar explícitamente membresía antes de devolver datos.

## Confirmación Supabase

`POST /rest/v1/rpc/confirm_party_weights`:

```json
{
  "p_party_id": "UUID",
  "p_expected_revision": 0,
  "p_request_id": "UUID",
  "p_blocks": [
    {
      "kind": "pair",
      "members": [
        { "accountId": "UUID-A", "previousWeight": 2, "internalWeight": 2 },
        { "accountId": "UUID-B", "previousWeight": 3, "internalWeight": 3 }
      ],
      "weight": 1
    },
    { "kind": "single", "accountId": "UUID-C", "weight": 2 }
  ]
}
```

Se usa UUID real en ejecución; A/B/C son marcadores ilustrativos. Authorization Bearer y apikey pública igual que el adaptador existente.

Orden obligatorio:

1. Comprobar sesión; bloquear parties por id; exigir propietario y fase cerrada.
2. Bloquear fila de configuración; validar shape y pesos del payload, canonizar claves y calcular hash incluyendo orden de blocks/members.
3. Si requestId coincide con el último confirmado y expectedRevision/payload también coinciden, devolver el snapshot guardado sin incrementar revisión. Si coincide el ID pero cambia contenido/base: INVALID_REQUEST.
4. Para operación nueva, comparar expectedRevision; discrepancia produce VERSION_CONFLICT sin escribir. Un request antiguo distinto del último y con revisión anterior también produce conflicto, nunca una confirmación adicional.
5. Validar conjunto exacto de participantes y resto de invariantes; rechazar todo el agregado ante cualquier error.
6. Sustituir blocks, incrementar revisión una vez y escribir confirmedAt/confirmedBy y metadatos de idempotencia en la misma transacción. Retornar snapshot confirmado.

El reintento de una respuesta perdida conserva el requestId, expectedRevision y payload originales. Si otra operación ya fue confirmada después, el reintento recibe conflicto y recupera el estado vigente: no reaplica el estado viejo. No se garantiza historial ilimitado de requests.

Funciones SECURITY DEFINER con search_path vacío, nombres de tablas calificados y actor auth.uid(). Revocar EXECUTE a PUBLIC y anon, conceder únicamente a authenticated; helpers de validación internos sin ejecución pública. Escrituras REST directas a tablas revocadas.

## Errores

Exponer códigos estables, mapear excepciones SQL mediante códigos/mensajes controlados y no mostrar SQL crudo.

| Código | Uso y efecto |
| --- | --- |
| UNAUTHENTICATED | Sesión ausente/vencida; solicitar acceso, conservar borrador mientras la vista exista. |
| FORBIDDEN | No miembro al leer o no propietario al confirmar; no escribir ni devolver configuración ajena. |
| ROOM_NOT_FOUND | Salida inexistente o no visible; mensaje sin revelar datos. |
| WRONG_PHASE | Salida no está en configuración; actualizar contexto. |
| INVALID_CONFIGURATION | Peso/cuentas/pares inválidos o carga corrupta; no guardar, permitir actualizar. |
| INVALID_REQUEST | requestId inválido/reutilizado con contenido diferente o revisión fuera de rango. |
| VERSION_CONFLICT | Otra sesión confirmó; conservar borrador, ofrecer Cargar reparto, bloquear sobrescritura. |
| STORAGE_UNAVAILABLE | Red, almacenamiento o exclusión demo no disponible; mensaje breve y reintento. |

Ante fallo de envío no mostrar Reparto confirmado ni publicar cambios optimistas a invitados.

## Observación y versiones

- Realtime escucha INSERT/UPDATE de party_weight_configurations filtrado por party_id. El evento dispara lectura completa; no se aplica un fragmento JSON de transporte a las reglas.
- Polling de respaldo cada 1 s, sin lecturas solapadas, con refresco inmediato al recuperar conexión. El objetivo de <=3 s se verifica con latencias reales; no se garantiza durante desconexión.
- El puerto comunica conexión y fallos. Una revisión inferior nunca reemplaza otra superior. Para igual revisión se pueden actualizar nombres sin tocar el draft.
- Con borrador local, una revisión superior ajena activa conflicto. Con base limpia se acepta. Reconocer lastRequestId propio para resolver una confirmación cuya notificación llegó antes que la respuesta.
- unsubscribe elimina socket, heartbeat, timers y listeners. Usar generación de sesión/cancelación para ignorar respuestas tardías tras cambiar de Salida. Si se omite un refresco por estar ocupado, programar otro al concluir.

## Adaptador demo

- Mismo puerto, validaciones, errores y revisión; actor obtenido del AuthPort demo.
- Extraer el store de salas compartido y coordinar TODAS las mutaciones con Web Locks exclusivo global, pues la clave localStorage contiene todas las Salidas. Releer dentro del lock, hacer la transición, guardar una sola vez y notificar después del éxito.
- Una confirmación guarda blocks y metadatos en el documento StoredParty; el cierre inicializa ambos estados conjuntamente. summary() excluye explícitamente configuración y metadatos.
- BroadcastChannel y storage disparan lectura; polling mantiene respaldo. No hay sincronización demo entre dispositivos.
- Si Web Locks no existe o localStorage falla, retornar STORAGE_UNAVAILABLE para escritura sin simular que se guardó. Los tests inyectan un coordinador exclusivo determinista para ejercitar la misma sección crítica; el navegador valida la coordinación real.
- Migración de salas demo cerradas antiguas: inicialización 1x/revisión 0 bajo el mismo lock. Nunca convertir JSON corrupto en array vacío ni sobrescribirlo.

## Contrato de UI

- PartyHome conserva cabecera/contexto y navegación. En phase=LOBBY_OPEN muestra el lobby; en WEIGHT_CONFIGURATION monta solo PartyWeightsComponent, sin roster o invitación adicional.
- Una fila single contiene avatar, nombre, peso, disminuir, aumentar, Unir y handle de arrastre para anfitrión. Invitados ven contenido sin controles de edición. Disminuir deshabilitado en 1x.
- Cada single es drop-list conectado a otros singles, sortingDisabled=true; el handle contiene CdkDrag con accountId. Aceptar solo cuentas individuales distintas y drop real sobre destino. No usar moveItemInArray/transferArrayItem ni modificar arrays por índices del evento.
- Par muestra dos identidades, cinta decorativa, «Peso grupo», «Reparto interno» para las dos personas y Separar. No es origen ni destino de arrastre.
- Unir activa selección sobre LA MISMA lista. Elegir en un destino elegible usa la misma regla que soltar. Cancelar/Escape desactiva selección sin mutar estado. Tras unir, foco al bloque resultante; tras separar, a la primera fila restaurada. Anuncios aria-live para peso/agrupación/error; decoración no intercepta eventos.
- Confirmar reparto al final de lista, independiente de barra inferior; loading, conflicto y submitting bloquean confirmación. Submitting bloquea toda edición; al guardar muestra Reparto confirmado y conserva esta pantalla.
- Grid flexible desde 320 px; identidad puede ocupar varias líneas. Controles de peso permanecen en su fila. Reservar espacio inferior para barra fija y env(safe-area-inset-bottom); ningún scroll horizontal. Mantener bordes, sombras duras, cinta y textos compactos.

La confirmación valida y persiste `internalWeight`, un entero seguro positivo opcional por miembro. La ausencia conserva 1x para configuraciones anteriores. `previousWeight` se usa al separar.
