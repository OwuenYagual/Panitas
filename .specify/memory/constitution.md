<!--
Sync Impact Report
Version change: 1.0.0 -> 1.1.0
Modified principles: Mobile PWA Constraints expanded with fixed bottom navigation; Development Workflow expanded with UI/UX review requirements
Added sections: VI. Direct, Tactile Mobile UX
Removed sections: none
Follow-up TODOs: confirm original ratification date
-->
# Panitas Constitution

## Core Principles

### I. Modular Feature Architecture
The application MUST organize product capabilities as cohesive feature modules with explicit boundaries. Shared code MUST contain only genuinely cross-feature primitives, design elements, or infrastructure contracts. Domain rules MUST remain independent of presentation and transport details. This keeps the split-bill domain understandable and allows features to evolve without unrelated coupling.

### II. Strict Types and Reactive UI
The application MUST use strict TypeScript settings and preserve useful domain types across UI, application, and data boundaries. Angular UI MUST use standalone components, Signals for reactive state, and Angular's `@if` / `@for` control-flow syntax. Components MUST expose state and actions through typed interfaces rather than untyped payloads or implicit global state.

### III. Financial Accuracy
All monetary calculations MUST avoid binary floating-point arithmetic. The domain MUST use integer minor units or an exact decimal representation, define currency precision and rounding rules, and apply those rules consistently to allocations, totals, and settlement balances. Financial invariants MUST be covered by unit tests because small arithmetic errors can create real disputes between participants.

### IV. Testable Domain and Unit Tests
Business rules MUST be implemented in independently testable units and MUST have unit tests for normal cases, boundary conditions, and invalid inputs. Tests MUST cover money arithmetic, bill allocation, and settlement calculations. Tests for UI or infrastructure MUST verify their observable contracts without making domain correctness depend on a live backend.

### V. Decoupled Real-Time Collaboration
Live updates MUST be accessed through a typed application boundary that can support WebSockets, SSE, or a simulated reactive backend. Feature logic MUST NOT depend directly on a specific transport. Connection state, event ordering, and recoverable failures MUST be represented explicitly so a real backend can replace a simulation without rewriting domain rules.

### VI. Direct, Tactile Mobile UX
Interface copy MUST be concise, direct, and functional. Conversational filler, long explanatory subtitles, and numbered progress labels such as 'Paso 1' or 'Paso 2' MUST NOT appear. Screens MUST communicate available actions and current state through clear controls and short labels. Layouts MUST NOT wrap every section in generic cards or use long blocks of text inside cards. Interactive elements MUST use a tactile visual language such as stickers, tickets, and buttons with thick borders and hard shadows, following the 'Guilty as Sock!' reference; labels MUST remain short and legible. Cards MUST be reserved for content groups with a clear functional relationship.

## Mobile PWA Constraints
The product MUST be designed mobile-first and remain responsive at larger viewport sizes. Core bill creation, item assignment, and settlement flows MUST be usable on touch devices. The primary mobile navigation MUST use a fixed bottom navigation bar with direct access to 'Inicio', 'Crear/Unirse', and 'Perfil'. The bar MUST respect device safe areas, indicate the active destination, and MUST NOT obscure page content or primary actions. Drag and drop MUST use native Angular CDK drag-drop primitives and MUST provide an accessible alternative interaction for touch, keyboard, or assistive technology users. QR codes MUST be generated on the client and MUST encode only the data needed to join or access a group; sensitive payment or identity data MUST NOT be embedded in the QR payload.

## Development Workflow
Changes to feature behavior MUST include or update unit tests for affected domain rules. New features MUST follow the modular feature boundaries and use typed contracts for integrations. Reviews MUST check strict typing, financial precision, responsive behavior, the relevant interaction paths, concise copy, visual density, and fixed bottom navigation behavior on mobile. External services MUST remain replaceable behind adapters, and simulated real-time behavior MUST exercise the same application contract as a production transport.

## Governance
This constitution is the governing technical standard for Panitas. Amendments MUST be proposed through a documented change, reviewed for effects on existing feature boundaries and data contracts, and reflected in the version and amendment date. Any exception MUST state its scope, rationale, and removal condition.

The constitution uses semantic versioning. A MAJOR version indicates a backward-incompatible change to a governing principle; a MINOR version adds a principle or materially expands requirements; a PATCH version clarifies wording without changing obligations. Every implementation plan and code review MUST assess applicable principles and record any approved exception. The original ratification date must be confirmed from project history before the TODO is removed.

**Version**: 1.1.0 | **Ratified**: TODO(RATIFICATION_DATE): original adoption date unknown | **Last Amended**: 2026-12-16
