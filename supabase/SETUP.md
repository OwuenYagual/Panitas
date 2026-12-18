# Instalar el esquema de Panitas desde SQL Editor

Este procedimiento corresponde al proyecto cuyo diagnóstico mostró ausentes las cuatro tablas y cinco funciones de Panitas.

1. Abrir `supabase/setup-panitas.sql` y copiar TODO el archivo.
2. En el SQL Editor del proyecto Supabase de Panitas, abrir una consulta nueva, pegarlo y ejecutar sin seleccionar solo una parte.
3. El resultado final debe mostrar `existe = true` en todas las filas de comprobación.

El archivo reúne las migraciones 001–018 en orden, añade perfiles para cuentas de Auth existentes, configura RLS/Realtime y recarga el esquema de la API. No crea cuentas de prueba ni contiene credenciales.

El setup usa una única transacción y comprueba que no haya ya tablas Panitas o un trigger de perfiles incompatible. Si falla, revisar el error antes de reintentar. No usar el setup inicial para una instalación existente: aplicar sus migraciones pendientes individualmente. Si ya se aplicó la 015, ejecutar `supabase/migrations/016_hierarchical_party_bill_weights.sql` antes de publicar el cliente actualizado. Para SPEC-004, aplicar `supabase/migrations/017_party_settlement.sql` después de la 016 y aplicar también `supabase/migrations/018_restore_party_bill_error_codes.sql` antes de publicar el cliente de liquidación. Validar con `supabase/tests/party-settlement.test.sql` en una base aislada. Las cuentas vigentes mantienen las asignaciones guardadas. La próxima edición de una cuenta recalcula su reparto con la regla jerárquica.

La aplicación manual desde SQL Editor no registra las versiones en el historial del CLI. Si luego se adopta `supabase db push`, conciliar primero ese historial con las migraciones que ya se ejecutaron; no reaplicar las migraciones registradas manualmente sobre la instalación manual.

Para regenerar el archivo después de revisar cambios de migraciones:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File supabase/scripts/build-setup.ps1
```

El setup se ejecutó en PostgreSQL 17 local con esquemas de prueba para Auth y Realtime. La publicación y la entrega de eventos en el proyecto Supabase requieren validación en ese entorno.


