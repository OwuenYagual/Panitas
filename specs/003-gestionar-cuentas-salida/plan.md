# Implementation Plan: Gestionar cuentas de una Salida

**Branch**: `003-gestionar-cuentas-salida` (identificador de setup-plan; no hay repositorio Git ni rama creada) | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

## Summary

Agregar múltiples cuentas a una Salida después de confirmar pesos. Un módulo de cuentas dentro de party calculará cargos y partes en centavos exactos, persistirá cuenta y asignaciones en una transacción, mostrará historial y balances, y notificará cambios en tiempo real con badge privado por destinatario. RPC y RLS protegerán datos en Supabase; el adaptador demo seguirá el mismo contrato.

Este plan entrega diseño; no implementa componentes, migraciones ni pruebas.

## Technical Context

**Language/Version**: TypeScript ~6.0.2 con strict/strictTemplates; PostgreSQL SQL en Supabase.

**Primary Dependencies**: Angular ^22.3.0, RxJS ~7.8.0, @supabase/supabase-js ^2.120.1, Angular CDK existente. Sin dependencia nueva.

**Storage**: Supabase PostgreSQL con migraciones 012+; demo en StoredParty/localStorage coordinado por Web Locks.

**Testing**: Vitest/jsdom mediante Angular test builder; pgTAP y SQL de concurrencia como en supabase/tests; aceptación móvil y multiusuario en navegador.

**Target Platform**: Aplicación web responsive desde 320 px; modo demo en navegador con Web Locks, localStorage y mismo origen.

**Project Type**: Aplicación Angular con backend Supabase y adaptador demo.

**Performance Goals**: Cuentas, balances y avisos visibles en <=3 s para >=95% de cambios confirmados con conexión; seis personas, registro y detalle en <60 s para >=90% de usuarios.

**Constraints**: Moneda de dos decimales por especificación; centavos exactos, peso confirmado, reparto jerárquico de pares, solo anfitrión muta, RLS, idempotencia, revisión optimista, navegación fija y safe areas.

**Scale/Scope**: Una Salida con múltiples cuentas y participantes cerrados; validar 1, 3, 6 y 50 personas y 0,01–10.000,00. Sin pagos ni liquidación.

## Constitution Check

*GATE: evaluación previa a fase 0 y repetida tras fase 1.*

| Principio | Diseño y evidencia | Previo | Tras diseño |
| --- | --- | --- | --- |
| I. Módulos | Dominio/application/data/presentation de cuentas en party; gateway explícito. | PASS | PASS |
| II. Tipos/reactividad | Uniones discriminadas, entradas externas validadas, standalone, Signals y @if/@for. | PASS | PASS |
| III. Exactitud | Centavos/basis points enteros, BigInt/numeric, algoritmo de residuos y pruebas de invariantes. | PASS | PASS |
| IV. Pruebas | Dominio, límites, errores, contratos demo/real y SQL de permisos/concurrencia. | PASS | PASS |
| V. Tiempo real | Gateway tipado, snapshot revisionado, estado de conexión, fallback y adapter demo. | PASS | PASS |
| VI. UX táctil | Tickets, sellos, sombras, texto corto y avisos compactos. | PASS | PASS |
| Móvil | Barra fija y safe area; acciones alcanzables a 320/390 px y con teclado. | PASS | PASS |

No hay violaciones ni excepciones. Revisión posterior al diseño completada con modelo, contratos y quickstart; ninguna aclaración pendiente.

## Project Structure

### Documentation (this feature)

```text
specs/003-gestionar-cuentas-salida/
  spec.md
  plan.md
  research.md
  data-model.md
  quickstart.md
  contracts/party-bills.md
  checklists/requirements.md
```

`tasks.md` corresponde a la fase siguiente.

### Source Code (repository root)

Rutas previstas; los puntos de integración actuales ya existen:

```text
src/app/features/party/
  domain/
    party-bills.model.ts
    party-bills.rules.ts
    party-bills.rules.spec.ts
  application/
    party-bills.gateway.ts
    party-bills.use-cases.ts
  data/
    demo-party.store.ts
    demo-party-bills.adapter.ts
    supabase-party-bills.adapter.ts
    party-bills.adapters.contract.spec.ts
  presentation/
    party-bills.facade.ts
    party-bills.component.ts
    party-bills.component.html
    party-bills.component.scss
    party-home.component.ts
    party-home.component.html
    party-home.component.scss
src/app/app.config.ts
supabase/migrations/
  012_party_bills_tables.sql
  013_party_bills_functions.sql
  014_freeze_party_weights_after_bills.sql
  015_party_bill_participants.sql
  016_hierarchical_party_bill_weights.sql
supabase/tests/
  party-bills.test.sql
supabase/setup-panitas.sql
supabase/SETUP.md
```

**Structure Decision**: Mantener la función dentro de party por su dependencia directa de la Salida y SPEC-002. Cuenta y aviso tienen puertos propios; PartyHome decide entre pesos sin confirmar y cuentas confirmadas. El estado financiero se calcula en dominio y se verifica nuevamente en servidor.

## Phase 0 — Research

Completada en [research.md](./research.md). La investigación de persistencia, UI/demo y aritmética resolvió las decisiones técnicas. No quedan decisiones pendientes.

## Phase 1 — Design & Contracts

- [data-model.md](./data-model.md): entidades, validaciones, cálculo exacto, estados y persistencia.
- [contracts/party-bills.md](./contracts/party-bills.md): gateway, RPC, errores, eventos, autorización y UI.
- [quickstart.md](./quickstart.md): guía de validación futura.
- Gates posteriores: todos PASS. Siguiente fase: `$speckit-tasks`.

## Complexity Tracking

Sin violaciones constitucionales. El registro de idempotencia separado se justifica porque los reintentos de una cuenta pueden llegar después de otros cambios y no deben duplicarse.

## Participantes por cuenta

La selección pertenece al borrador y al snapshot. Demo y Supabase aplican la misma ponderación usando centavos enteros y la misma regla de destinatarios. La migración 015 añade la columna y actualiza las RPC existentes sin cambiar sus firmas ni el historial de cuentas.
