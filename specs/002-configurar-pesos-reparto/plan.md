# Implementation Plan: Configurar pesos de reparto

**Branch**: `002-configurar-pesos-reparto` (identificador devuelto por setup-plan; no hay repositorio Git ni rama creada) | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

## Summary

Sustituir el contenido del lobby cerrado por una única lista editable de pesos. Un componente standalone de pesos dentro de `features/party` mostrará filas individuales y pares con cinta adhesiva. Angular CDK permitirá fusionar dos filas; la acción Unir ofrecerá el mismo resultado sin arrastre. Las reglas puras conservarán identidad, pesos previos y proporciones exactas. Un puerto específico permitirá cargar, observar y confirmar un agregado versionado tanto en demo como en Supabase, con autorización, persistencia atómica e idempotencia.

Este comando entrega diseño de fases 0 y 1; no implementa componentes, migraciones ni pruebas.

## Technical Context

**Language/Version**: TypeScript ~6.0.2, strict y strictTemplates; SQL PostgreSQL compatible con las migraciones Supabase existentes.

**Primary Dependencies**: Angular ^22.3.0, RxJS ~7.8.0. Añadir `@angular/cdk` compatible con la línea Angular 22 y fijar la resolución en pnpm-lock.yaml durante implementación; no instalar Angular Material. Persistencia real mediante fetch/PostgREST y WebSocket existentes, sin añadir SDK.

**Storage**: Supabase PostgreSQL, nueva tabla agregada `party_weight_configurations` con bloques JSONB. Demo conserva localStorage y añade coordinación exclusiva de todos los escritores de salas mediante Web Locks; no se guardan borradores.

**Testing**: Angular unit-test builder, Vitest ^5 y jsdom ^31; pruebas SQL pgTAP siguiendo `supabase/tests`. Validación manual en navegador para arrastre real, toque, teclado y diseño móvil.

**Target Platform**: Aplicación web móvil en contexto seguro HTTPS o localhost, navegadores modernos con Web Locks para escrituras demo; responsive desde 320 px. No incorpora instalación/offline de PWA en este alcance.

**Project Type**: Una aplicación Angular con módulos funcionales y backend Supabase opcional.

**Performance Goals**: Publicación visible del reparto confirmado en <=3 s con conexión disponible; fallback de lectura cada 1 s sin solicitudes superpuestas; flujo con seis personas en <60 s para >=90% de usuarios de aceptación.

**Constraints**: Lista única, pares de exactamente dos, 1x compartido inicial, mínimo 1x, incremento 1x, pesos externos e internos independientes, propietario como único editor, datos cerrados a nuevas incorporaciones. Proporciones racionales con BigInt; ningún reparto monetario. Pesos serializados como enteros seguros de JavaScript, sin límite comercial; se rechaza desbordamiento representacional. No usar DTOs con BigInt en JSON.

**Scale/Scope**: Una pantalla y un agregado por Salida; fixtures con 1, 3 y 6 participantes y una lista larga de 50 para validar scroll. No se define un límite comercial de participantes ni se añade virtualización. Sin gastos, liquidaciones, reapertura de ingresos o pantalla posterior.

## Constitution Check

*GATE: evaluación previa a fase 0 y repetida tras fase 1.*

| Principio | Diseño y evidencia | Previo | Tras diseño |
| --- | --- | --- | --- |
| I. Módulos cohesivos | Pesos dentro de party con domain/application/data/presentation; reglas independientes de Angular y transporte. | PASS | PASS |
| II. Tipos y reactividad | Uniones discriminadas de bloques, puertos tipados, standalone, Signals y @if/@for; validar JSON externo. | PASS | PASS |
| III. Exactitud | Enteros seguros de entrada y BigInt para numeradores/denominadores; suma racional exacta. Sin importes ni redondeo monetario. | PASS | PASS |
| IV. Pruebas | Casos normales, límites e inválidos de reglas, contratos de adapters, facade y permisos SQL. | PASS | PASS |
| V. Colaboración desacoplada | Puerto propio con eventos de conexión, revisión monotónica, errores recuperables y simulación compatible. | PASS | PASS |
| VI. UX táctil | Lista compacta, acciones directas, par con cinta y sombras duras; etiquetas cortas y sin Paso X. | PASS | PASS |
| Móvil y accesibilidad | CDK drag-drop, alternativa Unir, foco y anuncios accesibles, barra inferior y safe areas sin solapamiento. | PASS | PASS |

No se requieren excepciones. Las pruebas de importes futuros y QR no corresponden a esta modificación; se conserva el flujo existente. Revisión posterior al diseño completada con los contratos y reglas de data-model.md, sin cuestiones pendientes.

## Project Structure

### Documentation (this feature)

```text
specs/002-configurar-pesos-reparto/
  spec.md
  plan.md
  research.md
  data-model.md
  quickstart.md
  contracts/
    party-weights.md
  checklists/requirements.md
```

`tasks.md` corresponde al próximo comando y no se genera en esta fase.

### Source Code (repository root)

Rutas propuestas, salvo los puntos de integración existentes indicados:

```text
src/app/features/party/
  domain/
    party-weights.model.ts
    party-weights.rules.ts
    party-weights.rules.spec.ts
  application/
    party-weights.gateway.ts
    party-weights.use-cases.ts
  data/
    demo-party.store.ts
    demo-party-weights.adapter.ts
    supabase-party-weights.adapter.ts
    party-weights.adapters.contract.spec.ts
    demo-party.adapter.ts                 # integrar store coordinado existente
  presentation/
    party-weights.facade.ts
    party-weights.facade.spec.ts
    party-weights.component.ts
    party-weights.component.html
    party-weights.component.scss
    party-weights.component.spec.ts
    party-home.component.html             # seleccionar lobby o pesos por phase
    party-home.component.ts               # integrar componente y ciclo de vida
    party-home.component.spec.ts          # regresión transición y lista única
src/app/app.config.ts                     # registrar puerto demo/Supabase
supabase/migrations/
  009_party_weight_configurations.sql
  010_party_weights_functions.sql
supabase/tests/
  party-weights.test.sql
package.json                             # dependencia CDK
pnpm-lock.yaml
```

**Structure Decision**: Extender el módulo party existente. El componente raíz conserva autenticación, cabecera y navegación; decide entre lobby abierto y pesos mediante ramas excluyentes. El componente de pesos usa una facade con ámbito de componente que elimina observadores al destruirse o cambiar de Salida. El store demo compartido serializa create/join/close/confirm para evitar pérdidas sobre la única clave localStorage de salas. Se mantiene explícita la proyección de PartySummary para no filtrar configuración ni metadatos internos.

## Phase 0 — Research

Completada en [research.md](./research.md). Se inspeccionaron adaptadores, migraciones, perfiles, configuración de pruebas y navegación; una investigación delegada revisó persistencia y concurrencia. Decisiones: CDK por fila, agregado independiente versionado, RPC transaccional, Web Locks para demo y fracciones racionales exactas. Fuentes oficiales verificadas y alternativas registradas. Todas las incógnitas quedaron resueltas.

## Phase 1 — Design & Contracts

- [data-model.md](./data-model.md): bloques, invariantes, representación exacta, almacenamiento, inicialización y transiciones.
- [contracts/party-weights.md](./contracts/party-weights.md): puerto, RPC, errores, idempotencia, observación y UI.
- [quickstart.md](./quickstart.md): preparación y validación futura con resultados esperados.
- Gates posteriores: todos PASS; siguiente fase `$speckit-tasks`.

## Complexity Tracking

Sin violaciones constitucionales. La tabla agregada y el store coordinado son necesarios para confirmar todo el reparto sin estados parciales y sostener el mismo contrato en ambos adaptadores.
