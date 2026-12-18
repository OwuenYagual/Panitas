# Quickstart: validar cuentas de una Salida

Guía de validación para la implementación futura; este plan no ejecuta ni entrega código de la función.

## Prerrequisitos

- Node.js y pnpm compatibles con package.json/pnpm-lock.yaml.
- Navegador moderno en localhost o HTTPS; demo necesita localStorage y Web Locks.
- Para backend: proyecto Supabase de prueba con Auth/Realtime y perfiles de anfitrión, dos invitados y usuario ajeno. No usar datos de producción.
- Para SQL: psql y pgTAP/pg_prove contra una base de prueba mediante PANITAS_TEST_DB_URL. No guardar claves en archivos del repositorio.

## Preparación y comandos

Desde la raíz del proyecto:

```powershell
pnpm install
pnpm test --watch=false
pnpm build
pnpm start
```

Demo: dejar vacías las credenciales de public/runtime-config.js; crear Salida, incorporar tres personas, formar un par y confirmar pesos. El demo sincroniza pestañas del mismo navegador/origen, no dispositivos distintos.

Supabase: aplica las migraciones 001–016 en una instalación nueva. Si ya se aplicó la 015, aplica únicamente la 016 antes de publicar el cliente actualizado. Usa perfiles de navegador separados por cuenta en un entorno de prueba.

```powershell
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/012_party_bills_tables.sql
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/013_party_bills_functions.sql
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/014_freeze_party_weights_after_bills.sql
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/015_party_bill_participants.sql
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/016_hierarchical_party_bill_weights.sql
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/party-bill-participants.test.sql
pg_prove --dbname "$env:PANITAS_TEST_DB_URL" supabase/tests/party-bills.test.sql
```

## Pruebas automatizadas

1. Dominio: parseo de decimales, porcentaje 0/100 y empate half-up, monto fijo, exceso de precisión/rango, reparto de 0,01, 0,03 con par y 10,00 entre tres, orden de desempate, suma de balances.
2. Gateway demo y Supabase: mismo contrato de snapshot, edición, eliminación, idempotencia y conflicto. Dos escritores con expectedRevision igual: uno confirma; el otro recibe VERSION_CONFLICT.
3. SQL/RLS: miembro lee cuentas y asignaciones; ajeno no; invitado no muta; avisos de otro destinatario no se leen ni marcan; REST directo no escribe; crear/editar/eliminar escriben cuenta, partes, state y avisos en una transacción.
4. Concurrencia: reintentar requestId después de otra cuenta no duplica ni revierte; operaciones paralelas producen revisiones únicas; confirmar pesos después de una cuenta se rechaza.
5. Build: tipos estrictos y templates; no aumentar presupuestos para ocultar estilos excesivos.

## Escenarios en navegador

| Escenario | Acción | Resultado |
| --- | --- | --- |
| Entrada | Abrir Salida antes y después de confirmar pesos. | Antes muestra pesos; después historial/balance y Agregar cuenta al anfitrión. |
| Agregar | Guardar Restaurante 10,00 con propina 10%. | Total 11,00; ticket y detalle con partes que suman 11,00. |
| Centavos | Tres personas iguales, cuenta 10,00; luego par 1x+single 1x con cuenta 0,03. | 3,34/3,33/3,33 y reparto 0,01/0,01/0,01 según orden estable. |
| Acumulado | Crear dos cuentas y abrir vista de invitado. | Suma individual por cuenta igual al balance; suma de balances igual a total de cuentas. |
| Editar | Cambiar monto/cargo desde anfitrión. | Se sustituyen partes y balances; un aviso nuevo por persona. |
| Eliminar | Confirmar eliminación. | Cuenta deja de figurar y contar; aviso de retirada y nuevo acumulado. |
| Notificaciones | Abrir dos sesiones; crear/editar/eliminar. | Toast/banner y badge dentro de 3 s conectado; al consultar avisos, badge disminuye. |
| Recuperación | Desconectar/reabrir invitado. | Estado y badge pendientes vigentes; no repite toasts históricos. |
| Seguridad | Usar invitado y usuario ajeno; intentar mutación directa. | Solo anfitrión muta; ajeno no lee; avisos privados. |
| Conflicto | Editar misma Salida desde dos sesiones de anfitrión. | Estado viejo no sobrescribe; recargar y reintentar. |
| Móvil | Repetir formulario, detalle, tickets y avisos a 320/390 px con texto ampliado. | Sin scroll horizontal ni solapamiento de Guardar/Eliminar con barra inferior. |

## Evidencia requerida

Resultados de pruebas, SQL y build; capturas a 320/390 px; latencia desde commit hasta vista del invitado; prueba de uso con al menos diez anfitriones y seis participantes para SC-003. Indicar cualquier comprobación no ejecutada. Referencias: [contrato](./contracts/party-bills.md), [modelo](./data-model.md), [criterios](./spec.md).


## Producción y rollback

Validar únicamente tras desplegar una versión compatible del cliente y aplicar las migraciones 012–014. Mantener una Salida de validación controlada y cuentas de prueba claramente identificadas; confirmar el flujo de alta, edición, borrado, permisos, avisos y reconexión. La métrica de aceptación es que los balances cuadran al centavo y los avisos llegan en menos de 3 s con conexión disponible.

**Rollback de aplicación**: volver a la versión anterior del frontend. Las migraciones son compatibles con esa versión y las tablas de cuentas permanecen intactas; no borrar datos de cuentas ni desgloses automáticamente.

**Rollback de base de datos**: las migraciones nuevas envuelven cada cambio en transacciones. Si una migración falla antes del commit, PostgreSQL revierte esa migración. Si las migraciones ya se confirmaron y existen datos de cuentas, no ejecutar DROP ni restaurar un backup anterior que pierda actividad posterior; detener escrituras mediante rollback de aplicación y preparar una migración correctiva que preserve los datos. Solo eliminar las tablas 012+ en una ventana controlada si se confirma que no hay cuentas reales y existe respaldo verificado.

Registrar versión desplegada, migraciones aplicadas, hora de inicio/fin, resultados de validación y decisión de rollback en el registro operativo del despliegue. No ejecutar esta guía sobre producción sin el procedimiento de cambio del equipo.

## Resultados locales de T046

16 de diciembre de 2026, hora de Ecuador. Pasaron las 92 pruebas de 19 archivos con `pnpm.cmd test --watch=false` y la compilación con `pnpm.cmd build`.

- Dominio y adaptadores cubren límites, centavos, desempates, acumulados, edición, eliminación, privacidad y concurrencia. La demo ahora reconoce un requestId repetido antes de comprobar la revisión. Las pruebas RPC de Supabase usan respuestas simuladas.
- Tras compilar, ejecutar `node scripts/bills-acceptance.mjs` con Edge, puerto 4201 libre y, si hace falta, EDGE_PATH. El script arranca un servidor local sin credenciales y un perfil temporal. Usa dos pestañas con almacenamiento compartido y simula la sesión del invitado en la segunda. En el entorno restringido de esta ejecución Edge necesitó desactivar su sandbox con el perfil aislado y la resolución externa bloqueada. El script conserva la protección por defecto.
- Se confirmaron pesos de tres personas y se guardó Restaurante con 10,00 y 10 % de propina. El detalle mostró 3,67 + 3,67 + 3,66. Al editar a 12,00 sin cargo, el invitado vio 4,00. Al eliminar quedó 0,00. Tras recargar se conservaron tres avisos sin repetir el mensaje emergente. Consultarlos redujo el indicador a cero.
- Texto al 120 %. Se corrigió el desbordamiento de nombres largos. No hubo desplazamiento horizontal en las capturas y Guardar y Eliminar quedaron accesibles. Tiempos en milisegundos desde el clic hasta observar total, indicador y mensaje en la pestaña invitada. Incluyen el sondeo del script.

| Ancho | Alta | Edición | Eliminación | Capturas |
| --- | ---: | ---: | ---: | --- |
| 320 px | 341 | 149 | 836 | [Formulario](mobile/320-form.png) · [Detalle](mobile/320-ticket.png) · [Avisos](mobile/320-notices.png) |
| 390 px | 151 | 791 | 893 | [Formulario](mobile/390-form.png) · [Detalle](mobile/390-ticket.png) · [Avisos](mobile/390-notices.png) |

La prueba de escritores simultáneos usa el adaptador demo. Los casos de un centavo, pares y acumulación se verificaron en pruebas automatizadas. Quedan pendientes la concurrencia SQL y la latencia real con usuarios de Supabase, la validación en producción y el estudio SC-003. No se configuró PANITAS_TEST_DB_URL. El [registro anterior](validation.md) recoge las 11 aserciones SQL aprobadas.

### Reparto jerárquico y selección individual

1. Confirma a Carlos con 1x y a Owen y Milu como grupo con peso 2x. Crea una cuenta de 90,00. Verifica por separado las proporciones internas 1:1, 2:1 y 10:5. Carlos paga 30,00 siempre. El grupo reparte 30,00 y 30,00 en el primer caso, y 40,00 y 20,00 en los otros dos.
2. Edita la cuenta y excluye a Milu. Carlos conserva 30,00 y Owen recibe los 60,00 del grupo. Milu recibe un aviso de 0,00.
3. Excluye también a Owen. El grupo deja de contar y Carlos paga 90,00. Reabre el formulario y comprueba que se conserva la selección activa.
