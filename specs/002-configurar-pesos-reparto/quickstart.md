# Quickstart: validar configuración de pesos

Los componentes, adaptadores, migraciones y pruebas ya están implementados. Esta guía describe la validación reproducible; los resultados ejecutados y pendientes se registran en validation.md.

## Prerrequisitos

- Node.js y pnpm compatibles con package.json y pnpm-lock.yaml del proyecto.
- Navegador moderno, localhost o HTTPS; modo demo necesita navigator.locks y localStorage para escrituras seguras entre pestañas.
- Para pruebas reales: proyecto Supabase de desarrollo desechable con Auth y Realtime; usuarios anfitrión, invitados y una cuenta externa. No usar datos de producción.
- Para pruebas SQL: psql y pg_prove/pgTAP disponibles contra ese entorno; PANITAS_TEST_DB_URL configurada localmente. No colocar credenciales en los artefactos ni el cliente.

## Preparación

Desde `C:\dev\Panitas`:

```powershell
pnpm install
pnpm test --watch=false
pnpm build
pnpm start
```

@angular/cdk 22.3.3 está instalado y fijado en el lockfile. Abrir la URL que muestra Angular.

**Demo**: dejar vacías las credenciales públicas en public/runtime-config.js. Solo sincroniza pestañas del mismo origen/navegador. Crear cuentas de prueba, iniciar sesión como anfitrión y crear una Salida. Añadir invitados antes de cerrar. Las cuentas demo usan la sesión del navegador: preparar participantes secuencialmente y volver al anfitrión; no asumir cuentas diferentes simultáneas por pestaña si el adaptador de autenticación comparte sesión.

**Supabase**: aplicar las migraciones 001–011 en orden en el entorno de pruebas. En un proyecto sin tablas Panitas puede ejecutarse supabase/setup-panitas.sql completo desde SQL Editor (supabase/SETUP.md). Configurar public/runtime-config.js a partir del example con supabaseUrl/supabaseAnonKey públicas. Verificar publicación Realtime y RLS de party_weight_configurations. Usar perfiles de navegador separados para anfitrión e invitados; una segunda sesión del anfitrión sirve para conflictos.

Si se dispone de psql y un Supabase de prueba ya preparado, las migraciones nuevas pueden aplicarse así:

```powershell
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/009_party_weight_configurations.sql
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/010_party_weights_functions.sql
psql "$env:PANITAS_TEST_DB_URL" -v ON_ERROR_STOP=1 -f supabase/migrations/011_profile_name_backfill.sql
pg_prove --dbname "$env:PANITAS_TEST_DB_URL" supabase/tests/party-weights.test.sql
powershell -NoProfile -ExecutionPolicy Bypass -File supabase/tests/party-weights-concurrency.ps1
```

Los archivos ya existen. El archivo SQL debe usar fixtures aislados y rollback, siguiendo las pruebas existentes. La carrera entre dos conexiones se verifica con sesiones concurrentes reales o con un harness de integración, además de pruebas secuenciales de revisión.

## Validación automatizada

1. `pnpm test --watch=false`: reglas de peso, conjunto exacto, unión/separación, racionales y casos inválidos; facade con pérdida de respuesta, evento propio, conflictos y respuestas fuera de orden; componentes con controles, lista única y permisos; adaptadores con la misma suite de contrato.
2. Probar con coordinador determinista dos escritores demo a la misma revisión: uno confirma y el otro recibe VERSION_CONFLICT. Repetir con escrituras de otra Salida para detectar pérdida del documento compartido.
3. SQL/pgTAP: miembro puede leer, externo no; invitado no puede confirmar; REST directo no escribe; RPC exige fase, conjunto exacto y pesos válidos; mismo request devuelve misma revisión; distinto request/revisión vieja falla.
4. Carrera en backend con dos sesiones y expectedRevision idéntico: una confirmación incrementa revisión y la otra falla sin cambios. Ingreso/cierre simultáneos dejan el conjunto correcto según quién obtenga primero el bloqueo.
5. `pnpm build`: tipos estrictos, templates y presupuestos de bundle/estilos existentes. No aumentar presupuestos para ocultar una regresión sin evaluar su causa.

## Escenarios de aceptación en navegador

| Escenario       | Acción                                                                             | Resultado esperado                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Lista inicial   | Cerrar ingreso con tres personas.                                                  | Una sola lista; cada cuenta una vez, avatar/iniciales, nombre, 1x y +/- en fila. Sin invitación ni roster previo.      |
| Ajustar         | Aumentar una persona y disminuirla. Intentar disminuir en 1x.                      | 1x -> 2x -> 1x; mínimo deshabilitado; ninguna otra fila cambia.                                                        |
| Formar par      | Arrastrar A sobre B.                                                               | Destino visible durante gesto; par en posición de B, nombres/avatares, cinta, «Peso grupo» 1x y «Reparto interno» editable. C queda individual.    |
| Cancelar        | Arrastrar fuera, sobre sí mismo o sobre par.                                       | Nada cambia; no reordena, elimina ni duplica.                                                                          |
| Recuperar pesos | A=2x, B=3x; unir, cambiar peso compartido y separar.                               | A recupera 2x, B recupera 3x; aparecen contiguos destino primero.                                                      |
| Alternativa     | Con teclado o toque, Unir, elegir destino, Separar; repetir y cancelar con Escape. | Mismo resultado que arrastre; cancelar no muta. Foco recuperable y cambios anunciados.                                 |
| Proporciones    | Par 1x y C=1x; luego C=2x.                                                         | 1/4,1/4,1/2 y después 1/6,1/6,2/3 en cálculo de dominio; sin convertir a importes.                                     |
| Confirmar       | Confirmar reparto y volver a abrir.                                                | Éxito tras guardado; pesos, pares y antecedentes intactos. Partes iguales también se confirman sin cambios.            |
| Solo consulta   | Abrir como invitado y confirmar cambios desde anfitrión.                           | Invitado sin edición; actualización visible <=3 s conectado.                                                           |
| Doble envío     | Pulsar confirmar repetidamente o perder respuesta tras commit y reintentar.        | Un solo incremento de revisión; bloqueo durante envío; mismo requestId para reintento idéntico.                        |
| Fallo de red    | Interrumpir conexión al enviar.                                                    | Sin éxito falso; borrador conservado en la vista y reintento disponible.                                               |
| Conflicto       | Editar en dos sesiones del anfitrión, confirmar en una y enviar la otra.           | Conflicto sin sobrescritura ni pérdida silenciosa del borrador; Cargar reparto recupera el vigente.                    |
| Eventos viejos  | Entregar una lectura anterior tras otra más reciente.                              | No retrocede la revisión ni se modifica el draft con información vieja.                                                |
| Cierre          | Intentar ingreso con código/QR tras cierre, desconectar una persona.               | Rechaza incorporación; desconectado sigue incluido.                                                                    |
| Móvil           | Repetir a 320 y 390 px, texto ampliado y nombres largos.                           | Sin scroll horizontal; identidad legible; controles y confirmación no tapados por barra inferior ni safe areas.        |
| Lista larga     | Cargar fixture con 50 cuentas y recorrer hasta el final.                           | Confirmar alcanzable; autoscroll/gestos no ocultan controles, sin lista duplicada.                                     |
| Carga inválida  | Simular snapshot vacío, incompleto, duplicado o JSON corrupto.                     | Error recuperable; confirmar bloqueado; no reinicia ni sobrescribe datos.                                              |
| Datos antiguos  | Abrir Salida cerrada anterior sin configuración.                                   | Backfill/inicialización produce singles 1x y revisión 0 sin marcar confirmada; no reinicia configuraciones existentes. |

## Evidencia que debe registrarse

- Resultados de pruebas unitarias, SQL y build; indicar expresamente cualquier comprobación no ejecutada.
- Capturas a 320/390 px con fila, par y botón final visibles; registrar la revisión visual de cinta, bordes, sombras y densidad.
- Medición desde confirmación hasta vista del invitado en modo real con conexión normal, Realtime y fallback.
- Prueba con usuarios: al menos 10 anfitriones, seis participantes por fixture, ajustar un peso, unir y confirmar; >=90% termina en <60 s sin ayuda. Si no se ejecuta esta prueba, SC-003 queda sin verificar aunque pasen las pruebas automáticas.
- Demo: verificar dos pestañas realmente simultáneas y que crear/unir/cerrar otra Salida no elimina una confirmación guardada.

Referencias: [contratos](./contracts/party-weights.md), [modelo](./data-model.md), [criterios SC-001 a SC-008](./spec.md).

Cambia el peso interno de una persona del par. El control «Peso grupo» y el peso de los demás bloques conservan sus valores. Confirma y reabre la Salida para comprobar que ambos pesos internos persisten.
