# Keythings Wallet Testing Guide

This document outlines the testing strategy, standards, and commands for the Keythings Wallet project.

## Overview

We use a multi-layered testing approach to ensure reliability and security:
1.  **Unit Tests**: Isolated tests for functions, classes, and components.
2.  **Integration Tests**: Tests verifying interaction between modules (e.g., storage, services).
3.  **E2E Tests**: End-to-end tests running in a browser environment using Playwright.
4.  **Security Tests**: Specialized suites for vulnerabilities, fuzzing, and cryptographic safety.

## commands

| Command | Description |
|Args|---|
| `bun run test` | Run all test suites (Unit, Integration, E2E, Security) |
| `bun run test:unit` | Run unit tests only |
| `bun run test:integration` | Run integration tests only |
| `bun run test:e2e` | Run Playwright E2E tests |
| `bun run test:coverage` | Run unit/integration tests with coverage report |

## Directory Structure

```
tests/
├── unit/               # Unit tests for logic and components
│   ├── components/     # React component tests
│   └── *.test.ts       # Business logic tests
├── integration/        # Integration tests
├── e2e/                # Playwright E2E tests
├── security/           # Security test suites
└── setup/              # Test setup files (vitest.setup.ts)
```

## Writing Tests

### Unit Tests
- **Location**: `tests/unit/`
- **Naming**: `*.test.ts` or `*.test.tsx`
- **Tools**: `vitest`, `@testing-library/react`
- **Mocking**: Use `vi.mock()` to mock external dependencies.
    - **Logic**: Mock network clients, storage, and complex helpers.
    - **Components**: Mock child components if testing parent logic in isolation.

### Component Tests
- Follow the **AAA** pattern:
    1.  **Arrange**: Render component, setup mocks.
    2.  **Act**: Simulate user interaction (click, type).
    3.  **Assert**: Check screen content, callback invocation.

### E2E Tests
- **Location**: `tests/e2e/`
- **Naming**: `*.spec.ts`
- **Tools**: `@playwright/test`
- **Scope**: Critical user flows (KYC, Swap, Storage, Send).

## Coverage Guidelines

- **Global Threshold**: 80% Statements, Lines, Functions.
- **Critical paths**: Should aim for 100% logic coverage.
- **Exclusions**: UI definitions, types, and setup files are excluded.

## Best Practices

- **Clean Mocks**: Always `vi.clearAllMocks()` in `beforeEach`.
- **TestIds**: Use `data-testid` only when semantic queries (role, text) are insufficient.
- **Security**: Never commit real private keys or mnemonics in tests. Use test fixtures.
