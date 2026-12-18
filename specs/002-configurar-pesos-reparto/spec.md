# Feature Specification: Configurar pesos de reparto

**Feature Branch**: Sin rama asociada; el espacio de trabajo no contiene un repositorio Git.

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Implementa la pantalla de configuración de pesos de reparto de una Salida (al cerrar el ingreso del lobby). Debe mostrar una única lista de participantes unidos (sin duplicar la lista del lobby). Cada fila de participante debe mostrar su avatar, nombre, peso asignado (por defecto 1x / partes iguales) y botones directos en la misma fila para aumentar o disminuir su peso. Además, debe permitir arrastrar (drag-and-drop) la fila de un participante sobre otro (como agrupar pestañas de navegador) para fusionarlos en un par compartido 50/50 con estética de cinta adhesiva (masking tape) y opción para separarlos, más un botón final para confirmar el reparto."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ajustar pesos en una sola lista (Priority: P1)

Como anfitrión, quiero revisar a las personas unidas y ajustar sus partes desde sus filas al cerrar el ingreso, sin recorrer dos listas.

**Why this priority**: Permite confirmar partes iguales o ajustar diferencias antes del reparto.

**Independent Test**: Cerrar un lobby con tres personas y ajustar el peso de una desde su fila.

**Acceptance Scenarios**:

1. **Given** un anfitrión y dos invitados unidos, **When** se cierra el ingreso, **Then** aparece Configurar pesos con esas tres personas una sola vez, sin conservar otra lista ni el bloque de invitación del lobby.
2. **Given** una configuración nueva, **When** se muestran las filas, **Then** cada una presenta avatar, nombre o alias, peso 1x y botones visibles de disminuir y aumentar en la misma fila.
3. **Given** una persona a 1x, **When** se pulsa aumentar y luego disminuir, **Then** pasa a 2x y vuelve a 1x sin cambiar otros pesos ni abrir otra pantalla.
4. **Given** una persona a 1x, **When** se muestra disminuir, **Then** está deshabilitado y no permite llegar a cero.
5. **Given** una persona sin foto o dos cuentas con igual nombre, **When** se muestran, **Then** se usan iniciales como avatar cuando falta la foto y cada cuenta conserva su propia fila.

---

### User Story 2 - Unir y separar un par compartido (Priority: P1)

Como anfitrión, quiero arrastrar una persona sobre otra para compartir una cuota con reparto interno ajustable y poder separarlas desde la misma lista.

**Why this priority**: El par compartido es la agrupación central solicitada y debe preservar la identidad de sus integrantes.

**Independent Test**: Con tres personas a 1x, unir dos, verificar un par de 1x compartido y una persona de 1x, y separar el par.

**Acceptance Scenarios**:

1. **Given** dos filas individuales, **When** se arrastra una sobre la otra, **Then** el destino indica que creará un par y al soltar ambas se unen en un bloque en la posición del destino, sin copias adicionales.
2. **Given** un par nuevo, **When** se muestra, **Then** se ven ambos avatares y nombres, «Peso grupo» de 1x y la sección «Reparto interno» y una cinta adhesiva que los une visualmente sin cubrir texto ni controles.
3. **Given** un par de 1x, **When** se aumenta su peso a 2x, **Then** cada integrante representa 1x; al disminuir vuelve a 1x compartido, 0,5x para cada uno.
4. **Given** dos personas con pesos 2x y 3x, **When** se unen, **Then** el par comienza en 1x compartido; **When** se pulsa Separar, **Then** recuperan sus filas con 2x y 3x, aunque se haya ajustado el peso del par.
5. **Given** una persona que usa teclado, toque sin arrastre o tecnología de asistencia, **When** activa Unir en una fila y elige otra persona disponible de la misma lista, **Then** se crea el mismo par y Separar también es accesible.
6. **Given** un arrastre sobre sí mismo, fuera de la lista, cancelado o sobre un par existente, **When** termina, **Then** no cambia ningún peso ni agrupación.

---

### User Story 3 - Confirmar el reparto (Priority: P1)

Como anfitrión, quiero confirmar los pesos y pares que veo para establecer la configuración compartida de la Salida.

**Why this priority**: Finaliza el flujo con una configuración recuperable y utilizable por el grupo.

**Independent Test**: Confirmar un par de 1x y una persona de 2x, reabrir la Salida y comprobar la configuración desde anfitrión e invitado.

**Acceptance Scenarios**:

1. **Given** todas las personas a 1x, **When** el anfitrión pulsa Confirmar reparto al final de la lista, **Then** se guarda sin exigir cambios y se muestra Reparto confirmado.
2. **Given** un par de 1x y una persona de 2x, **When** se confirma, **Then** sus proporciones son 1/6, 1/6 y 2/3 respectivamente, sin calcular importes monetarios en esta fase.
3. **Given** una confirmación en curso, **When** se intenta editar o reenviar, **Then** los controles están deshabilitados hasta conocer el resultado y no se generan confirmaciones duplicadas.
4. **Given** un fallo de confirmación, **When** se informa del resultado, **Then** se muestra un mensaje breve, se conservan los ajustes y se permite reintentar sin mostrar éxito.
5. **Given** un invitado unido, **When** consulta esta fase, **Then** ve el reparto compartido sin poder editar ni confirmar; recibe los cambios confirmados en un máximo de 3 segundos con conexión disponible.
6. **Given** una configuración confirmada, **When** se reabre la Salida o se reconecta, **Then** se recuperan pesos y pares guardados sin reiniciarlos.
7. **Given** otra sesión del anfitrión que confirmó cambios, **When** una sesión desactualizada intenta confirmar, **Then** se informa del conflicto y se ofrece cargar la configuración vigente sin sobrescribirla silenciosamente.
8. **Given** una pantalla móvil de 320 píxeles de ancho, **When** se recorre la lista, **Then** todas las acciones son alcanzables sin desplazamiento horizontal ni solapamiento con la navegación inferior fija.

### Edge Cases

- Una sola persona puede ajustar y confirmar; no tiene destinos para formar pares y su proporción sigue siendo el 100%.
- Una carga vacía o incompleta no permite confirmar; muestra un error y permite reintentar.
- Desconectarse no elimina a una persona ni cambia sus pesos. El ingreso permanece cerrado.
- Una persona no puede pertenecer a dos pares ni formar un par consigo misma; un par no admite una tercera persona u otro par. Para cambiar de compañero se separa primero.
- Soltar fuera de un destino válido no elimina ni reordena personas.
- Un estado con cuentas duplicadas, ausentes o ajenas al conjunto cerrado se rechaza al confirmar y pide actualizar antes de reintentar.
- Nombres largos, foto ausente y texto ampliado no deben ocultar el peso ni impedir identificar integrantes o alcanzar controles.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Tras cerrar el ingreso, la Salida MUST mostrar Configurar pesos en lugar del lobby, manteniendo la identificación de la Salida y una sola lista de participantes incorporados, incluido el anfitrión, sin bloque de invitación.
- **FR-002**: Cada cuenta MUST aparecer exactamente una vez, como fila individual o integrante de un par. Agrupar MUST cambiar el número de bloques visibles, sin cambiar las personas incluidas.
- **FR-003**: Cada fila individual MUST mostrar avatar o iniciales, nombre o alias, peso con sufijo x y botones directos de disminuir y aumentar. Una configuración nueva MUST iniciar con 1x por persona.
- **FR-004**: Los pesos editables individuales y compartidos MUST ser enteros positivos; cada pulsación MUST sumar o restar 1x, sin modificar otros bloques. Disminuir MUST estar deshabilitado en 1x.
- **FR-005**: Solo el anfitrión MUST poder editar y confirmar; los invitados MUST disponer de una vista de consulta sin acciones de edición.
- **FR-006**: Arrastrar una fila individual sobre otra MUST indicar el destino válido y crear un par al soltar. Un arrastre cancelado o inválido MUST conservar exactamente el estado anterior.
- **FR-007**: Cada par MUST contener dos cuentas distintas y comenzar con peso de grupo 1x. Cada peso interno parte del peso individual anterior a la unión. Se conserva por separado el peso previo para poder restaurarlo al separar.
- **FR-008**: El bloque del par MUST mostrar ambos avatares y nombres, controles independientes bajo «Peso grupo» y «Reparto interno», y la acción Separar. La cinta adhesiva MUST dejar visibles los textos y controles.
- **FR-009**: Separar MUST reemplazar el par por dos filas contiguas con sus pesos individuales previos. Una persona MUST pertenecer como máximo a un par y un par MUST NOT admitir integrantes adicionales ni otros pares.
- **FR-010**: Unir y elegir compañero en la lista existente MUST ofrecer el mismo resultado sin arrastre mediante teclado, toque y tecnología de asistencia. Cada control MUST identificar acción y destinatario; los cambios MUST comunicarse sin depender solo del color.
- **FR-011**: La suma externa MUST contar el peso de cada bloque una vez. La proporción de un miembro de un par es la proporción externa del grupo multiplicada por su fracción interna. Las proporciones MUST sumar exactamente el 100%.
- **FR-012**: Al final de la lista MUST existir Confirmar reparto, habilitado para el anfitrión cuando estén todas las cuentas del conjunto cerrado exactamente una vez, con pesos válidos, carga completa y sin operaciones pendientes.
- **FR-013**: Confirmar MUST guardar conjuntamente pesos y pares asociados a la Salida y mostrar éxito solo al confirmarse. Durante el envío MUST impedir edición y envíos duplicados; un fallo MUST conservar ajustes y permitir reintentar.
- **FR-014**: El reparto confirmado MUST recuperarse al reabrir o reconectarse y reflejarse en las vistas conectadas en un máximo de 3 segundos. Una confirmación desactualizada MUST informar el conflicto y permitir recuperar el estado vigente antes de reenviar.
- **FR-015**: La pantalla MUST usar textos breves, estética táctil de papelería, bordes marcados y sombras duras. MUST evitar subtítulos extensos, indicadores Paso X y contenedores sin relación funcional.
- **FR-016**: Desde 320 píxeles de ancho, la lista y sus acciones MUST funcionar sin desplazamiento horizontal. La navegación inferior fija a Inicio, Crear / Unirse y Perfil y las áreas seguras MUST NOT ocultar contenido ni confirmación.
- **FR-017**: Esta fase MUST mantener cerrado el ingreso y conservar a las personas desconectadas. MUST NOT permitir añadir, eliminar o sustituir participantes.

### Key Entities *(include if feature involves data)*

- **Salida**: Actividad existente con anfitrión e ingreso cerrado, a la que pertenece el reparto.
- **Participante**: Cuenta incorporada antes del cierre, con identidad estable, nombre o alias y avatar opcional; figura individualmente o en un único par.
- **Configuración de reparto**: Conjunto completo de bloques individuales y pares, versión vigente y estado de confirmación; determina proporciones para todos.
- **Peso individual**: Partes de una persona sin agrupar; comienza en 1x y se conserva como antecedente mientras está en un par.
- **Par compartido**: Dos participantes con peso de grupo positivo y pesos internos editables. Los pesos previos se conservan para separar.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: En el 100% de las pruebas de apertura, unión, separación y reconexión, cada cuenta del conjunto cerrado aparece exactamente una vez y ninguna queda fuera del reparto.
- **SC-002**: Un peso cambia en una pulsación desde su fila y las partes iguales pueden confirmarse en una pulsación, sin pantallas adicionales.
- **SC-003**: Con seis participantes, al menos el 90% de anfitriones de prueba ajusta un peso, crea un par y confirma en menos de 60 segundos sin ayuda.
- **SC-004**: En el 100% de los ejemplos de aceptación, las proporciones suman el 100%. Cambiar los pesos internos solo altera las proporciones entre los miembros del mismo grupo.
- **SC-005**: El flujo de ajustar, unir, separar y confirmar se completa tanto con toque como con teclado sin arrastre y con el mismo resultado.
- **SC-006**: En todas las pruebas a 320 y 390 píxeles de ancho se alcanza cada control sin desplazamiento horizontal ni solapamiento con la navegación inferior.
- **SC-007**: Los clientes conectados ven el reparto confirmado en un máximo de 3 segundos y todas las reaperturas recuperan los pesos y pares guardados.
- **SC-008**: En el 100% de pruebas de confirmación fallida, repetida o desactualizada no aparece éxito falso ni se sobrescribe silenciosamente un reparto más reciente.

## Assumptions

- Se amplía la transición de `specs/001-create-party-lobby/spec.md` y se reutilizan cuentas, perfiles, rol de anfitrión, conjunto de incorporaciones y navegación existentes.
- Se interpreta par compartido como compartir una parte, no sumar los pesos previos: un par nuevo vale 1x total, 0,5x por integrante. Un par de 1x y una persona de 1x representan 25%, 25% y 50%.
- El incremento es 1x y el mínimo editable es 1x, sin máximo de negocio requerido en esta fase. Los pesos internos usan el mismo intervalo de enteros seguros. Un par de una configuración anterior sin pesos internos conserva la proporción 1:1.
- Separar restaura los pesos anteriores a la unión, aunque se haya ajustado el peso compartido. El par ocupa la posición del destino; al separar aparece primero el destinatario y luego la persona arrastrada.
- Los invitados consultan el último reparto compartido; los ajustes del anfitrión se publican al confirmar. Recuperar borradores tras cerrar o recargar queda fuera del alcance.
- Confirmar establece una configuración utilizable por fases posteriores y muestra el resultado en esta pantalla. Crear gastos, repartir importes, redondear moneda, liquidar deudas y diseñar la pantalla siguiente quedan fuera del alcance.
- Se requiere conexión para cargar y confirmar. Un fallo conserva el borrador mientras la pantalla siga abierta; reabrir recupera la última configuración confirmada.
