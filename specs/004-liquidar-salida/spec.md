# Feature Specification: SPEC-004 · Liquidación y cierre de la Salida

**Feature Branch**: Sin rama asociada. El espacio de trabajo carece de repositorio Git.

**Created**: 2026-12-17

**Status**: Draft

**Input**: Liquidar las cuentas de una Salida, registrar pagos, cubrir cuotas con doble confirmación, cerrar definitivamente y compartir el resultado.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Consultar la liquidación (Priority: P1)

Como participante quiero saber cuánto me corresponde, cuánto debo al anfitrión y cuánto gastamos.

**Why this priority**: Todos los pagos y coberturas dependen del reparto exacto.

**Independent Test**: Usar un anfitrión de peso 1 y un par de peso 2 con Ana y Luis en proporción interna 1 a 2.

**Acceptance Scenarios**:

1. **Given** una cuenta de $10.01 para todos, **When** se consulta el detalle, **Then** corresponden $3.34 al anfitrión, $2.22 a Ana y $4.45 a Luis.
2. **Given** la cuenta anterior, **When** se agrega otra de $3.00 sin Luis, **Then** el total es $13.01, el anfitrión asume $4.34 y debe cobrar $8.67, Ana debe $4.22 y Luis $4.45.
3. **Given** ambas cuentas, **When** se elimina la segunda, **Then** vuelven los importes originales sin redistribuir centavos.

### User Story 2 - Registrar y verificar un pago (Priority: P1)

Como participante quiero avisar que pagué y como anfitrión quiero verificar el cobro o corregir un error.

**Why this priority**: Distinguir un aviso de un cobro evita dar por saldada una deuda antes de tiempo.

**Independent Test**: Abrir la Salida en dos sesiones, avisar, confirmar, recargar y corregir.

**Acceptance Scenarios**:

1. **Given** Ana debe $4.22, **When** pulsa «Ya pagué», **Then** ambas sesiones muestran «Pendiente de confirmar» y siguen pendientes $4.22.
2. **Given** ese aviso, **When** el anfitrión confirma, **Then** Ana ve «Pagado», importe $4.22 y deuda $0.00 incluso al volver a entrar.
3. **Given** un aviso o pago erróneo, **When** el anfitrión lo devuelve a «Pendiente», **Then** reaparece la deuda íntegra una sola vez.

### User Story 3 - Cubrir cuotas con consentimiento (Priority: P1)

Como integrante quiero asumir cuotas de otros y conocer el importe exacto antes de aceptar.

**Why this priority**: Una oferta unilateral no puede cambiar quién debe pagar.

**Independent Test**: Usar sesiones separadas para oferente, beneficiarios y anfitrión. Repetir con persona, par, cuenta y Salida.

**Acceptance Scenarios**:

1. **Given** los $13.01 del segundo escenario, **When** Luis confirma que ofrece cubrir a Ana, **Then** ella recibe la solicitud pendiente y ambos conservan sus deudas.
2. **Given** la oferta, **When** Ana acepta, **Then** Ana ve $0.00 y «Cubierto por Luis», Luis debe $8.67 y el total sigue en $13.01.
3. **Given** el anfitrión ofrece cubrir al par, **When** acepta solo Ana, **Then** nada cambia hasta que Luis también acepta. Al completar las aceptaciones el anfitrión asume $13.01 y queda por cobrar $0.00.
4. **Given** Luis ofrece cubrir la segunda cuenta completa, **When** el anfitrión acepta por todos, **Then** Luis asume los $3.00 aunque estaba excluido, Ana conserva $2.22 y el anfitrión conserva $3.34 de la primera.
5. **Given** Luis ofrece cubrir la Salida completa, **When** el anfitrión acepta, **Then** Luis debe $13.01 y los demás quedan cubiertos. En ensayos separados, rechazar o cancelar antes de completarla conserva todos los importes y avisa a los involucrados.

### User Story 4 - Finalizar y consultar el historial (Priority: P1)

Como anfitrión quiero fijar el resultado aunque falten pagos. Como integrante quiero consultarlo después.

**Why this priority**: El cierre establece un registro definitivo para todo el grupo.

**Independent Test**: Cerrar con pagos y ofertas pendientes mientras otra sesión conserva una edición abierta.

**Acceptance Scenarios**:

1. **Given** una Salida abierta, **When** el anfitrión confirma el cierre, **Then** se conservan deudas y estados, caducan ofertas pendientes y todos ven «Finalizada» en Inicio y Perfil.
2. **Given** el cierre, **When** otra sesión guarda la edición o intenta confirmar un pago, **Then** se rechaza el cambio y se muestra el mismo resultado que en el historial.

### User Story 5 - Compartir el resultado (Priority: P2)

Como participante quiero enviar un resumen legible sin transcribir el ticket.

**Why this priority**: Facilita comunicar el resultado fuera de Panitas.

**Independent Test**: Comparar el texto compartido con el copiado en un dispositivo sin menú para compartir.

**Acceptance Scenarios**:

1. **Given** una Salida finalizada con pagos y coberturas, **When** se pulsa «Compartir resumen», **Then** el texto coincide con el historial e identifica a cada pagador y beneficiario.
2. **Given** que compartir no está disponible, **When** se pulsa el botón, **Then** se copia el mismo texto y aparece «Copiado». Si se deniega la copia queda texto seleccionable.

### Edge Cases

- Sin cuentas se permite cerrar con total cero, sin acciones de pago ni cobertura. Estar excluido de todas las cuentas no equivale a estar cubierto.
- Si dos ofertas compiten por una cuota, solo la primera confirmación completa válida puede transferirla. La otra caduca íntegramente.
- Si el cierre coincide con otra acción, se incluye únicamente lo confirmado antes del cierre. Repetir el cierre conserva el mismo historial.
- Ante desconexión se indica el estado de conexión y se conserva el último resultado confirmado. Al volver se recuperan cambios y avisos omitidos sin duplicados.
- Verificar nombres largos, último ticket y acciones con teclado y toque en ambos anchos móviles.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** Mostrar a cada integrante el total de cuentas vigentes con cargos, su desglose y el importe de cada persona. Sumar las partes guardadas por cuenta según SPEC-003, sin repartir de nuevo el total acumulado.
- **FR-002** Respetar el reparto confirmado de SPEC-002. En cada cuenta se aplica primero el peso externo de cada bloque con miembros activos y después el peso interno entre activos del par. Los excluidos reciben cero. En ambos niveles los centavos sobrantes van a las mayores fracciones, con desempate por incorporación e identificador estable del primer activo del bloque o de la persona.
- **FR-003** Operar en centavos exactos. El importe asignado es la cuota original más coberturas asumidas menos cedidas. Los importes son no negativos y suman el gasto total. Mostrar por separado la parte propia del anfitrión y su saldo por cobrar, igual a la suma de deudas aún abiertas de los demás.
- **FR-004** Cada persona distinta del anfitrión con importe positivo inicia en «Pendiente». Solo ella puede declarar «Ya pagué» por su importe completo. Solo el anfitrión puede pasar de «Pendiente de confirmar» a «Pagado» o devolver cualquiera de esos dos estados a «Pendiente». Solo «Pagado» descuenta el importe del saldo por cobrar. Ocultar acciones de pago para importes cero.
- **FR-005** Cualquier integrante, incluido el anfitrión, puede ofrecer cubrir una persona o un par en todas las cuentas vigentes, una cuenta completa o toda la Salida. Mostrar antes de confirmar el alcance, nombres, cuotas a trasladar y total adicional. Conservar la parte propia del oferente sin duplicarla. Rechazar ofertas sin importe transferible.
- **FR-006** Exigir «Confirmar oferta» del pagador y aceptación expresa de todos los demás beneficiarios con cuota positiva o del anfitrión en su representación. El anfitrión oferente requiere la aceptación de todos los beneficiarios. Nadie puede aprobar ambos lados. Mostrar aceptaciones faltantes y mantener «Pendiente» sin efecto económico hasta completar el consentimiento.
- **FR-007** Al completar la aprobación, transferir simultáneamente cada cuota una sola vez. Identificar «Cubierto por [nombre]» y a quién cubre cada pagador. Una cobertura de cuenta deja en cero solo las cuotas de esa cuenta. Conservar las demás deudas y mostrar todos los pagadores cuando difieran entre cuentas.
- **FR-008** Mientras esté pendiente, permitir cancelar al oferente y rechazar a cualquier beneficiario o al anfitrión que pueda representarlo. La primera decisión terminal impide cambios posteriores. Un rechazo descarta toda la oferta.
- **FR-009** Impedir transferir dos veces la misma cuota original, encadenar coberturas o modificar mediante cobertura un pago declarado o confirmado. Si existe conflicto en el alcance, rechazar la operación completa e identificar el motivo. Para corregir un pago se aplica FR-004.
- **FR-010** Revalidar importes, alcance y participantes al aceptar. Si cambian, caduca la oferta pendiente y se requiere otra. Al editar o eliminar una cuenta, retirar las transferencias de esa cuenta cuyas cuotas cambien o desaparezcan, conservar las demás y avisar a los afectados. Antes de guardar, advertir qué coberturas y pagos se verán afectados. Todo importe personal modificado vuelve a pendiente si es positivo, con el registro anterior disponible para revisión.
- **FR-011** Avisar dentro de la aplicación al oferente, beneficiarios y anfitrión sobre recepción, cada aceptación, confirmación final, rechazo, cancelación o caducidad. Identificar actor cuando proceda, alcance, importe y estado. Mostrar aviso inmediato e indicador de avisos sin leer.
- **FR-012** Persistir saldos, estados, decisiones y cierre. Reflejarlos sin recargar en todas las sesiones autorizadas. Ignorar duplicados y cambios antiguos, rechazar decisiones obsoletas y permitir reintentar fallos sin mostrar éxitos prematuros.
- **FR-013** Restringir lectura a integrantes autenticados de la Salida y avisos a sus destinatarios. Aplicar permisos por acción incluso ante accesos directos. Un intento ajeno o sin permiso no debe revelar datos ni alterar registros.
- **FR-014** Solo el anfitrión puede finalizar en cualquier momento. Mostrar antes de confirmar el saldo por cobrar, ofertas pendientes y carácter irreversible. Cancelar el diálogo conserva la Salida abierta. Al confirmar, fijar fecha, composición, reparto, cuentas, coberturas efectivas, importes y estados de pago. Caducar solicitudes pendientes sin transferencias.
- **FR-015** Una Salida finalizada queda en solo lectura para todos. Bloquear alta, edición y eliminación de cuentas, cambios de pesos, grupos, exclusiones, participantes, pagos y cualquier acción de cobertura, incluso desde sesiones antiguas. Impedir reapertura.
- **FR-016** Mostrar una sola entrada por Salida finalizada en el historial de Inicio y Perfil de cada integrante, con nombre, fecha, total y acceso al mismo detalle de solo lectura.
- **FR-017** Ofrecer «Compartir resumen» a cada integrante desde la liquidación y el historial. Incluir nombre, fecha, moneda, total gastado, títulos e importes de cuentas vigentes y una línea por persona con importe, saldo, estado y relaciones de cobertura. Identificar resultados abiertos como provisionales. Omitir datos de contacto, enlaces de ingreso e identificadores privados.
- **FR-018** Abrir el menú de compartir del dispositivo. Si no está disponible o falla, intentar copiar el texto al portapapeles. Confirmar únicamente la copia exitosa y permitir selección manual si falla. Respetar la cancelación voluntaria sin copiar.
- **FR-019** Usar tickets de papel recortado al estilo «Guilty as Sock!», bordes gruesos #1E1E1E y sombras duras desplazadas sin difuminado. Aplicar sellos inclinados «PAGADO», «PENDIENTE», «PENDIENTE DE CONFIRMAR» y «CUBIERTO POR…» sin tapar nombres ni montos. Usar «Sin cuota» para ceros por exclusión y «Por cobrar» para el saldo del anfitrión.
- **FR-020** Usar textos directos, sin relleno conversacional, subtítulos extensos ni «Paso X». A 320 y 390 px reservar espacio para barra inferior fija y área segura, permitir desplazar todo el contenido por encima de ellas sin desplazamiento horizontal. Dar nombres accesibles a controles, admitir toque y teclado y distinguir estados mediante texto.

### Key Entities

- **Liquidación** agrupa las cuentas vigentes, el total, los importes asignados y el saldo por cobrar de una Salida.
- **Pago** vincula persona, importe declarado, estado y decisión del anfitrión.
- **Solicitud de cobertura** identifica oferente, beneficiarios, cuotas por cuenta, consentimientos y resultado. Solo una confirmada genera transferencias.
- **Cierre** conserva el resultado definitivo consultado desde ambos historiales y usado para compartir.
- **Aviso** vincula un cambio con su destinatario y estado de lectura.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001** En el 100% de los casos de reparto, edición, exclusión y cobertura, la diferencia entre gasto e importes asignados es de cero centavos. La deuda abierta coincide con el saldo por cobrar.
- **SC-002** En los cuatro alcances, cero transferencias sin consentimiento completo y exactamente una por cuota al completar la aprobación, incluso con reintentos simultáneos.
- **SC-003** Con conexión estable, los cambios y avisos aparecen en todas las sesiones correspondientes en un máximo de 3 segundos. Tras reconectar se recupera el 100% de los estados vigentes.
- **SC-004** Ningún intento sin autorización o posterior al cierre cambia el resultado. Ambos historiales y el resumen coinciden en el 100% de los importes y estados.
- **SC-005** A 320 y 390 px, todas las acciones son alcanzables sin solapamiento. En una prueba con cinco personas, al menos cuatro identifican sin ayuda quién debe pagar, quién ya pagó y quién cubrió a quién, y comparten o copian el resumen en menos de un minuto.

## Assumptions

- Se mantienen la membresía cerrada de SPEC-001, los pares confirmados de SPEC-002 y la moneda y cuotas de SPEC-003. El anfitrión adelantó el gasto. Panitas registra pagos externos completos. Quedan fuera el movimiento de dinero, abonos parciales y reembolsos.
- La oferta explícita cuenta como primera confirmación. La cobertura alcanza las cuotas originales existentes al aceptarla. Las cuentas futuras quedan fuera. Una edición que altera un pago exige volver a verificarlo manualmente.
- El cierre congela incluso pagos pendientes. El resumen usa la fecha de cierre o, mientras siga abierta, la fecha de creación de la Salida.
