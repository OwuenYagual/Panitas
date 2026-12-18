# Data Model: Configurar pesos de reparto

## Agregados y campos

### Participante de la vista

| Campo | Tipo | Regla |
| --- | --- | --- |
| accountId | string UUID | Identidad de pertenencia, única en el conjunto cerrado. |
| displayName | string | Nombre/alias existente; puede repetirse entre cuentas. |
| joinedAt | ISO timestamp | Orden inicial por joinedAt, desempate accountId. |
| avatarUrl | string opcional | Solo si ya existe una fuente fiable; en el proyecto actual se muestran iniciales. No forma parte de blocks. |

La pertenencia se obtiene de party_participants y no se cambia en esta fase. No se almacenan nombres/fotos en los bloques para evitar suplantar o duplicar identidad.

### WeightBlock (unión discriminada)

| Variante | Campos | Reglas |
| --- | --- | --- |
| single | kind: single, accountId, weight | Una cuenta; peso entero seguro >=1. |
| pair | kind: pair, members: [miembroDestino, miembroArrastrado], weight | Exactamente dos cuentas distintas; peso compartido entero seguro >=1. |
| miembro de pair | accountId, previousWeight, internalWeight opcional | Ambos pesos son enteros seguros positivos. Al unir, el interno se inicializa con el anterior. Al cambiarlo, el anterior se conserva para Separar. Si falta el interno, se interpreta como 1. |

Los singles se identifican en la vista con `single:accountId`; los pares mediante las dos identidades en su orden estable. No se necesitan identificadores aleatorios para bloques. `blocks` es un array ordenado; ese orden se persiste y no se deduce de pesos.

Unir(source, target) elimina ambos singles y reemplaza al target por pair([target, source], weight=1), conservando el orden relativo de los bloques restantes. Separar sustituye el par por sus singles, destino primero. Una nueva unión vuelve a capturar los pesos individuales vigentes.

### WeightConfiguration

| Campo | Tipo | Regla |
| --- | --- | --- |
| partyId | UUID | FK y clave única de configuración. |
| revision | entero seguro >=0 | 0 inicial; aumenta exactamente uno por confirmación nueva. |
| blocks | WeightBlock[] | No vacío; cubre exactamente todas las cuentas cerradas una sola vez. |
| confirmedAt | ISO timestamp o null | null en revisión 0; tiempo del servidor tras confirmar. |
| confirmedBy | UUID o null | Propietario autenticado; nunca se confía en dato del cliente. |
| lastRequestId | UUID o null | Identifica el último envío confirmado. |
| lastExpectedRevision | entero o null | Revisión base del último envío para reconocer su reintento. |

Metadatos internos adicionales: `lastPayloadHash` calculado por el backend sobre representación canónica validada de blocks, sin cambiar su orden. No se expone el hash ni se acepta del cliente.

### WeightsSnapshot

Una lectura coherente incluye partyId, ownerId, phase, participants y configuration. La fase debe ser WEIGHT_CONFIGURATION. El servidor compone el snapshot en una única sentencia SQL con joins/agregación, manteniendo la misma revisión y conjunto de integrantes. El demo construye el snapshot a partir de una sola lectura del documento guardado.

### Estado de edición (solo memoria)

- baseSnapshot: última configuración publicada conocida.
- draftBlocks y baseRevision: copia editable y revisión en la que empezó.
- status: loading | ready | submitting | conflict | failed.
- dirty: existe una diferencia respecto a la base.
- connection: connected | reconnecting | offline.
- joinSourceAccountId: selección accesible opcional, anulada al cancelar/unir/cambiar de Salida.
- pendingRequest: requestId, expectedRevision y copia inmutable de blocks para reintentar un resultado ambiguo. Se conserva hasta éxito o descarte explícito; no se recicla para otro contenido.

No se persiste borrador, selección ni estado de conexión.

## Invariantes de validación

1. Comparar el conjunto de accountId de blocks con el conjunto cerrado: misma cardinalidad, igualdad exacta y ninguna repetición. Debe incluir al anfitrión.
2. Aceptar solo variantes y campos documentados; rechazar referencias a cuentas ajenas, pares anidados, arrays de miembros con tamaño distinto de dos y self-pair.
3. Validar pesos, previousWeight e internalWeight como enteros entre 1 y Number.MAX_SAFE_INTEGER inclusive. Nunca redondear o truncar un dato inválido. UI impide incrementar si el siguiente valor no es representable y comunica el límite técnico.
4. Al crear par el peso compartido es 1; ajustar ese peso no cambia previousWeight. Separar recupera esos antecedentes incluso tras recarga de una configuración confirmada.
5. Fase cerrada, conjunto cargado completo y actor propietario son precondiciones para confirmar; la comprobación de servidor es obligatoria aunque la UI deshabilite acciones.
6. Confirmación nueva exige expectedRevision igual a la revisión guardada. Un reintento idéntico de la última operación se reconoce antes de esa comparación.
7. Mantener phase=WEIGHT_CONFIGURATION al confirmar; no reabrir ingreso ni eliminar personas desconectadas.

## Proporciones exactas

Sea S la suma de los pesos de bloques calculada con BigInt:

- Una persona suelta de peso w tiene proporción w/S, con S igual a la suma de los pesos de los bloques.
- Cada miembro de un par con peso de grupo g y peso interno i tiene proporción (g × i)/(S × I), donde I es la suma de los pesos internos del par.

Se pueden reducir fracciones mediante máximo común divisor. El cálculo convierte cada entero seguro a BigInt antes de sumar; nunca suma primero con Number. No se serializan BigInt, fracciones derivadas ni porcentajes redondeados; se derivan de blocks. Los rótulos 0,5x/1x son formato visual, no entrada de cálculo monetario.

| Bloques | Proporciones de personas |
| --- | --- |
| single 1x, single 1x, single 1x | 1/3, 1/3, 1/3 |
| pair 1x, single 1x | 1/4, 1/4, 1/2 |
| pair 1x, single 2x | 1/6, 1/6, 2/3 |
| pair 2x, single 1x | 1/3, 1/3, 1/3 |
| single 3x | 1 |

## Persistencia real

Nueva tabla `public.party_weight_configurations`:

- party_id UUID PK/FK a parties, ON DELETE CASCADE.
- revision bigint con check >=0 y <=9007199254740991.
- blocks JSONB no nulo, array no vacío. Validación semántica exhaustiva en RPC y helper privado, sin escritura directa cliente.
- confirmed_at timestamptz, confirmed_by FK profiles, ambos nulos en estado inicial.
- last_request_id UUID, last_expected_revision bigint y last_payload_hash text; nulos al inicializar y escritos conjuntamente al confirmar.
- RLS SELECT para miembros; revocar INSERT/UPDATE/DELETE a anon/authenticated. Agregar tabla a publicación Realtime.

No se guardan snapshots monetarios ni se añade una tabla por persona. El orden de bloqueo siempre es parties y luego configuración, compatible con cierre e ingreso existentes. RPC de lectura y confirmación devuelven revisiones como números solo dentro del rango seguro.

## Inicialización y compatibilidad

- Nueva implementación de close_party: bajo el bloqueo existente, cambiar fase e insertar configuración inicial (revision=0, singles 1x, confirmedAt=null) en la misma transacción. Un segundo cierre no reinicia nada.
- Migración: crear tabla y funciones, reemplazar close_party y completar configuraciones ausentes para Salidas ya cerradas en una operación de migración coordinada que bloquee escrituras concurrentes relevantes. Nunca sobrescribir una fila existente; no marcar backfill como confirmado.
- Demo: StoredParty añade configuración opcional y metadatos internos; las Salidas abiertas antiguas siguen válidas. Una cerrada sin configuración recibe el mismo estado inicial bajo el lock global, una única vez. PartySummary se proyecta explícitamente para excluir estos campos.
- JSON inválido/corrupto provoca error de carga, no una configuración vacía ni una reinicialización que borre estado confirmado.

## Transiciones

| Desde | Acción | Hasta / efecto |
| --- | --- | --- |
| LOBBY_OPEN | close_entry | WEIGHT_CONFIGURATION + configuración inicial atómica. |
| loading | snapshot válido | ready, base y draft equivalentes. |
| ready | ajustar/unir/separar | ready con dirty=true; solo propietario. |
| ready | confirmar | submitting, request inmutable, controles bloqueados. |
| submitting | éxito o evento propio confirmado | ready, base/draft guardados, dirty=false, revisión nueva. |
| submitting | fallo recuperable | ready con borrador intacto, error y reintento de la misma operación. |
| ready/submitting | revisión ajena superior con borrador | conflict; conservar draft y bloquear nueva confirmación. |
| conflict | Cargar reparto | ready con última base y draft sustituido explícitamente. |
| ready sin cambios | revisión superior | actualizar base/draft automáticamente. |
| cualquier estado | evento de revisión inferior | ignorar; no retroceder. |
| loading | fallo o snapshot inválido | failed, reintentar carga; confirmar bloqueado. |
| cualquier estado | destruir/cambiar de Salida | cancelar observación y descartar resultados de la sesión anterior. |
