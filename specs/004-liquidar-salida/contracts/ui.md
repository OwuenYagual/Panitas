# Contrato de interfaz móvil

## Navegación y estado

PartyHomeComponent conserva /party/:partyId con authenticatedGuard. Mostrar «Finalizar Salida» solo al anfitrión desde el lobby, pesos y cuentas. Distinguir «Cerrar ingreso». Desde PartyBillsComponent abrir «Liquidación» y permitir volver a cuentas. Resolver FINALIZED antes de montar pesos o cuentas editables. Reutilizar el detalle final y «Compartir resumen» desde los historiales de Inicio y Perfil, ordenados por cierre descendente sin duplicar id. Actualizar dashboardParties al finalizar, entrar o reconectar.

PartySettlementGateway ofrece lectura, observación, pagos, ofertas, decisiones, cierre y avisos según [RPC](rpc.md). La fachada expone Signals de detalle, conexión, operación en curso, avisos y error. Deshabilitar envíos repetidos y mutaciones sin conexión. Conservar el último detalle confirmado con indicador «Sin conexión». Ante conflicto, actualizar y solicitar una decisión nueva. Mostrar cada aviso una vez con actor, acción, importe, alcance y estado, además de contador de pendientes.

## Contenido y acciones

- Encabezado con nombre, total y por cobrar. Ticket de cada persona con cuota, importe asignado, deuda, estado y detalle por cuenta. Distinguir la parte propia del anfitrión del saldo por cobrar. Para coberturas parciales identificar cada relación junto a la cuota y conservar el estado del saldo restante.
- «Ya pagué» solo en deuda propia pendiente. «Confirmar pago» y «Volver a pendiente» según rol y estado. Sellos inclinados PAGADO, PENDIENTE, PENDIENTE DE CONFIRMAR y CUBIERTO POR [nombre]. Mostrar «Sin cuota» cuando corresponda.
- «Cubrir» permite persona, par, cuenta o Salida. Mostrar beneficiarios, partes, importe adicional y nuevo total antes de «Confirmar oferta». Indicar aceptaciones faltantes. Separar «Aceptar» de «Aceptar por todos». Mostrar «Rechazar» o «Cancelar oferta» según permiso. Mantener importes hasta la última aprobación.
- Antes de editar o eliminar, mostrar impactos devueltos por la vista previa. Antes del cierre mostrar saldo, ofertas que caducan y «Cierre irreversible». Permitir cancelar sin cambios. Tras cerrar, ocultar acciones de escritura y mostrar «Finalizada».
- Papercraft inspirado en Guilty as Sock!, contornos gruesos #1E1E1E, sombras desplazadas sin desenfoque, sellos legibles y texto directo sin subtítulos largos ni pasos numerados. Reutilizar la reserva inferior de party-home.component.scss de 86 px más área segura. Revisar también diálogos, foco, nombres largos y última acción a 320 y 390 px. Teclado y toque, nombres accesibles y cambios anunciados sin depender del color.

## Compartir

Generar texto puro desde la versión visible confirmada. Primera línea con nombre, fecha de cierre o creación y estado final o provisional. Segunda con moneda y total. Una línea breve por cuenta vigente y otra por integrante con asignado, deuda, estado y relaciones de cobertura con nombres e importes. Incluir por cobrar del anfitrión. Excluir códigos, enlaces, contactos e identificadores. Sin truncar personas.

Invocar navigator.share({text}) durante el gesto del usuario. AbortError termina sin copiar. Ante ausencia u otro error, usar navigator.clipboard.writeText y mostrar «Copiado» solo al resolver. Si falla, dejar el texto seleccionable. Probar las tres salidas con el mismo contenido.
