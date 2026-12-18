# Feature Specification: Crear Salida y lobby

**Feature Branch**: `001-create-party-lobby`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Acceso inicial por Login, Inicio para cuentas autenticadas, barra inferior fija, creacion compacta de Salidas y opcion de compartir invitaciones."

## Clarifications

### Session 2026-12-16

- Q: Account policy? A: All participants, including the host, require an account.
- Q: Sign-in methods? A: Email/password, Google, and Facebook.
- Q: Lobby display name? A: Use the account profile name or alias.

## User Scenarios & Testing _(mandatory)_

### User Story 0 - Iniciar sesion y abrir Inicio (Priority: P1)

Como usuario, quiero llegar primero a un formulario de inicio de sesion y, al autenticarme, ver mis salidas y actividad relevante, para retomar un plan o crear uno nuevo rapidamente.

**Independent Test**: Abrir sin sesion y comprobar Login sin bienvenida ni registro visible; iniciar sesion y comprobar Inicio y navegacion inferior.

**Acceptance Scenarios**:

1. **Given** que no hay sesion, **When** se abre la ruta raiz, **Then** aparece Login con correo, contrasena, Google/Facebook y un enlace discreto para registro.
2. **Given** una sesion iniciada, **When** se abre Inicio, **Then** se ven accesos rapidos, salidas activas/recientes y actividad relevante.
3. **Given** una pantalla autenticada, **When** se navega en movil, **Then** una barra inferior fija ofrece Inicio, Crear / Unirse y Perfil, con accion central destacada.

---

### User Story 1 - Crear una Salida (Priority: P1)

Como anfitrion con una cuenta, quiero crear una Salida con nombre y fecha, y hora opcional, para invitar a sus participantes.

**Why this priority**: La Salida es el espacio comun que da contexto a los participantes y a la division posterior de gastos.

**Independent Test**: Crear una Salida con nombre valido y comprobar que abre el lobby con fecha, invitacion y el anfitrion.

**Acceptance Scenarios**:

1. **Given** el formulario de creacion, **When** se abre, **Then** la fecha se inicializa en hoy y solo se solicitan nombre, fecha y hora opcional.
2. **Given** que no se selecciona hora, **When** se crea la Salida, **Then** se trata como una actividad de todo el dia y no se muestra una hora inventada.
3. **Given** que se selecciona una hora, **When** se crea la Salida, **Then** el lobby muestra fecha y hora.
4. **Given** que falta el nombre o la fecha es invalida, **When** se confirma el formulario, **Then** se indica el campo que debe corregirse y no se crea la sala.

---

### User Story 2 - Compartir y unirse a una sala (Priority: P1)

Como invitado con una cuenta, quiero unirme a una Salida abierta escaneando su QR o ingresando el codigo numerico, para participar con el nombre o alias de mi perfil visible ante el grupo.

**Why this priority**: El lobby aporta valor cuando los invitados pueden entrar facilmente desde sus propios dispositivos.

**Independent Test**: Iniciar sesion en una cuenta desde otro dispositivo, unirse mediante QR y mediante codigo, y comprobar que cada cuenta aparece una sola vez con el nombre o alias que figura en el perfil.

**Acceptance Scenarios**:

1. **Given** una sala abierta, **When** un invitado con sesion iniciada escanea el QR, **Then** llega al ingreso de esa sala y se incorpora con el nombre o alias de su perfil.
2. **Given** una sala abierta, **When** el invitado con sesion iniciada ingresa el codigo valido, **Then** se une y aparece en el lobby con el nombre o alias de su perfil.
3. **Given** un codigo inexistente o una sala cerrada, **When** el invitado intenta continuar, **Then** recibe un mensaje claro y no se incorpora.
4. **Given** que una cuenta no tiene nombre o alias de perfil, **When** intenta unirse, **Then** se solicita completar el perfil y no se incorpora.
5. **Given** que el anfitrion ve el QR y el codigo, **When** selecciona Compartir, **Then** puede enviar o copiar un mensaje con el enlace directo de invitacion.

---

### User Story 3 - Ver el lobby y cerrar ingresos (Priority: P2)

Como anfitrion, quiero ver la lista y el total de participantes confirmados con cambios en tiempo real, y cerrar el ingreso cuando el grupo esta listo, para avanzar a la configuracion de pesos.

**Why this priority**: El anfitrion necesita confirmar quien se unio y controlar el paso a la siguiente fase.

**Independent Test**: Abrir el lobby en dos dispositivos, unirse desde uno y verificar la actualizacion en el otro; luego cerrar ingresos y comprobar la transicion.

**Acceptance Scenarios**:

1. **Given** participantes unidos, **When** se muestra el lobby, **Then** aparecen sus nombres y un contador que coincide con la lista, incluido el anfitrion.
2. **Given** el lobby abierto en varios dispositivos, **When** alguien se une, **Then** los otros clientes conectados reciben la nueva lista y el contador en un maximo de 3 segundos.
3. **Given** el anfitrion en un lobby abierto, **When** cierra ingresos, **Then** la sala deja de aceptar incorporaciones y los clientes avanzan a configuracion de pesos.
4. **Given** una sala cerrada, **When** un invitado intenta entrar con codigo o QR anterior, **Then** se le informa que los ingresos finalizaron y no puede entrar.
5. **Given** una desconexion temporal mientras el lobby sigue abierto, **When** el participante se reconecta, **Then** ve la lista y el contador vigentes.

### Edge Cases

- Dos salas se crean simultaneamente: cada una recibe un codigo distinto mientras esta activa.
- Un QR ilegible o un codigo mal formado permite corregir el dato sin perder el contexto.
- Los nombres o alias de perfil repetidos son permitidos; cada cuenta incorporada sigue siendo una entrada distinguible.
- Si el anfitrion cierra la sala durante el ingreso, se rechaza la incorporacion si la sala ya estaba cerrada al confirmarse.
- Una reconexion no duplica al participante y recupera el estado actual.
- Una fecha no valida impide crear la Salida hasta que se corrija.
- Si la hora queda vacia, la salida se conserva como actividad de todo el dia y no muestra una hora inventada.
- Si Web Share no esta disponible o falla, Compartir copia al portapapeles el mensaje y el enlace.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: La ruta inicial MUST mostrar Login con correo/contrasena y Google/Facebook; el registro MUST estar disponible mediante un enlace discreto y no sera la vista inicial.
- **FR-002**: Despues del inicio de sesion, Inicio MUST mostrar accesos rapidos, resumen de salidas activas/recientes y actividad relevante de la cuenta.
- **FR-003**: Toda pantalla autenticada MUST ofrecer una barra inferior fija con Inicio, Crear / Unirse y Perfil; Crear / Unirse MUST ser la accion central destacada y la barra no debe tapar contenido.
- **FR-004**: Crear una Salida MUST solicitar nombre y fecha; la fecha MUST iniciar en hoy y la hora MUST ser opcional. Si se omite hora, la Salida es de todo el dia.
- **FR-005**: El formulario de creacion MUST omitir descripciones, subtitulos extensos, cards genericas innecesarias e indicadores de progreso "Paso X". La moneda MUST usar el valor predeterminado del producto.
- **FR-006**: El sistema MUST validar nombre y fecha y asociar mensajes de error al campo que requiere correccion.
- **FR-007**: Al crear una Salida, el sistema MUST asignar un codigo numerico unico entre salas abiertas y mostrarlo al anfitrion.
- **FR-008**: El sistema MUST mostrar un codigo QR que abra el flujo para unirse a la sala correspondiente.
- **FR-009**: El boton Compartir MUST invocar el menu nativo de compartir cuando esta disponible y ofrecer copia al portapapeles como alternativa; el mensaje MUST incluir el enlace directo de invitacion.
- **FR-010**: El sistema MUST permitir a una persona con cuenta unirse a una sala abierta mediante codigo numerico o QR; su identidad de cuenta MUST identificarla en el lobby.
- **FR-011**: El sistema MUST rechazar codigos inexistentes y salas cerradas, informando el motivo.
- **FR-012**: El lobby MUST mostrar nombre, fecha, hora cuando exista, moneda, lista de participantes y total, incluido el anfitrion.
- **FR-013**: El sistema MUST actualizar lista y total de clientes conectados dentro de 3 segundos tras una incorporacion confirmada.
- **FR-014**: Tras una desconexion temporal, el sistema MUST permitir recuperar el lobby actualizado al reconectarse mientras siga abierto.
- **FR-015**: Solo la cuenta que es propietaria de la Salida MUST poder cerrar el ingreso, incluso si inicia sesion en otro dispositivo.
- **FR-016**: Al cerrar el ingreso, el sistema MUST impedir nuevas incorporaciones y avanzar a la configuracion de pesos.
- **FR-017**: Una incorporacion confirmada MUST aparecer una sola vez ante reintentos o reconexiones.
- **FR-018**: El sistema MUST permitir crear cuenta e iniciar sesion con correo/contrasena, Google o Facebook.
- **FR-019**: La interfaz MUST usar textos directos y compactos, elementos visuales papercraft/sticker y evitar descripciones extensas y cards genericas.

### Key Entities _(include if feature involves data)_

- **Salida**: Plan grupal con nombre, moneda, fecha y hora, descripcion opcional, codigo de acceso y estado de ingreso (abierto o cerrado).
- **Cuenta**: Identidad de una persona que permite crear o unirse a Salidas, con acceso mediante correo electronico y contrasena, Google o Facebook y un nombre o alias de perfil.
- **Participante**: Persona con cuenta incorporada a una Salida, identificada en el lobby por el nombre o alias de perfil; uno de ellos cumple el rol de anfitrion.
- **Invitacion de sala**: Codigo numerico y QR asociados a una Salida que permiten iniciar el ingreso mientras esta abierta.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: Un anfitrion crea una Salida valida y muestra su invitacion en menos de 60 segundos.
- **SC-002**: Un invitado completa el ingreso mediante QR o codigo y nombre en menos de 30 segundos con conexion disponible.
- **SC-003**: Al menos el 95% de las incorporaciones se reflejan en lista y contador de clientes conectados en un maximo de 3 segundos.
- **SC-004**: En pruebas de aceptacion, el contador coincide con la lista visible en todos los estados del lobby.
- **SC-005**: El 100% de los intentos confirmados despues del cierre son rechazados.
- **SC-006**: Al menos el 90% de usuarios de prueba crean una sala e invitan a alguien sin ayuda externa.
- **SC-007**: Una persona autenticada encuentra una salida reciente o abre Crear / Unirse desde Inicio en una interaccion.
- **SC-008**: En movil, la navegacion principal permanece visible y los tres destinos se alcanzan desde la barra inferior.
- **SC-009**: Un anfitrion comparte una invitacion con enlace directo en una interaccion mediante menu nativo o portapapeles.

## Assumptions

- Se considera participante al anfitrion y a cada invitado cuya incorporacion se confirmo. El contador no fluctua por desconexiones temporales.
- Cada participante debe tener una cuenta. Se puede acceder con correo electronico y contrasena, Google o Facebook; siempre se muestra en el lobby el nombre o alias del perfil y no se permite un nombre especifico por Salida.
- El codigo identifica una sala activa; la retencion y reutilizacion tras el cierre se decidiran posteriormente.
- La moneda usa el valor predeterminado del producto; este flujo no permite cambiarla ni convierte divisas.
- Inicio muestra solo salidas asociadas a la cuenta y actividad reciente disponible.
- Cerrar el ingreso conduce a configuracion de pesos; editar esos pesos esta fuera del alcance de esta especificacion.
- Se requiere conexion y una cuenta para crear o sincronizar la sala; tras una interrupcion, se recupera el estado mas reciente al volver a conectarse e iniciar sesion.
