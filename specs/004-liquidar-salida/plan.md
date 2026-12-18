# Implementation Plan: SPEC-004 · Liquidación y cierre de la Salida

**Branch**: 004-liquidar-salida (identificador de Spec Kit, sin repositorio Git) | **Date**: 2026-12-17 | **Spec**: [spec.md](spec.md)

## Summary

Sumar cuotas guardadas, registrar pagos completos, transferir cuotas por consentimiento y congelar el resultado al finalizar. Mantener el flujo de party, con cálculos puros en cliente y validación transaccional en Supabase. Usar un único detalle para los tickets, el historial y el resumen. Aplicar las [restricciones solicitadas](restricciones.md).

## Technical Context

- **Language/Version** — TypeScript 6.0 estricto, SQL y PL/pgSQL.
- **Primary Dependencies** — Angular 22.3 standalone, Signals, RxJS 7.8, Supabase JS 2.120, Web Share y portapapeles nativos. Sin nuevas dependencias previstas.
- **Storage** — PostgreSQL de Supabase, Auth, RPC, RLS y Realtime por WebSockets. DemoPartyStore para simulación.
- **Testing** — Angular TestBed, Vitest 5, jsdom, pgTAP, PowerShell con dos conexiones y validación móvil en navegador.
- **Target Platform** — Aplicación web móvil de Panitas con navegación fija, desde 320 px.
- **Project Type** — Aplicación Angular y migraciones versionadas en el mismo espacio de trabajo.
- **Performance Goals** — Cambios visibles en hasta 3 segundos con conexión estable. Al menos cuatro de cinco personas completan SC-005 en menos de un minuto.
- **Constraints** — Cero pérdida de centavos, sin transferencias encadenadas, doble consentimiento, cierre irreversible, avisos privados y reintentos seguros.
- **Scale/Scope** — Una Salida por transacción, sus integrantes y todas las cuotas vigentes. Cuatro alcances de cobertura, dos vistas de historial. Sin pasarela de cobro ni pagos parciales.

## Constitution Check

Constitución 1.1.0. Evaluación de entrada antes de la investigación y revisión del diseño de fase 1.

| Principio | Entrada | Verificación del diseño |
| --- | --- | --- |
| I. Modularidad | Cumple | Liquidación dentro de party, dominio independiente de adaptadores y vistas. |
| II. Tipos y reactividad | Cumple | Gateway tipado, validación de datos externos, Signals y plantillas standalone con @if y @for. |
| III. Precisión financiera | Cumple | Cuotas guardadas, centavos enteros, conservación y pruebas de residuos y límites. |
| IV. Pruebas | Cumple | Reglas puras y contratos sin servicio vivo, pgTAP y carreras en entorno aislado. |
| V. Colaboración | Cumple | Adaptadores intercambiables, revisiones, reconexión y errores explícitos. |
| VI. UX y navegación | Cumple | Tickets, controles accesibles, textos breves, área segura y verificación a 320 y 390 px. |

Resultado posterior al diseño aprobado sin excepciones. La comprobación del producto se ejecutará durante la implementación.

## Project Structure

### Documentation (this feature)

En specs/004-liquidar-salida/ se encuentran [investigación](research.md), [modelo](data-model.md), [contrato RPC](contracts/rpc.md), [contrato de interfaz](contracts/ui.md) y [guía de validación](quickstart.md).

### Source Code (repository root)

~~~text
src/app/
  app.config.ts
  features/party/
    domain/         party.model.ts, party-settlement.model.ts, reglas y formato
    application/    party-settlement.gateway.ts y casos de uso
    data/           adaptadores demo y Supabase, store y pruebas de contrato
    presentation/   fachada, tickets, pagos, cobertura, cierre e historial
    testing/        ejemplos comunes de reparto, pagos y conflictos
supabase/
  migrations/017_party_settlement.sql
  scripts/          build-setup.ps1 y setup-preflight.sql
  tests/            check-schema.sql, party-settlement.test.sql y party-settlement-concurrency.ps1
  setup-panitas.sql
  SETUP.md
~~~

**Structure Decision** — Extender PartyPhase y PartySummary en ambos adaptadores. Registrar PARTY_SETTLEMENT_GATEWAY en app.config.ts mediante SupabaseAuthAdapter.configured. Compartir el estado demo con cuentas y pesos. Usar la ruta actual de PartyHomeComponent, la entrada desde PartyBillsComponent y un detalle de solo lectura común para Inicio y Perfil.

### Phase 0 · Resultado

[Investigación](research.md) resuelve precisión, autorización, invalidación de cuotas, eventos y compatibilidad con el cierre del ingreso. La migración 016 es la base de actualización. No quedan decisiones pendientes para diseñar los contratos.

### Phase 1 · Diseño y secuencia de integración

| Requisitos | Entrega prevista | Evidencia de aceptación |
| --- | --- | --- |
| FR-001 a FR-003 | Agregación exacta y proyección por cuenta y persona. | SC-001 y ejemplo de $13.01. |
| FR-004 a FR-010 | Pagos, consentimiento, líneas únicas y vista previa integrada en cuentas. | SC-001 y SC-002, carreras y corrección de importes. |
| FR-011 a FR-013 | Avisos, permisos, estado versionado y adaptadores. | SC-003 y SC-004, reconexión y usuario ajeno. |
| FR-014 a FR-016 | Bloqueos de toda escritura económica, detalle congelado, historial compartido. | SC-004, cierre vacío y sesión antigua. |
| FR-017 a FR-020 | Formato puro, adaptador de navegador y controles móviles. | SC-004 y SC-005, tres vías de salida del texto. |

Preparar primero fixtures y pruebas del dominio. Entregar la migración 017 de forma atómica, incluyendo actualización de funciones anteriores y permisos. Revisar el límite explícito de 16 migraciones en build-setup.ps1, actualizar la comprobación previa, los verificadores de esquema y SETUP.md y regenerar setup-panitas.sql. Probar tanto instalación limpia como actualización con cuentas existentes antes de publicar el cliente. Coordinar la versión de cliente que reconoce FINALIZED y exigir recarga a clientes antiguos ante rechazo de escritura.

Integrar los adaptadores con las mismas pruebas de contrato, luego la fachada y las vistas. Ejecutar la [guía](quickstart.md) y registrar resultados por criterio. Ante una incidencia después de un cierre, preservar las restricciones y los registros finales y aplicar una corrección hacia adelante.
