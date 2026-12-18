# Research: Gestionar cuentas de una Salida

Fecha: 2026-12-16. Investigación del código, migraciones y contratos locales de SPEC-001/002. No quedan incógnitas técnicas abiertas.

## 1. Entrada al flujo y límites de pesos

**Decision**: Mostrar cuentas solo si la configuración tiene revision > 0 y confirmedAt válido. Mantener phase=WEIGHT_CONFIGURATION; PartyHome muestra pesos antes de confirmar y cuentas después. Bloquear nuevas confirmaciones de pesos en el RPC cuando ya existe una cuenta vigente o eliminada.

**Rationale**: La fase existente no cambia al confirmar. Permitir nuevos pesos después de facturar sin una regla de recálculo contradice el supuesto de SPEC-003. Guardar también weightRevision en cada cuenta permite auditar su origen.

**Alternatives considered**: Nueva fase de Salida exige cambiar contratos de SPEC-001/002. Repartir cuentas antiguas automáticamente altera importes ya comunicados. Permitir pesos nuevos sin recálculo deja balances con distintas reglas y una experiencia ambigua.

## 2. Aritmética y desempate

**Decision**: Parsear montos decimales a centavos enteros; porcentajes a centésimas de punto porcentual (basis points). Calcular cargo porcentual como roundHalfUp(baseCents * basisPoints / 10000). Derivar del reparto bloques unidades enteras duplicadas: single=2w; cada miembro de pair=w; denominador=2*sum(block.weight). Para cada persona calcular cociente y residuo de totalCents*units/denominator; entregar centavos restantes por residuo descendente, joinedAt ascendente y accountId ascendente. Usar BigInt en dominio y numeric/bigint exactos en PostgreSQL, con límites de transporte de enteros seguros.

**Rationale**: No interviene punto flotante en cargos, partes ni balance. El algoritmo conserva el total y es reproducible entre clientes y servidor, incluso con pares y 0,01.

**Alternatives considered**: Porcentajes o importes Number generan centavos perdidos. Redondear cada parte independientemente puede no cuadrar. Asignar siempre al anfitrión sesga resultados.

## 3. Persistencia, RLS y concurrencia

**Decision**: Crear cuentas, asignaciones, avisos, estado de revisión por Salida y registro de operaciones idempotentes en tablas separadas. Mutaciones por RPC transaccional que bloquea parties, estado y cuenta en orden fijo, valida auth.uid/propiedad/fase/revisión de pesos, calcula en servidor y escribe todo junto. Ledger de requestId por Salida permite reconocer reintentos tardíos incluso después de otros cambios. No conceder escritura directa a cuentas/asignaciones; RLS SELECT a miembros. Avisos visibles y marcables solo por destinatario.

**Rationale**: Los patrones existentes de migrations/009 y 010 usan RLS, SECURITY DEFINER con search_path vacío, revisión y bloqueo. Un ledger independiente evita la limitación de last_request_id de pesos, que solo recuerda la última operación.

**Alternatives considered**: Operaciones REST en varias tablas exponen estados parciales. Solo un último requestId vuelve a ejecutar reintentos retrasados. Calcular el balance en el cliente permitiría desajustes entre sesiones.

## 4. Revisión, observación y recuperación

**Decision**: Snapshot coherente con billsRevision, cuentas vigentes, asignaciones, balances, avisos propios y unreadCount. Publicar cambios del estado de cuentas y avisos; el evento solicita snapshot completo. Reutilizar el patrón de observación de pesos con fallback de 1 s, lecturas sin solapar y revisión monotónica. Toast solo para avisos nuevos recibidos durante observación; al abrir se muestra badge pendiente sin repetir toasts históricos.

**Rationale**: La UI no debe aplicar eventos parciales fuera de orden. El estado de avisos del destinatario es privado y puede cambiar sin revisar cuentas. El fallback cubre pérdida de socket.

**Alternatives considered**: Confiar solo en Realtime deja vistas desactualizadas al reconectar. Disparar toast por todos los avisos del snapshot produciría repeticiones tras recarga.

## 5. UI y demo

**Decision**: Nuevo submódulo de cuentas dentro de features/party, con dominio puro, gateway tipado, adaptadores demo/Supabase, facade y componente standalone. PartyHome conserva shell, cabecera y barra fija; añade icono de notificaciones con badge y lista accesible. Tickets usan el lenguaje existente de party-ticket, con borde inferior dentado. Demo extiende StoredParty y usa DemoPartyStore.write bajo el lock global para toda mutación; comparte contratos y reglas con backend.

**Rationale**: PartyHome ya selecciona lobby/pesos. No existe centro de notificaciones reutilizable. El store demo serializa la clave única de Salidas y emite cambios entre pestañas.

**Alternatives considered**: Cargar toda la lógica en PartyHome aumenta acoplamiento. Claves demo separadas dificultan la atomicidad de cuenta, desglose y avisos. El demo no promete sincronización entre dispositivos.

## 6. Entorno y validación

**Decision**: Añadir migraciones posteriores a 011 y regenerar supabase/setup-panitas.sql mediante supabase/scripts/build-setup.ps1; actualizar la guía/diagnóstico de instalación. Cubrir reglas monetarias con pruebas unitarias, contratos de adaptadores, SQL de RLS/concurrencia y revisión visual a 320/390 px. No requiere dependencias nuevas.

**Rationale**: package.json ya contiene Angular 22, TypeScript 6, Supabase JS, Vitest y CDK. SPEC-002 deja patrones de pruebas y migraciones reutilizables.

**Alternatives considered**: Una biblioteca decimal nueva no aporta valor para entradas de dos decimales con BigInt disponible. Pruebas solo de UI no comprueban invariantes financieros ni permisos del servidor.
