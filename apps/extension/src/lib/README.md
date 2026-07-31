# src/lib — Shared Library Code

This directory contains shared utilities, hooks, services, and state management used across the Keythings Wallet extension.

## Organization

Files are organized by domain/function. Key areas include:

### KeetaNet SDK Integration
- `keeta-provider.tsx` — React context providing wallet state and SDK access
- `keeta-sdk-service.ts` — Wrapper around `@keetanetwork/keetanet-client`
- `keeta-amount-utils.ts` — Token amount parsing, formatting, and price display
- `keeta-store.ts`, `keeta-utils.ts` — Supporting utilities

### Security & Session
- `secure-store.ts` — Encrypted IndexedDB storage for sensitive data
- `secure-logger.ts` — Safe logging that redacts secrets
- `session-manager.ts` — Session lifecycle (lock/unlock, idle timeout)
- `security-monitor.ts` — Runtime security event detection
- `rate-limiter.ts`, `circuit-breaker.ts` — Abuse prevention

### Token Management
- `token-service.ts` — Token metadata and balance utilities
- `token-creation.ts` — Token deployment helpers
- `token-access-control.ts`, `token-permissions.ts` — Permission management
- `token-supply.ts` — Mint/burn operations

### Account Management
- `approved-accounts.ts`, `blocked-accounts.ts` — Allowlist/blocklist
- `contacts.ts` — Address book management

### React Hooks
- `use-*.ts` files — Custom hooks for fees, balances, tokens, etc.

### Validation & Input
- `input-validation.ts` — Effect Schema definitions for all input validation
- `validation/` — Domain-specific validators

### Infrastructure
- `cache/` — LRU and RPC caching utilities
- `db.ts` — Dexie (IndexedDB) schema
- `runtime-messaging.ts` — Chrome extension messaging helpers
- `shims/` — Polyfills and compatibility shims

## Guidelines

- Use **Effect Schema** for all input/data validation (see `input-validation.ts`)
- Never log secrets — use `secureLogger` from `secure-logger.ts`
- Follow existing patterns when adding new utilities
