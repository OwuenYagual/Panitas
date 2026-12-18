# Feature Specification: Gestionar cuentas de una Salida

**Feature Branch**: Sin rama asociada; el espacio de trabajo no contiene un repositorio Git.

**Created**: 2026-12-16

**Status**: Draft

**Input**: Gestión de múltiples cuentas por Salida tras confirmar SPEC-002, con cargos opcionales, asignación exacta, historial, balances y avisos en tiempo real.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Registrar y repartir cuentas (Priority: P1)

Como anfitrión, quiero registrar varias cuentas y conocer cuánto paga cada participante según el reparto confirmado.

**Why this priority**: Convierte los pesos de la Salida en importes pagables.

**Independent Test**: Confirmar un reparto con un par y una persona individual; guardar dos cuentas y verificar desgloses y acumulados.

**Acceptance Scenarios**:

1. **Given** una Salida con reparto confirmado, **When** el anfitrión abre Agregar cuenta, **Then** puede ingresar título corto, categoría, monto y un cargo opcional de propina o impuesto por porcentaje o monto fijo.
2. **Given** una cuenta de 10,00 y tres participantes con proporciones iguales, **When** se guarda, **Then** se asignan 3,34, 3,33 y 3,33 en orden estable y suman 10,00.
3. **Given** un par de 1x compartido y una persona de 1x, **When** se guarda una cuenta de 0,03, **Then** se aplican proporciones de 25%, 25% y 50%; los centavos suman 0,03 y las dos mitades difieren como máximo en 0,01.
4. **Given** monto de 10,00 y propina de 10%, **When** se guarda, **Then** el cargo es 1,00 y se reparten 11,00.
5. **Given** datos inválidos o reparto sin confirmar, **When** se intenta guardar, **Then** no se crea la cuenta y se señala el dato a corregir.

---

### User Story 2 - Consultar historial y balances (Priority: P1)

Como participante, quiero ver cada cuenta, mi parte y mi acumulado en la Salida.

**Why this priority**: Permite comprobar el importe vigente de manera transparente.

**Independent Test**: Guardar varias cuentas y comparar, como invitado, las partes individuales con el balance general.

**Acceptance Scenarios**:

1. **Given** dos cuentas guardadas, **When** se abre la Salida, **Then** ambas aparecen en el historial con título, categoría, total final y acceso al detalle.
2. **Given** una cuenta, **When** se abre el detalle, **Then** se ven monto, cargo, total final y asignación de cada participante, incluidos los integrantes de un par por separado.
3. **Given** varias cuentas, **When** se consulta el balance, **Then** cada persona ve sus importes por cuenta y su acumulado; la suma de acumulados equivale a la suma de totales finales vigentes.
4. **Given** ninguna cuenta, **When** se abre la Salida, **Then** aparece un estado vacío y balance 0,00.

---

### User Story 3 - Corregir una cuenta (Priority: P1)

Como anfitrión, quiero editar o eliminar una cuenta equivocada para actualizar los balances.

**Why this priority**: Evita saldos incorrectos después de una corrección.

**Independent Test**: Editar monto y cargo, verificar nuevas partes, eliminar la cuenta y comprobar que deja de contar.

**Acceptance Scenarios**:

1. **Given** una cuenta guardada, **When** el anfitrión la edita y guarda, **Then** se reemplazan juntos sus datos, asignaciones y balances.
2. **Given** una cuenta guardada, **When** el anfitrión confirma Eliminar, **Then** desaparece del historial vigente y sus asignaciones dejan de contar.
3. **Given** un invitado, **When** abre el detalle, **Then** puede consultarlo sin acciones de editar o eliminar.
4. **Given** un error o una versión antigua, **When** se intenta modificar, **Then** se conserva el último estado confirmado y se permite recargar y reintentar sin sobrescribir cambios nuevos.

---

### User Story 4 - Recibir cambios en tiempo real (Priority: P2)

Como participante conectado, quiero enterarme de los cambios y ver mi total nuevo sin recargar.

**Why this priority**: Mantiene al grupo informado tras cada cuenta o corrección.

**Independent Test**: Abrir la Salida en dos sesiones; agregar, editar y eliminar como anfitrión y verificar aviso, badge y balance del invitado.

**Acceptance Scenarios**:

1. **Given** un invitado conectado, **When** se confirma una cuenta nueva o editada, **Then** recibe un toast o banner con su parte en esa cuenta y su nuevo acumulado; historial y balance se actualizan.
2. **Given** una cuenta eliminada, **When** se confirma, **Then** el aviso indica que su parte dejó de contar y muestra el acumulado nuevo.
3. **Given** un aviso nuevo, **When** llega, **Then** aumenta el badge de pendientes; al consultarlo, deja de contarse.
4. **Given** desconexión temporal, **When** la persona vuelve, **Then** recupera cuentas, balances y avisos pendientes sin duplicados.

### Edge Cases

- Los importes pequeños, incluso 0,01, se reparten por centavos; ningún importe es negativo y la suma siempre cuadra.
- El cargo porcentual se redondea una vez al centavo más cercano, con empate hacia arriba, antes de repartir.
- Los empates de residuos se resuelven por orden de incorporación y después por identificador estable; recargar no cambia el resultado.
- Dos integrantes de un par pueden diferir un centavo cuando la cantidad no permite mitades idénticas.
- Reintentos o cambios simultáneos no crean cuentas duplicadas ni aplican una corrección dos veces.
- Una pérdida de conexión durante el guardado no muestra éxito hasta conocer el resultado confirmado.
- Títulos largos, texto ampliado y varios avisos no ocultan totales ni acciones.
- Un enlace directo o una petición modificada no permite acceder a cuentas de otra Salida.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: La gestión de cuentas MUST estar disponible tras confirmar SPEC-002. Cada cuenta MUST pertenecer a una Salida y usar su moneda.
- **FR-002**: El anfitrión MUST poder agregar múltiples cuentas con título de 1 a 40 caracteres tras quitar espacios exteriores, categoría obligatoria (Restaurante, Arcade, Transporte, Bebidas u Otros) y monto base positivo con máximo dos decimales.
- **FR-003**: Una cuenta MUST admitir cero o un cargo adicional: propina o impuesto, por porcentaje entre 0% y 100% con máximo dos decimales, o monto fijo no negativo con máximo dos decimales. El formulario MUST mostrar cargo y total final antes de guardar.
- **FR-004**: El total final MUST ser monto base más cargo. El porcentaje MUST calcularse sobre el monto base y redondearse una vez al centavo más cercano, con empate hacia arriba.
- **FR-005**: El total final MUST repartirse en dos niveles. Primero se distribuyen los centavos entre participantes sueltos y grupos activos, usando el peso externo de cada bloque. Un grupo aporta su peso completo si tiene al menos un miembro activo y cero si no tiene ninguno. Después se divide la cuota entera de cada grupo entre sus miembros activos según sus pesos internos. Las personas excluidas pagan cero.
- **FR-006**: Las partes MUST tomar sus cocientes enteros y distribuir centavos residuales a las mayores fracciones; en ambos niveles los empates MUST usar orden de incorporación e identificador estable, usando la primera persona activa como referencia de cada bloque en el nivel externo. Las partes MUST ser no negativas y sumar exactamente el total final.
- **FR-007**: Guardar una cuenta MUST conservar sus partes individuales y la versión de reparto usada. Reabrir o reconectar MUST recuperar el mismo desglose.
- **FR-008**: El historial MUST listar cuentas vigentes por creación, más reciente primero, y ofrecer detalle con monto, cargo, total final y parte de cada persona, incluidos integrantes de pares.
- **FR-009**: El balance por participante MUST ser la suma de sus partes de cuentas vigentes. La suma de balances MUST igualar el total de esas cuentas; sin cuentas MUST mostrarse cero.
- **FR-010**: Solo el anfitrión MUST poder editar o eliminar. Editar MUST sustituir datos, partes y balances como un único cambio confirmado; eliminar MUST requerir confirmación y excluir la cuenta de balances e historial vigentes.
- **FR-011**: Agregar, editar y eliminar MUST resistir reintentos duplicados y rechazar modificaciones basadas en una versión antigua. Los fallos MUST conservar el último estado confirmado.
- **FR-012**: Cuentas, desgloses y avisos MUST guardarse en Supabase con políticas RLS: solo participantes autenticados leen cuentas y desgloses de su Salida, solo cada destinatario lee y marca sus avisos, y solo el anfitrión cambia cuentas. La autorización MUST aplicarse también al acceso directo a los datos.
- **FR-013**: Los participantes conectados MUST ver historial y balance nuevos dentro de 3 segundos de un cambio confirmado, sin recargar. Al reconectar MUST recuperar estado confirmado y avisos pendientes.
- **FR-014**: Al crear, deben recibir un aviso solo las personas incluidas. Al editar, se avisa a las incluidas y a quienes acaban de quedar excluidos, con parte cero para estos últimos. Al eliminar, se avisa a quienes participaban. Cada aviso MUST incluir tipo, título, parte nueva o retirada y acumulado, con toast o banner e indicador de pendientes.
- **FR-015**: Cada cuenta MUST verse como ticket con borde grueso, sombra dura, borde dentado inferior y sello de categoría o estado. La interfaz MUST evitar microcopy conversacional, subtítulos largos y etiquetas Paso X.
- **FR-016**: A 320 y 390 píxeles, historial, detalle y formulario MUST funcionar sin desplazamiento horizontal; la navegación inferior fija y las áreas seguras MUST dejar visibles campos y acciones.
- **FR-017**: Acciones y avisos MUST funcionar con toque y teclado, tener nombres accesibles y no depender solo del color.
- **FR-018**: El alcance MUST limitarse a cuentas, asignaciones y balances; no incluye pagos, liquidación ni cambios de pesos o participantes tras confirmación.

- **FR-019**: Agregar y Editar MUST permitir personalizar participantes con un interruptor y una lista de nombres e iniciales. Una cuenta nueva parte con todos incluidos y el interruptor apagado. Al editar se carga la selección guardada. Al apagarlo se incluyen todos. Guardar MUST requerir al menos una persona y el servidor MUST rechazar listas vacías, repetidas o ajenas a la Salida.
- **FR-020**: Una cuenta parcial MUST mostrar «Solo X de Y» en el ticket y distinguir a las personas excluidas en el detalle. La selección MUST persistir por cuenta y recuperarse al reabrirla. Las cuentas anteriores a esta función incluyen a todos.

### Key Entities *(include if feature involves data)*

- **Salida**: Actividad con moneda, anfitrión, participantes cerrados y pesos confirmados.
- **Cuenta de gasto**: Título, categoría, monto base, cargo, total final, versión y estado dentro de una Salida.
- **Asignación de cuenta**: Importe exacto en centavos de una persona para una cuenta y versión de reparto.
- **Balance de participante**: Suma de asignaciones de cuentas vigentes.
- **Aviso de cuenta**: Cambio confirmado, parte y acumulado del destinatario, con estado pendiente o consultado.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: En el 100% de pruebas con importes entre 0,01 y 10.000,00, las partes suman cada total final y los balances suman todas las cuentas vigentes al centavo.
- **SC-002**: En el 100% de recargas y reconexiones, las cuentas conservan las mismas partes en centavos.
- **SC-003**: Con seis participantes, al menos el 90% de anfitriones de prueba agrega una cuenta y encuentra su detalle en menos de 60 segundos sin ayuda.
- **SC-004**: En al menos el 95% de cambios confirmados, participantes conectados ven historial y balance, y los destinatarios reciben aviso y badge actualizados en 3 segundos o menos.
- **SC-005**: En el 100% de pruebas de edición, eliminación, reintento y conflicto, los balances coinciden con cuentas confirmadas y no se duplica ningún cambio.
- **SC-006**: En el 100% de pruebas de acceso, usuarios ajenos no leen cuentas, invitados pueden consultarlas y solo el anfitrión las modifica.
- **SC-007**: A 320 y 390 píxeles, el 100% de campos y acciones se alcanza sin desplazamiento horizontal ni solapamiento con la navegación inferior.

## Assumptions

- SPEC-001 aporta Salida, participantes, anfitrión y moneda; SPEC-002 aporta pesos y pares confirmados.
- «Monto total» introducido se interpreta como importe antes de propina o impuesto. Solo se admite uno de estos cargos por cuenta.
- La moneda de la Salida admite dos decimales en este flujo y no se convierten divisas.
- Cada cuenta conserva el reparto confirmado con el que se guardó; cambiar pesos después de crear cuentas requiere reglas futuras.
- El badge cuenta avisos pendientes de la persona autenticada. Abrir la lista de avisos los marca como consultados, también para el anfitrión.
- Supabase es el almacén compartido solicitado; las políticas RLS protegen cuentas, asignaciones y avisos.

