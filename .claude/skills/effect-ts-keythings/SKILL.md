---
name: effect-ts-keythings
description: Use when writing or migrating TypeScript in this repo that touches Effect — background/service-worker handlers, popup data fetching, cross-context message validation, schema decoding, network retries, timeouts, or resource cleanup.
---

# Effect TS (Keythings)

## Overview

This repo is **mid-migration to idiomatic Effect v3** — mixed Promise/Effect code is expected, and modules are converted one at a time. Do not rewrite adjacent Promise code just because you are touching a file.

General Effect practice (errors as values, `Effect.gen`, no `throw`) lives in AGENTS.md. This skill covers only what is repo-specific: **which helper to reach for**, and **the v3 syntax traps**.

## Run effects at the edge — never a bare `runPromise`

| Context | Use | Location |
|---|---|---|
| Background / service worker | `runBackgroundEffect` | `background/effect-runtime.ts` |
| Popup, React Query | `effectQueryFn` | `lib/query-effect.ts` |
| Popup, imperative | `runUiEffect` | `lib/query-effect.ts` |

These wrap `ManagedRuntime` + `secureLoggerLayer` + defect logging. A bare `Effect.runPromise` bypasses secure logging and silently drops defects — it is the single most common way to break the logging guarantee in the Non-Negotiables.

Two constraints they impose: they accept `R = never`, so provide every layer before handing the effect over; and they **reject** on a failed effect. A handler that must resolve `{ ok: false, … }` has to collapse its error channel into the success channel (`Effect.catchAll`) *before* calling them.

## Validating untrusted input

Seven overlapping helpers exist across three modules. Pick by **input type**, not by preference:

| Input | Use |
|---|---|
| JSON string | `safeParseJson(raw, schema, context)` → `Either` (`lib/safe-json.ts`). Never bare `JSON.parse` |
| Already-decoded value | `Schema.validateEither` / `Schema.decodeUnknownEither`, branch on `Either.isLeft` |
| Already inside an Effect flow | `safeParseEffect` / `safeParseJsonEffect` (`lib/safe-parse-effect.ts`) |

`decodeUnknown*` applies schema transformations; `validate*` does not. Pick deliberately.

**Do not add another wrapper.** `background/effect-validation.ts` (`effectSafeParse`, `effectSafeParseJson`) duplicates `lib/safe-parse-effect.ts`; between them they have one live consumer. Consolidation is an open maintainer decision — until it lands, reuse an existing one rather than writing another.

**Their `suppressLog` defaults differ, and it is security-relevant.** `effectSafeParseJson` (background) defaults to `suppressLog: true`; `safeParseJsonEffect` (lib) defaults to **logging**. On a boundary fed by a content script, the lib default lets a hostile page drive extension log volume — pass `{ suppressLog: true }` explicitly when the input is untrusted.

## Network retry

`retryNetworkEffect(effect, { maxRetries })` — `lib/network-error-handler-effect.ts`. Exponential backoff, 1s base, 10s cap. Defaults to `maxRetries: 3`; the count is *retries*, so `{ maxRetries: 2 }` means 3 total attempts.

**The retry predicate matches on the error message string.** It calls `NetworkErrorHandler.isRetryableError(error.message)` against a literal list (`'Failed to fetch'`, `'NetworkError'`, `'ERR_*'`). So if you catch a transport rejection and rewrap it with a tidy human-readable message, **retries silently stop happening and it still typechecks**. Preserve the original message verbatim in your tagged error's `message` field, or the retry is dead code. Verify by counting attempts, not by reading types.

It retries transport failures only; HTTP status, decode, and timeout failures fail fast by design.

## v3 syntax traps

Verified against the installed `effect@3.22.1` (note the `package.json` range reads `^3.19.14` — check `node_modules`, not the range). Each of these appeared in a previous version of this skill and was wrong.

| Wrong | Correct |
|---|---|
| `Context.Tag('Id')<Shape>()` | two type params: `<Self, Shape>` |
| `Effect<A, E, R>` / `Layer<...>` in type position | `Effect.Effect<...>` / `Layer.Layer<ROut, E, RIn>` |
| `Effect.tryPromise(() => p)` with a typed error | `{ try, catch }` — the one-arg form yields `UnknownException` |
| `Effect.timeout` without widening the error | adds `TimeoutException` (from `effect/Cause`) |
| `Effect.acquireRelease` used directly | adds a `Scope` requirement — wrap in `Effect.scoped` |
| `BigInt` in an annotation | `bigint` |

## Errors

One tagged error per module: `Data.TaggedError('XxxError')<{ operation; message; cause? }>`. Narrow `operation` to a union of the module's operations so error-code lookups stay exhaustive.

## Red flags

- `Effect.runPromise` / `runSync` in app code → use a runtime helper above
- A new `JSON.parse` → `safeParseJson`
- A new validation wrapper module → reuse one of the existing ones
- Widening a declared error to `unknown` to silence a `TimeoutException` mismatch → add the type instead
- Rewriting a transport error's `message` before `retryNetworkEffect` → silently disables the retry
- `Record<K, V>` or `Array<T>` → the linter enforces an index signature and `T[]` (AGENTS.md's Type Definitions section is the authority; it was wrong until 2026-08-02)

Deeper Effect guidance (interruption, cause handling, when *not* to use Effect): [references/effect-patterns.md](references/effect-patterns.md).
