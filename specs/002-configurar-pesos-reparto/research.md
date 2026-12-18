# Research: Configurar pesos de reparto

Fecha: 2026-12-16. Investigación de código local y documentación oficial; todas las decisiones resueltas.

## 1. Integración y límites

**Decision**: Ampliar `features/party` con componente/facade y puerto propios de pesos. Mantener `WEIGHT_CONFIGURATION` tras confirmar y registrar confirmedAt/revision, sin inventar otra fase.

**Rationale**: `party.model.ts` solo define LOBBY_OPEN y WEIGHT_CONFIGURATION. `party-home.component.html` actualmente mantiene el roster del lobby después del cierre; ramas excluyentes eliminan la duplicación. Los perfiles y participantes actuales no tienen foto: usar iniciales y admitir avatarUrl opcional en el modelo de presentación, sin introducir carga de fotos ni migrar perfiles.

**Alternatives considered**: Añadir todo al componente raíz aumentaría su acoplamiento. Un módulo de gastos o una nueva fase excede el alcance.

## 2. Arrastre para fusionar

**Decision**: Añadir Angular CDK compatible con Angular 22. Cada fila individual será un drop-list conectado a los otros individuales, con sortingDisabled y un drag identificado por accountId. El destino y la fuente se resuelven por identidad, nunca por índices temporales del DOM. Al soltar en destino válido se invoca la misma regla pura que utiliza Unir; no se transfieren arrays mediante helpers de reordenamiento. Pares no son fuentes ni destinos.

**Rationale**: La constitución exige CDK. Sus predicados de entrada y desactivación de sorting permiten modelar unión sobre una fila sin convertir la lista en reordenable. Usar un handle evita interferir con los botones; validar isPointerOverContainer, fuente distinta y elegibilidad antes de unir. Probar el comportamiento real en navegador, porque jsdom no valida colisiones geométricas. [Guía oficial Angular](https://angular.dev/guide/drag-drop) y [API CdkDropList](https://angular.dev/api/cdk/drag-drop/CdkDropList).

**Alternatives considered**: HTML drag nativo incumple la constitución. Una sola lista ordenable confunde mover con agrupar. Bibliotecas de terceros añaden una dependencia innecesaria.

## 3. Interacción accesible

**Decision**: Botón Unir inicia selección sobre las filas existentes, con Elegir y Cancelar; no aparece otro roster. Teclado y toque siguen exactamente la misma operación de dominio. Anunciar cambios mediante región aria-live y trasladar foco al bloque resultante o a la primera fila restaurada. Decoración de cinta aria-hidden y pointer-events:none; bloques con botones nativos y nombres accesibles.

**Rationale**: El arrastre no cubre por sí solo todos los usuarios y dispositivos. El modo de selección conserva una sola lista. Limitar estados de selección y limpiarlos al cambiar de Salida evita unir cuentas fuera de contexto.

**Alternatives considered**: Lista secundaria en un modal duplica la representación. Exigir un gesto largo como única alternativa no cumple teclado/tecnología de asistencia.

## 4. Pesos y exactitud

**Decision**: Uniones discriminadas single/pair; pesos enteros seguros positivos, 1x inicial, paso 1x. Cada par guarda los pesos individuales previos y comienza con 1x independiente de ellos. Internamente usar unidades dobles y racionales BigInt: individuo 2w, cada integrante de par w, denominador común 2 por suma de pesos de bloques. Convertir a texto solo para visualización, sin persistir porcentajes redondeados.

**Rationale**: Evita errores por normalización decimal y preserva exactamente la suma y el 50/50. Validar entradas Number.isSafeInteger y convertir cada peso a BigInt antes de sumar. El límite representacional no es un máximo de negocio.

**Alternatives considered**: Sumar pesos previos al unir contradice el supuesto de compartir una parte. Decimales binarios o porcentajes almacenados dificultan la suma exacta y futuras asignaciones.

## 5. Persistencia, autorización y concurrencia real

**Decision**: Tabla `party_weight_configurations` con una fila por Salida, bloques JSONB y revisión. Inicializar en la transacción de close_party con el bloqueo de parties que ya comparten join_party y close_party. Confirmar mediante RPC autenticada con expectedRevision y requestId, validación de conjunto exacto y bloqueo en orden parties/configuración. Snapshot de lectura en una sola sentencia; no combinar lecturas independientes.

**Rationale**: El agregado elimina confirmaciones parciales. SELECT FOR UPDATE serializa confirmaciones y cierre/ingreso; CAS rechaza la sesión desactualizada. RLS permite lectura de miembros y RPC permite escritura solo al propietario. SECURITY DEFINER requiere búsqueda vacía, nombres calificados y permisos explícitos. [Bloqueos PostgreSQL](https://www.postgresql.org/docs/17/explicit-locking.html), [funciones Supabase](https://supabase.com/docs/guides/database/functions) y [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

**Alternatives considered**: Guardar cada fila por separado expone conjuntos parciales. Solo bloquear el botón no protege otra sesión. Columnas adicionales en parties mezclan el agregado con PartySummary y amplían eventos de lobby innecesariamente.

## 6. Paridad del demo

**Decision**: Conservar almacenamiento demo existente, agregando configuración opcional a StoredParty y un store interno compartido. Toda mutación de salas, incluida create/join/close, hará read-modify-write dentro del mismo lock exclusivo global `panitas.demo.parties.write`. Releer dentro del lock y comprobar revisión antes de guardar. Usar proyección explícita de summary. Configuración ausente en una sala cerrada antigua se inicializa a revisión 0 bajo el mismo lock. Sin Web Locks, devolver STORAGE_UNAVAILABLE para escritura; nunca simular exclusión con temporizadores.

**Rationale**: Todas las salas comparten una clave localStorage, por lo que un lock solo por Salida o solo para confirmar aún permite perder cambios. Web Locks coordina pestañas del mismo origen en contexto seguro. [Web Locks API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API).

**Alternatives considered**: IndexedDB transaccional también resuelve la carrera, pero exige migrar el almacenamiento de salas y sus escritores. Guardar otra clave independiente complica la atomicidad del cierre e inicialización. Un check de versión sin exclusión no es atómico.

## 7. Observación y recuperación

**Decision**: Observar la nueva tabla por Realtime y usar lectura de respaldo cada 1 s, sin solapamientos y con cleanup. Emitir snapshot y estado de conexión tipados. Descartar snapshots con revisión inferior; para la misma revisión aceptar actualización de perfiles sin reemplazar el borrador. Un snapshot superior marca conflicto si hay cambios locales; no los sustituye automáticamente. Una respuesta confirmada actualiza base y limpia dirty. Si llega el mismo requestId por observación antes que la respuesta, reconocer el envío propio.

**Rationale**: `observeLobby` actual oculta fallos y no ve la nueva tabla. Su polling de 2500 ms deja escaso margen frente a <=3 s. La revisión evita invertir estados por respuestas tardías y conserva los cambios pendientes.

**Alternatives considered**: Reutilizar sin cambios el observer de lobby pierde conexión, revisión y eventos del agregado. Reemplazar cada vez el draft borraría cambios sin confirmar.

## Resultado

Sin decisiones de producto pendientes. La versión exacta compatible de CDK se resolverá al instalar y quedará fijada en el lockfile; no se afirma una versión publicada no verificada. Los objetivos de tiempo dependen de conexión disponible y deberán medirse en aceptación. Los tests, instalación y migraciones descritos son trabajo de implementación, no resultados ejecutados durante este plan.
