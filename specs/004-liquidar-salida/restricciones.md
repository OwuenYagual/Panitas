# Restricciones de implementación solicitadas para SPEC-004

Estas restricciones acompañan a la [especificación funcional](spec.md) y deben incorporarse al plan.

- **FR-001 a FR-010**. Usar centavos enteros y evitar punto flotante binario. Incluir pruebas unitarias independientes del servicio para reparto jerárquico, residuos, exclusiones, conservación del total, estados de pago, cobertura por alcance, invalidación y cierre.
- **FR-004 a FR-016**. Persistir los cambios en Supabase con migraciones SQL y funciones RPC transaccionales. Aplicar políticas RLS y validar pertenencia, rol y estado también dentro de las operaciones. Probar accesos directos, solicitudes simultáneas, reintentos y prohibición de escritura tras el cierre.
- **FR-011 a FR-016**. Sincronizar mediante Supabase Realtime sobre WebSockets, con recuperación tras reconexión y pruebas de eventos duplicados o fuera de orden.
- **FR-017 y FR-018**. Usar Web Share API con alternativa de portapapeles. Probar cancelación y permisos denegados.
- **FR-019 y FR-020**. Comprobar tickets y sellos en 320 y 390 px con barra inferior fija y área segura.
