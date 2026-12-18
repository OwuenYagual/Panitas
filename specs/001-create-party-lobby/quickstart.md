# Quickstart: validar Crear Salida y lobby

## Prerrequisitos

- Node.js y pnpm compatibles con las versiones fijadas en `package.json` y `pnpm-lock.yaml`.
- Para el backend real: proyecto Supabase con Auth, PostgreSQL y Realtime habilitados, más OAuth configurado para Google y Facebook.
- Para modo demo: no se requieren credenciales; cuentas y salas viven solo en este navegador.

## Preparar y ejecutar

1. Instalar dependencias en la raíz con `pnpm install`.
2. Para backend real, aplicar migraciones con Supabase CLI desde `supabase/migrations/`.
3. Copiar `public/runtime-config.example.js` a `public/runtime-config.js`; rellenar `supabaseUrl` y `supabaseAnonKey` públicas. Configurar las URLs de retorno de Google/Facebook en Supabase. La clave `service_role` nunca va en el cliente.
4. Ejecutar `pnpm start` y abrir la URL local que indique Angular.
5. Ejecutar `pnpm test --watch=false` y `pnpm build`.

## Escenarios de validación

1. Crear cuenta por correo/contraseña y completar nombre de perfil; con Supabase configurado, repetir autenticación con Google y Facebook.
2. Crear una Salida válida y confirmar nombre, moneda, fecha/hora, código numérico y QR.
3. En backend real, abrir el QR desde otro dispositivo, iniciar sesión y unirse; comprobar que lista y contador aparecen en ambos clientes en ≤3 segundos.
4. Reintentar `join` con la misma cuenta y confirmar que sigue habiendo una sola fila de participante.
5. Desconectar y reconectar un cliente; confirmar recuperación del snapshot vigente sin duplicados.
6. Intentar un código inexistente y una sala cerrada; ambos intentos deben mostrar un error recuperable.
7. Intentar cerrar una sala como participante (debe responder `FORBIDDEN`), luego cerrar como anfitrión y confirmar la pantalla Configurar pesos.

## Resultados esperados

- El contador coincide con la lista, incluido el anfitrión.
- La pertenencia es única por cuenta y sala; el ingreso solo funciona en la fase abierta.
- La autorización se aplica en backend/RLS además de la interfaz.
- Si Supabase no está configurado, la app indica modo demo y no promete sincronización entre dispositivos.
