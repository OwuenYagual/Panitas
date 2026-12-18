# Validation: Configurar pesos de reparto

Fecha: 2026-12-16.

## Estado de implementación

Pantalla, reglas de dominio, persistencia demo, adaptadores Supabase y migraciones implementados. El bloqueo inicial de T001 se resolvió cuando se instaló @angular/cdk 22.3.3; package.json y pnpm-lock.yaml contienen la dependencia real.

43/46 tareas completas. Permanecen abiertas T042 (ejecución real SQL/concurrencia y sincronización Supabase), T043 (matriz móvil exhaustiva) y T046 (aceptación completa, incluidas métricas con usuarios). No representan funcionalidades simuladas pendientes de programar: son validaciones cuyo entorno o muestra no está disponible en esta sesión.

## Comprobaciones previas

- check-prerequisites resolvió specs/002-configurar-pesos-reparto y sus documentos.
- requirements.md: 16 completados, 0 pendientes. Sus marcadores no se modificaron durante implementación.
- No existe .specify/extensions.yml: sin hooks previos/posteriores registrados.
- Sin repositorio Git. Ignore existente verificado; .prettierignore excluye dependencias, cache y salida. Proyecto privado: no requiere archivo de publicación npm.
- Se conservaron cuentas y datos existentes; no se desplegaron cambios ni se aplicaron migraciones a un servicio remoto.

## Implementación comprobada

- Ramas excluyentes de lobby abierto y pesos: sin roster duplicado ni invitación al cerrar.
- Fila individual con iniciales/avatar, nombre, peso y controles directos; restricciones de enteros y desbordamiento representacional.
- Pares de exactamente dos personas, peso compartido inicial 1x, etiqueta 50/50, cinta decorativa y separación con antecedentes conservados.
- CDK por fila, destinos elegibles, cancelaciones sin mutación y selección Unir/Elegir/Cancelar en la lista existente.
- Proporciones racionales BigInt; no se serializan BigInt ni se asignan importes monetarios.
- Propietario como único editor; consulta de invitados, confirmación conjunta, idempotencia y revisión optimista.
- Store demo compartido con Web Locks global para create/join/close/confirm, compatibilidad con salas antiguas y errores de corrupción sin sobrescritura.
- Snapshot Supabase mediante RPC, validación de respuesta, mapeo de errores y observación con respaldo y cleanup.
- Facade con borrador local, respuesta perdida, reconocimiento de evento propio, conflicto, orden de revisiones y recuperación de observación tras fallo inicial.

## Pruebas automatizadas

Se escribieron pruebas antes de las reglas y de los componentes correspondientes; se comprobó el fallo inicial por módulos todavía ausentes. Después se ejecutaron y corrigieron los errores de implementación y sincronización de fixtures.

Resultados finales de comandos: ver el apartado Resultado final al pie de este documento.

Las pruebas Supabase del cliente usan un transporte HTTP simulado sobre una autoridad demo, y comprueban serialización, proyección y errores del adaptador. No sustituyen la validación del SQL/RLS en PostgreSQL real.

El script supabase/tests/party-weights-concurrency.ps1 pasó el análisis sintáctico de PowerShell. Tiene fixtures por UUID de ejecución, dos conexiones concurrentes, validación de revisión/idempotencia y limpieza delimitada por UUID, propietario, nombre y correos de esa ejecución.

## Prueba real en Edge (demo)

Se abrió una pestaña nueva en http://127.0.0.1:4200 y se confirmó que runtime-config no tenía conexión Supabase. Se usaron exclusivamente identidades demo simuladas, sin OAuth ni cuentas externas.

Salida de prueba: Validación pesos 002; dos identidades demo, Invitado Google e Invitado Facebook. No se modificaron Salidas previas del usuario.

Resultados visibles observados mediante control nativo:

1. Crear Salida, incorporar al invitado y cerrar como anfitrión: desaparecen QR/invitación/roster y aparece una sola lista a 1x.
2. Aumentar el peso del anfitrión a 2x desde su fila.
3. Arrastrar su asa sobre la fila del invitado: aparece un único par compartido 1x y 50/50 con cinta, manteniendo el contador de dos personas.
4. Separar: se restauran invitado 1x y anfitrión 2x, en orden destino/fuente.
5. Unir mediante botones de selección en la misma lista: se obtiene el mismo tipo de par.
6. Confirmar: aparece Reparto confirmado tras guardar.
7. Recargar la página: el par de 1x y sus integrantes siguen presentes.
8. Se inspeccionó la cinta y se alcanzó Confirmar reparto mediante scroll sin que la barra inferior impidiera activarlo.

Las capturas y árboles de accesibilidad se inspeccionaron durante la sesión. No se exportaron archivos de captura ni se atribuyen pruebas de lector de pantalla o teléfono físico a estas observaciones.

El acceso de navegador DOM no estaba disponible; el control nativo de Edge sí permitió el flujo anterior. Se intentó emulación de 320×760, pero la captura del área emulada resultó recortada/escalada y no permite certificar la matriz móvil de SC-006. Se cerraron las herramientas temporales y se restauró el tamaño original de ventana.

## Validaciones externas pendientes

- No hay psql/pg_prove disponibles ni PANITAS_TEST_DB_URL configurada. No se ejecutaron 009/010, pgTAP ni el harness de dos conexiones contra PostgreSQL.
- Requiere Supabase de desarrollo: verificar autorización/RLS de columnas, inicialización/backfill, RPC, carrera join/close, dos confirmaciones y recepción Realtime/fallback <=3 segundos.
- Falta la matriz visual a 320/390 px con nombres largos, texto ampliado, safe areas y 50 participantes; no se afirma haber comprobado ausencia de overflow en todos esos casos.
- Falta prueba de extremo a extremo exclusivamente con teclado/lector de pantalla y toque físico. Los botones nativos, Escape, foco programado y alternativa sin arrastre tienen cobertura de comportamiento, y la alternativa se usó en Edge.
- No se reclutaron usuarios ni se midió la muestra de 10 anfitriones para el objetivo de 90% en menos de 60 segundos.

## Trazabilidad de criterios

| Criterio | Evidencia                                                                             | Estado                                                                   |
| -------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| SC-001   | Reglas/validación, componentes, contratos y dos personas en Edge sin duplicados.      | Verificado localmente; completar escenario remoto.                       |
| SC-002   | Controles directos y confirmación sin cambios en tests; aumento directo real en Edge. | Verificado localmente.                                                   |
| SC-003   | Fixture de seis personas disponible. Sin muestra de usuarios.                         | Pendiente.                                                               |
| SC-004   | Fracciones exactas y pesos grandes en pruebas de dominio.                             | Verificado.                                                              |
| SC-005   | Alternativa Unir/Elegir/Separar real; pruebas de acciones, Escape y destinos de drop. | Parcial; falta recorrido completo por teclado/asistencia y toque físico. |
| SC-006   | CSS responsive y reserva de barra implementados; revisión de escritorio realizada.    | Pendiente matriz móvil exhaustiva.                                       |
| SC-007   | Reapertura/observación/cleanup y contratos locales; recarga con par en Edge.          | Parcial; falta medición Supabase.                                        |
| SC-008   | Pruebas de fallo/reintento/doble envío/conflicto y revisión fuera de orden.           | Verificado en simulación; pendiente concurrencia SQL real.               |

## Constitución

Dominio puro, puertos tipados y separación de responsabilidades conservados. UI standalone con Signals y @if/@for; CDK instalado sin Material; proporciones exactas, pruebas de reglas y estética táctil con navegación inferior existente. No se añadieron gastos, liquidaciones o pantalla posterior. La implementación sigue el plan; la aprobación final de comportamiento móvil y SQL queda sujeta a las validaciones explicitadas.

Identidades demo antiguas se tratan como identificadores opacos para conservar compatibilidad; las identidades nuevas usan UUID y PostgreSQL exige UUID canónico. No se publican hashes internos ni snapshots monetarios.

## Resultado final

- `node node_modules/@angular/cli/bin/ng.js test --watch=false`: exit code 0, **16 archivos y 68 pruebas aprobados**; ejecución final 2026-12-16 22:25:55 UTC.
- `node node_modules/@angular/cli/bin/ng.js build`: exit code 0; bundle inicial 437,75 kB (transferencia estimada 110,94 kB), sin incrementar presupuestos; salida dist/panitas.
- Formatter ejecutado sobre los archivos de implementación modificados y documentación actualizada.
- Análisis sintáctico del harness PowerShell: aprobado; ejecución real pendiente.
- Marcadores en tasks.md: 43 completos, 3 pendientes, coherentes con los límites de esta validación.

## Configuración del proyecto real

Se configuraron URL y clave pública en public/runtime-config.js. No se imprimió la clave. Los intentos de lectura de /auth/v1/health y /rest/v1/ no llegaron al servicio: el entorno devolvió acceso a socket no permitido (10013) hacia el puerto 443. Por ello no se afirma que la clave haya sido aceptada por Supabase ni que las migraciones estén aplicadas.

PANITAS_TEST_DB_URL sigue ausente; psql y pg_prove no están disponibles. El CLI Supabase instalado también falla al intentar escribir su archivo de telemetría fuera del workspace, por permisos de filesystem. No se aplicaron migraciones ni se crearon datos remotos.

Se preparó supabase/tests/check-connection.ps1 para ejecutar un diagnóstico de solo lectura en una terminal con acceso de red, sin mostrar claves. El análisis sintáctico de PowerShell pasó.

## Diagnóstico ejecutado por el usuario

El usuario ejecutó check-connection.ps1 desde su terminal: /auth/v1/health respondió 200 y /rest/v1/ respondió 401, ambos alcanzables. La clave local tiene formato publishable. La documentación oficial de Supabase indica que la raíz OpenAPI /rest/v1/ solo acepta claves secretas; por tanto ese 401 es esperado en esta prueba pública y no demuestra una clave cliente inválida. Se actualizó el diagnóstico para comunicarlo y evitar sugerir una clave secreta en frontend.

Fuente: https://supabase.com/docs/guides/getting-started/api-keys

El mismo resultado del usuario confirma que PANITAS_TEST_DB_URL sigue sin configurar y psql/pg_prove no están disponibles. Las pruebas SQL reales continúan pendientes; no se solicitaron secretos en el chat.

## Alternativa sin cliente PostgreSQL local

Se preparó supabase/tests/check-schema.sql: consulta de solo lectura de pg_catalog para comprobar las cuatro tablas y cinco funciones requeridas, con sus firmas. Puede ejecutarse desde SQL Editor del proyecto sin instalar Agent Skills, psql ni pg_prove. No demuestra todavía permisos RLS o comportamiento transaccional. No contiene credenciales.

## Diagnóstico de esquema y preparación de instalación inicial

El usuario ejecutó check-schema.sql en el proyecto: las cuatro tablas y cinco funciones requeridas aparecen con existe=false. Por tanto el esquema Panitas todavía no está instalado en ese proyecto; esto no implica que auth.users esté vacío.

Se corrigió en 010 una referencia ambigua a id dentro del validador PL/pgSQL (variable local id frente a parties.id), calificando la columna como party.id. La prueba SQL de cierre existente cubre esa ruta cuando se ejecute PostgreSQL.

Se añadió 011_profile_name_backfill.sql: sincroniza nombres de metadata de proveedores y crea perfiles faltantes para usuarios Auth anteriores, preservando perfiles ya existentes. Se prepararon cinco aserciones pgTAP en profile-name-sync.test.sql. Todavía no se ejecutaron contra PostgreSQL.

Se generó supabase/setup-panitas.sql con 001–011, una única transacción exterior, comprobaciones previas que evitan sobreescribir una instalación y la consulta de verificación final. El generador supabase/scripts/build-setup.ps1 permite reproducirlo. Controles estáticos: 11 fuentes, un BEGIN y un COMMIT exteriores, referencia SQL corregida y verificación incluida. La instalación remota sigue pendiente; no se afirma haberla ejecutado.

## Esquema instalado: confirmación del usuario

El usuario compartió el resultado posterior al setup: las cuatro tablas y cinco funciones aparecen con existe=true. Las firmas de create_party, join_party, close_party, get_party_weights y confirm_party_weights coinciden con los contratos locales. Esto verifica la presencia del esquema, no todavía RLS, validación o concurrencia.

Se preparó supabase/tests/verify-panitas.sql para SQL Editor: crea fixtures con UUID aleatorios, ejercita creación/ingreso/cierre, permisos, pesos, confirmación, reintentos y revisiones, y revierte los fixtures mediante una subtransacción. Retorna una tabla PASS solo si todos los controles terminan sin error. No necesita pgTAP ni crea funciones permanentes. Ejecución pendiente de resultado del proyecto real.

El mecanismo de reversión usa la semántica documentada de EXCEPTION de PL/pgSQL (variables locales conservadas y cambios de la subtransacción revertidos): https://www.postgresql.org/docs/current/plpgsql-control-structures.html#PLPGSQL-ERROR-TRAPPING

## Validación funcional en Supabase real: resultado confirmado por el usuario

El usuario ejecutó supabase/tests/verify-panitas.sql en SQL Editor y compartió sus 22 filas, todas con resultado PASS.

Quedan verificados en PostgreSQL real: sincronización de perfiles Auth, creación de Salida con anfitrión, restricciones de fase, ingreso idempotente, cierre autorizado e idempotente, inicialización completa a 1x, prohibición de escrituras directas, protección del hash interno, rechazo de configuraciones vacías/fraccionarias/duplicadas, confirmación conjunta de pares y antecedentes, idempotencia de reintentos, rechazo de revisiones obsoletas y de reutilización de requestId, recuperación por invitados, permisos de confirmación, bloqueo de ingreso cerrado, aislamiento RLS, denegación de RPC a externos/anon y reversión completa de los fixtures.

Esta evidencia complementa las 68 pruebas locales y el build aprobado. No equivale a dos conexiones PostgreSQL simultáneas ni a una medición de entrega Realtime/fallback entre dispositivos. Esas partes de T042 siguen pendientes; T043 y T046 conservan su estado por la matriz móvil y las pruebas de aceptación que aún faltan.
