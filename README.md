# Panitas

Aplicación Angular para crear salidas grupales, invitar con QR/código y configurar el reparto.

## Desarrollo local

Usa Node y pnpm compatibles con package.json. Ejecuta `pnpm install`, luego `pnpm start` y abre la URL indicada. `pnpm test --watch=false` ejecuta las pruebas unitarias; `pnpm build` valida el bundle de producción.

Sin backend configurado funciona en **modo demo local**. Cuentas, salas y repartos confirmados se guardan en este navegador; las pestañas del mismo origen reciben cambios. Google/Facebook son identidades simuladas, no autenticación con esos proveedores. Las escrituras demo requieren Web Locks y localStorage en HTTPS o localhost. No sincroniza entre dispositivos.

## Configurar un reparto

1. Crear la Salida e incorporar a los participantes antes de cerrar el ingreso.
2. Cerrar ingreso como anfitrión. Configurar pesos reemplaza el roster del lobby por una única lista, inicialmente a 1x por persona.
3. Ajustar con −/+. Arrastrar el asa de una fila sobre otra crea un par; también se puede usar Unir y Elegir sin arrastre.
4. El par empieza con 1x compartido al 50/50. Separar recupera los pesos individuales anteriores, incluso si se ajustó el peso compartido.
5. Confirmar reparto guarda el conjunto. Los invitados consultan el resultado confirmado; reabrir recupera pesos y pares. Ante cambios de otra sesión, Cargar reparto recupera el estado vigente.

Los borradores permanecen solo mientras la pantalla está abierta. Esta fase no crea gastos ni calcula importes monetarios.

## Supabase

Copiar `public/runtime-config.example.js` a `public/runtime-config.js` y configurar supabaseUrl y supabaseAnonKey públicas. Aplicar las migraciones 001–011 de `supabase/migrations/` en orden en el entorno correspondiente. La clave service_role no debe estar en el cliente.

Para pesos, 009 crea la tabla y permisos; 010 añade lectura/confirmación, inicialización atómica al cerrar y backfill de Salidas cerradas anteriores. Realtime debe publicar party_weight_configurations, además de las tablas del lobby. La confirmación se autoriza en backend, guarda el agregado completo y detecta revisiones obsoletas y reintentos.

Para un proyecto sin tablas Panitas, [supabase/setup-panitas.sql](supabase/setup-panitas.sql) reúne la instalación inicial para SQL Editor; véase [SETUP.md](supabase/SETUP.md). La migración 011 sincroniza nombres de proveedores y crea perfiles para cuentas de Auth existentes sin reemplazar alias ya guardados.

Las migraciones y pruebas SQL están preparadas; su ejecución necesita un Supabase de desarrollo. La guía de validación explica cómo ejecutar pgTAP y el harness concurrente sin usar datos de producción.

## Flujos

- `/`: Login, Inicio y creación/ingreso de Salidas.
- `/join/:roomCode`: ingreso con cuenta mientras el lobby esté abierto.
- `/party/:partyId`: lobby abierto o configuración de pesos según la fase.

Validación y límites comprobados: [validation.md](specs/002-configurar-pesos-reparto/validation.md). Procedimiento completo: [quickstart.md](specs/002-configurar-pesos-reparto/quickstart.md).

