# Validación de SPEC-004 después de implementar

## Preparación

Desde la raíz usar Node compatible con el proyecto, pnpm 12.29.0, PowerShell y psql. Preparar una instancia aislada de Supabase con Auth, Realtime y pgTAP. Configurar supabaseUrl y supabaseAnonKey de prueba en public/runtime-config.js y la conexión de psql en PGHOST, PGPORT, PGUSER y PGDATABASE. Usar credenciales de prueba fuera del código. La migración y las pruebas de liquidación están en `supabase/migrations/017_party_settlement.sql` y `supabase/tests/party-settlement.test.sql`. La prueba específica de liquidación usa aserciones nativas de PostgreSQL. Las pruebas anteriores que cargan pgTAP requieren esa extensión.

~~~powershell
pnpm install --frozen-lockfile
pnpm test --watch=false
pnpm build
~~~

Esperar pruebas y compilación correctas. Incluir pruebas puras de importes 9007199254740991 + 2 = 9007199254740993 centavos, empate de un centavo por orden de ingreso, par con uno o ambos excluidos, coberturas parciales, errores de permiso y reconexión. Ejecutar los mismos contratos de gateway con demo y dobles de Supabase.

En una base vacía de prueba, validar la instalación completa con el archivo regenerado.

~~~powershell
psql -X -v ON_ERROR_STOP=1 -f supabase/setup-panitas.sql
~~~

En otra base de prueba con 001–016 y datos existentes, aplicar las migraciones nuevas en orden.

~~~powershell
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/017_party_settlement.sql
psql -X -v ON_ERROR_STOP=1 -f supabase/migrations/018_restore_party_bill_error_codes.sql
~~~

En ambas, comprobar esquema, permisos y regresiones. Revisar que todas las filas de esquema sean verdaderas y que pgTAP complete el plan sin líneas «not ok». El ensayo de concurrencia usa dos conexiones con las mismas variables de entorno. También admite `-Psql` con la ruta de psql cuando no esté en PATH.

~~~powershell
psql -X -v ON_ERROR_STOP=1 -f supabase/tests/check-schema.sql
Get-ChildItem supabase/tests/*.test.sql | ForEach-Object {
  psql -X -v ON_ERROR_STOP=1 -f $_.FullName
  if ($LASTEXITCODE) { throw $_.Name }
}
powershell -NoProfile -ExecutionPolicy Bypass -File supabase/tests/party-settlement-concurrency.ps1
pnpm start
~~~

## Recorrido reproducible

Usar tres sesiones de navegador separadas para anfitrión, Ana y Luis y una cuarta ajena. Abrir la URL de desarrollo indicada por Angular. Repetir la preparación para cada ensayo que requiera estado inicial. Consultar [modelo](data-model.md), [RPC](contracts/rpc.md) e [interfaz](contracts/ui.md).

1. Crear una Salida USD, incorporar a Ana y Luis, cerrar ingreso, asignar al anfitrión 1 y al par peso 2 con pesos internos 1 y 2. Registrar $10.01 para todos y $3.00 sin Luis. Verificar $4.34, $4.22 y $4.45, gasto $13.01 y por cobrar $8.67.
2. Ana pulsa «Ya pagué». Verificar que aún se deben $4.22. Confirmar desde el anfitrión, recargar y verificar $4.45 por cobrar. Revertir y recuperar $8.67. Probar también devolución directa del aviso.
3. Luis ofrece cubrir a Ana. Antes de aceptar, comprobar saldos intactos. Tras aceptar, verificar Ana cubierta y Luis con $8.67. Repetir por separado con rechazo y cancelación. Confirmar avisos de cada transición en máximo tres segundos y recuperar pendientes tras desconexión.
4. El anfitrión ofrece cubrir al par. Ana acepta y nada se transfiere. Luis acepta y queda cero por cobrar. En ensayos independientes Luis cubre la segunda cuenta con aprobación del anfitrión y debe $7.45, o cubre toda la Salida y debe $13.01.
5. Con Ana cubierta por Luis, cambiar la segunda cuenta a $6.00. Verificar advertencia, cancelar y después guardar. Solo la primera cuota de Ana sigue cubierta. Ana debe $4.00, Luis $6.67 y el anfitrión asume $5.34. Repetir con pago previo y verificar reinicio e historial. Eliminar una cuenta y comprobar conservación de las demás.
6. En SQL competir por la misma cuota, repetir un comando y enfrentar una edición al cierre. Verificar una sola transferencia válida, cero duplicados y rechazo de cambios tardíos. Probar lectura ajena, aviso de otro usuario, autoaprobación y escrituras directas como authenticated. Ninguna debe tener efecto.
7. Cancelar y luego confirmar cierre con pagos y ofertas pendientes. Verificar caducidad, historial único en ambas vistas, bloqueo incluso desde pestañas antiguas y nombres congelados al editar el perfil. Repetir con lobby vacío de cuentas y total cero.
8. Comparar texto compartido, copiado y seleccionable en contexto seguro. Cancelar el menú y comprobar que el portapapeles no cambia. Verificar contenido provisional y final sin credenciales.
9. A 320 y 390 px comprobar cada acción con teclado y toque, sin recortes bajo la barra ni desplazamiento horizontal. Registrar tiempos de actualización y aplicar la prueba de cinco personas de SC-005. Documentar los resultados reales por criterio.

## Evidencia local del 17 de diciembre de 2026

- **SC-001** · 124 pruebas Angular aprobaron en 27 archivos. La prueba nativa de PostgreSQL conservó los centavos en reparto, exclusiones, pagos, coberturas y cambios de cuenta. Se comprobó instalación limpia con 34 verificaciones de esquema y actualización desde 016 con una cuenta existente de 1.001 centavos.
- **SC-002** · PostgreSQL verificó los cuatro alcances, rechazo, cancelación y ausencia de transferencias con aprobación parcial. Con dos conexiones simultáneas se registró una sola transferencia y la escritura perdedora recibió un conflicto de versión.
- **SC-003** · El contrato del cliente verificó suscripción, señales de cambio, reconexión y limpieza de canales con un doble de Supabase. Queda pendiente medir el límite de tres segundos con un servidor Supabase Realtime.
- **SC-004** · PostgreSQL verificó permisos, vista previa sin escritura, repetición y cierre frente a edición concurrente. Las pruebas Angular verificaron historial en Inicio y Perfil, detalle de solo lectura y formato del resumen.
- **SC-005** · Los controles y las tres salidas para compartir se probaron con componentes y dobles de navegador. Quedan pendientes la revisión visual y táctil a 320 y 390 px y la prueba con cinco personas. Edge no completó la sesión de automatización local.
- El build de producción terminó con una advertencia de tamaño inicial de 511,13 kB frente a un presupuesto de 500 kB. Se usaron las dependencias instaladas porque el almacén de pnpm denegó la renovación del lock local. Las pruebas SQL nativas y la regresión de participantes pasaron. La suite SQL histórica que depende de pgTAP requiere una instancia con esa extensión.

## Segunda ejecución local del 17 de diciembre

Con las dependencias existentes pasaron 126 pruebas Angular en 27 archivos. El build de producción terminó con 511,56 kB iniciales frente al presupuesto de 500 kB. La instalación congelada con pnpm quedó pendiente por acceso denegado al archivo all-stores.lock, también desde un directorio de trabajo temporal.

En PostgreSQL 17 se repitieron check-schema.sql (34 filas), party-settlement.test.sql y party-bill-participants.test.sql en las bases locales ya preparadas panitas_clean_v3 y panitas_upgrade. Ambas pruebas nativas terminaron correctamente en ambas bases. El ensayo de dos conexiones en panitas_clean_v3 confirmó una transferencia en la carrera de ofertas y una escritura en la carrera de cierre. Esta ejecución reutilizó las bases del ensayo anterior. La instalación local de PostgreSQL carece de pgTAP. Edge no abrió el puerto de automatización. La revisión de foco, toque y solapamientos a 320 y 390 px sigue pendiente.

## Preparar el ensayo con Supabase

1. Elegir un proyecto de desarrollo desechable. Para ensayar las dos rutas de instalación usar dos entornos independientes. En uno vacío ejecutar el setup completo. En el otro, con 001–016 y una cuenta de prueba con asignaciones guardadas, anotar sus importes, aplicar 017 y 018 y comparar los importes resultantes.
2. En la opción Connect del proyecto copiar host, puerto, usuario y base de la conexión directa o del pooler en modo sesión a PGHOST, PGPORT, PGUSER y PGDATABASE. Usar SSL y configurar la contraseña de base de datos en el archivo de contraseñas de psql para que las dos conexiones del ensayo puedan autenticarse. Confirmar el destino con psql -X -c "select current_database(), current_user". En Windows añadir la carpeta bin de PostgreSQL al PATH de esta terminal.
3. Habilitar pgTAP en el esquema extensions y verificar que la sesión de pruebas resuelve sus funciones (select to_regprocedure('plan(integer)')). Si devuelve NULL tras instalar pgTAP, incluir public y extensions en el search_path de la sesión de pruebas. Ejecutar los comandos SQL de Preparación arriba en cada entorno. Revisar las 34 filas del esquema, el plan completo de cada prueba pgTAP y la salida PASS de concurrencia. Un código de salida cero de psql por sí solo no detecta aserciones TAP fallidas.
4. En public/runtime-config.js usar la URL y la clave pública de cliente del mismo proyecto. Habilitar el acceso por correo en Auth y preparar cuatro cuentas de prueba con acceso confirmado. Arrancar Angular con pnpm start y abrir cuatro perfiles de navegador independientes.
5. Verificar que la publicación supabase_realtime incluye party_settlement_state y party_settlement_notices. Ejecutar el recorrido numerado anterior con anfitrión, Ana, Luis y una cuenta ajena. Medir desde cada cambio hasta que se ve en las sesiones destinatarias, anotar la latencia máxima y verificar saldos y avisos al reconectar. Registrar también la fecha, la ruta de migración y cualquier diferencia observada.
6. Completar la revisión móvil en ambos anchos y registrar por participante el resultado y el tiempo de SC-005. Se requieren al menos cuatro éxitos entre cinco personas sin ayuda.

## Validación de staging del 17 de diciembre de 2026

- Migraciones 001-018 registradas en staging. Las 34 comprobaciones de esquema, las 22 de verificación integral, las 44 aserciones pgTAP, las dos suites SQL nativas y las carreras simultáneas de ofertas y cierre aprobaron. La actualización de producción desde 014 conservó todos los registros de las nueve tablas existentes y los saldos de ambas Salidas.
- Angular: 126 pruebas en 27 archivos aprobadas después de la corrección CSS. Build correcto con 511,56 kB iniciales (advertencia frente al presupuesto de 500 kB). `pnpm install --frozen-lockfile` sigue bloqueado por acceso denegado a all-stores.lock; se usaron las dependencias instaladas.
- SC-001 y SC-002: desde Edge se autenticaron cuatro cuentas independientes en staging y se ejecutaron RPC reales. Se verificaron importes iniciales de 434, 422 y 445 centavos, saldo de 867, confirmación y devolución de pago, ofertas en cuatro alcances, rechazo, cancelación, aprobación parcial, cobertura aceptada y vista previa y edición con conservación de cuotas vigentes. Las aprobaciones completas de los cuatro alcances se verificaron en SQL.
- SC-003: 44 comprobaciones de actualización por Realtime desde el comando hasta evento y relectura (máximo 1.285 ms). Diez comprobaciones de avisos por destinatario (máximo 1.099 ms). Tras quitar y recrear el canal de Ana se recuperó el detalle completo. La cuenta ajena no recibió eventos ni pudo leer la liquidación. La interfaz Angular real recibió actualizaciones y mostró el resultado final. La medición cuantitativa se realizó sobre eventos y relecturas del cliente SQL/Realtime, no sobre el tiempo de pintura de cada sesión de Angular.
- SC-004: cierre real contra staging, rechazo de escritura tardía y lectura ajena bloqueada. Historial y resumen cuentan con pruebas Angular aprobadas. El recorrido manual completo de compartir, copiar y ambos historiales en sesiones separadas sigue pendiente.
- SC-005: la primera comprobación detectó desbordamiento a 320 px al abrir el selector de cobertura con nombres largos. Se ajustó la cuadrícula y el ancho de los selectores en party-settlement.component.scss. Se repitió con el build corregido, en iframe real de Edge a 320 y 390 px: 11 controles habilitados de anfitrión y 9 de invitada por ancho, todos enfocables y alcanzables por hit-test, sin desplazamiento horizontal ni recorte por la navegación inferior. La emulación de tamaño no verifica toque físico. Pendientes prueba de toque real y cinco personas sin ayuda.
- Se eliminaron las cuatro cuentas y tres Salidas temporales de staging y se comprobó que no quedaban esos registros. Las pruebas de escritura se realizaron en staging.

### Registro de usabilidad pendiente (SC-005)

Cada persona debe identificar quién debe pagar, quién pagó, quién cubrió a quién y compartir o copiar el resumen sin ayuda en menos de 60 segundos. Registrar resultados observados.

| Persona | Ancho/dispositivo | Tiempo (s) | Sin ayuda | Resultado |
| --- | --- | --- | --- | --- |
| 1 | | | | Pendiente |
| 2 | | | | Pendiente |
| 3 | | | | Pendiente |
| 4 | | | | Pendiente |
| 5 | | | | Pendiente |

### Acuerdo de validación y publicación

El usuario ejecutará personalmente la validación táctil en dispositivos físicos y la prueba de cinco personas, y compartirá los resultados. La publicación del frontend queda aplazada por su indicación. El build local corregido ya se verificó con configuración de producción y clave pública de Supabase.

- El usuario ejecutó `pnpm.cmd install --frozen-lockfile` con pnpm 12.29.0 y código de salida 0. El lockfile pasó las políticas de suministro y no varió su SHA-256. Posteriormente pasaron 126/126 pruebas Angular en 27 archivos y el build (511,56 kB, advertencia de presupuesto). T001 completada.
