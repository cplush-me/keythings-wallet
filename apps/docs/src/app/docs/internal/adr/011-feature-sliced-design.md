# ADR 011: Adoption of Feature-Sliced Design (FSD)

- **Status**: Accepted
- **Date**: 2026-01-15
- **Owner**: moww20

## Context

The `keythings-monorepo` (specifically `apps/extension` and `apps/mobile`) has grown significantly in complexity. The previous folder structure lacked clear boundaries between business logic, UI components, and feature modules. This led to:
- High coupling between disparate features.
- Risk of circular dependencies during refactoring.
- Difficulty in locating code related to specific business entities vs. generic UI.
- Inconsistent organization across different apps in the monorepo.

To ensure long-term maintainability and scalability, we need a standardized architectural methodology.

## Decision

We will adopt **Feature-Sliced Design (FSD)** as the primary architectural framework for all frontend applications in the monorepo.

The architecture will be organized into the following layers (bottom-to-top):

1.  **Shared**: Reusable functionality, detached from business logic (e.g., UI primitives, generic hooks, utility functions).
2.  **Entities**: Business entities (e.g., `Account`, `Token`, `Network`, `Message`). Contains the data model and logic specific to those entities.
3.  **Features**: User-facing features that provide business value (e.g., `SendTransaction`, `SwapTokens`, `SignBlock`). Features interact with entities.
4.  **Widgets**: Composite UI blocks that combine multiple features or entities (e.g., `DashboardOverview`, `Sidebar`, `MessagingList`).
5.  **Pages**: Full screens or views within the application.
6.  **Processes** (Optional): Complex inter-page scenarios (e.g., a multi-step onboarding wizard).
7.  **App**: Global setup, providers, styles, and entry points.

### Rules of Engagement
- **Public API**: Each slice must expose its functionality via an `index.ts` file. Cross-slice imports must only use this public API.
- **Linear Direction**: Layers can only import from lower layers (e.g., `Features` can import from `Entities`, but not vice versa).

## Consequences

- **Positive**:
  - **Modularization**: Strict boundaries make code easier to reason about and test in isolation.
  - **Scalability**: New features can be added without bloating existing directories or creating spaghetti code.
  - **Predictability**: Developers know exactly where to look for logic (Entities) vs. UI (Shared) vs. Business Actions (Features).
  - **Consistency**: Unified structure across web, extension, and mobile apps.

- **Negative / risks**:
  - **Initial Overhead**: Requires more boilerplate (indices, directory nesting) compared to a flat structure.
  - **Learning Curve**: Team members must familiarize themselves with the FSD specification to ensure correctly placed code.

## References

- [Feature-Sliced Design Official Documentation](https://feature-sliced.design/)
- [ADR 010: Effect-TS Adoption](file:///d:/keythings-monorepo/docs/adr/010-effect-ts-adoption.md)
