# Validation record: SPEC-003

Fecha: 2026-12-17

## Validación local

- pnpm.cmd exec ng build: PASS.
- pnpm.cmd test --watch=false: PASS, 19 archivos y 92 pruebas.
- supabase/setup-panitas.sql regenerado desde las migraciones 001–014.

## Producción

**Migraciones y SQL de seguridad: PASS. Smoke test de la interfaz: pendiente.**

El usuario aplicó las migraciones 012–014 desde Supabase SQL Editor. check-schema.sql muestra todas las tablas y funciones de la lista como existentes. party-bills.test.sql pasó 11/11 aserciones con rol authenticated y terminó con ROLLBACK: alta atómica, propina, suma exacta, privacidad de avisos, bloqueo de pesos, rechazo de escritura directa y acceso externo denegado.

El script usa SET LOCAL ROLE authenticated y claims por usuario; por ello las comprobaciones de RLS sí se ejecutan aunque la consulta se lance desde SQL Editor. La aserción de avisos confirma que cada participante solo lee su propio aviso.

## Pendiente

Validar desde la aplicación con una Salida de prueba controlada: crear una cuenta, corregirla, eliminarla, comprobar importes y avisos en dos sesiones, y revisar el diseño a 320 y 390 px. Si falla el cliente después de una escritura de prueba, revertir la aplicación y conservar el esquema/datos para una migración correctiva; no ejecutar DROP ni restaurar un backup anterior automáticamente.

T046 se completó en demo con dos pestañas y perfiles simulados. Ver [resultados y capturas](./quickstart.md#resultados-locales-de-t046). La comprobación en producción sigue pendiente.

## Participantes por cuenta

- Pasaron 99 pruebas de Angular y la compilación de producción.
- PostgreSQL 17 local ejecutó las migraciones 001–015 por separado y el setup consolidado en dos bases de prueba. Pasaron las aserciones de `party-bill-participants.test.sql` como rol authenticated en ambas bases.
- Los casos de selección vacía, repetida o ajena a la Salida fueron rechazados. Se verificaron el reparto de 10,01 con un par parcial, la edición desde un cliente anterior, la restauración del par 50/50 y los destinatarios de los avisos.
- La demo en Edge pasó a 320 y 390 px con texto al 120 %. Se comprobó el interruptor, el bloqueo al desmarcar a todos, la etiqueta del ticket, la selección al reabrir y el aviso de 0,00 al retirar a una persona.
- La migración 015 queda pendiente en el proyecto Supabase desplegado. La entrega por canales Realtime de ese proyecto se valida después de aplicarla.

## Reparto jerárquico

- Pasaron 104 pruebas de Angular y la compilación de producción.
- Edge a 320 y 390 px con texto al 120 % mostró los controles separados, con objetivos táctiles de al menos 44 px y sin solapamientos ni desbordamiento. La cuenta de 90,00 dio partes de 30,00, 40,00 y 20,00.
- PostgreSQL 17 verificó la RPC con las proporciones 1:1, 2:1 y 10:5, y con exclusiones parciales y totales del grupo. La migración 016 se comprobó localmente. Falta aplicarla al Supabase desplegado.
