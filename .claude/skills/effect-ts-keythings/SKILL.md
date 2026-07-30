---
name: effect-ts-keythings
description: Effect TS v3 standards and migration workflow with Effect Schema validation, typed errors, layers, retries, timeouts, resource safety, and secure logging. Use for any TypeScript work that should be modeled with Effect, especially I/O, background handlers, and cross-context message boundaries.
---

# Effect TS Standard (Keythings)

## Overview
Use this skill to write or migrate TypeScript code into Effect TS v3 with strong validation, typed errors, and safe resource handling.

## Trigger checklist
Use this skill when you are:
- Writing or refactoring Effect-based workflows
- Handling I/O (network, storage, RPC, crypto)
- Validating untrusted input or message payloads
- Adding retries/timeouts/guards
- Building background handlers or service boundaries

## Core principles
- Errors are values: model failures with Data.TaggedError and return them in the error channel.
- Validation at boundaries: decode unknown input with Schema before use.
- Effects are descriptions: avoid executing work outside Effect.
- Resource safety: use acquireRelease/scoped for anything that must be cleaned up.
- Explicit dependencies: inject services with Context.Tag and Layer.
- No secrets in logs: log minimal, redacted information.

## Default workflow
1. Identify boundaries and untrusted inputs.
2. Define Schema and decode unknown values.
3. Model errors with Data.TaggedError.
4. Implement using Effect.gen + yield*.
5. Add timeouts, retries, and cleanup as needed.
6. Provide dependencies via Layer or Effect.provide.
7. Return typed Effect with explicit Success, Failure, Requirements when complex.

## Patterns and recipes

### 1) Typed errors (no throw)
```ts
import { Effect, Data } from 'effect'

export class ExampleError extends Data.TaggedError('ExampleError')<{
	operation: string
	message: string
	cause?: unknown
}> {}

const failWith = (operation: string, error: unknown): ExampleError =>
	new ExampleError({
		operation,
		message: error instanceof Error ? error.message : String(error),
		cause: error
	})

const doWork = (input: string): Effect.Effect<string, ExampleError> =>
	Effect.gen(function* () {
		if (!input.trim()) {
			return (yield* Effect.fail(new ExampleError({
				operation: 'doWork',
				message: 'input required'
			})))
		}
		return (input.trim())
	})
```

### 2) Validation at boundaries
```ts
import { Effect, Schema, Either } from 'effect'

const InputSchema = Schema.Struct({
	id: Schema.String,
	count: Schema.Number
})

type Input = Schema.Schema.Type<typeof InputSchema>

const decodeInput = (raw: unknown): Effect.Effect<Input, ExampleError> =>
	Effect.gen(function* () {
		const parsed = Schema.decodeUnknownEither(InputSchema)(raw)
		if (Either.isLeft(parsed)) {
			return (yield* Effect.fail(new ExampleError({
				operation: 'decodeInput',
				message: 'invalid input'
			})))
		}
		return (parsed.right)
	})
```

### 3) Safe JSON parsing
```ts
const parseJson = (raw: string): Effect.Effect<unknown, ExampleError> =>
	Effect.try({
		try: () => JSON.parse(raw),
		catch: (error) => failWith('parseJson', error)
	})
```

### 4) Async I/O with retry and timeout
```ts
import { Effect, Schedule, Duration } from 'effect'

const fetchJson = (url: string): Effect.Effect<unknown, ExampleError> =>
	Effect.tryPromise({
		try: () => fetch(url).then((r) => r.json()),
		catch: (error) => failWith('fetchJson', error)
	}).pipe(
		Effect.timeout(Duration.seconds(10)),
		Effect.retry(Schedule.exponential(250).pipe(Schedule.recurs(3)))
	)
```

### 5) Dependency injection with Context and Layer
```ts
import { Context, Effect, Layer } from 'effect'

type ClockService = { now: () => number }
export class ClockTag extends Context.Tag('ClockService')<ClockService>() {}

const LiveClock = Layer.succeed(ClockTag, { now: () => Date.now() })

const getTimestamp = Effect.gen(function* () {
	const clock = yield* ClockTag
	return (clock.now())
}).pipe(Effect.provide(LiveClock))
```

### 6) Resource safety (acquireRelease)
```ts
const openResource = Effect.try({
	try: () => ({ close: () => void 0 }),
	catch: (error) => failWith('openResource', error)
})

const useResource = Effect.acquireRelease(
	openResource,
	(resource) => Effect.sync(() => resource.close())
)
```

### 7) Concurrency and fibers
```ts
import { Effect } from 'effect'

const runAll = Effect.all([
	Effect.succeed(1),
	Effect.succeed(2)
], { concurrency: 2 })

const runInFiber = Effect.gen(function* () {
	const fiber = yield* Effect.fork(Effect.succeed('ok'))
	return (yield* fiber.await)
})
```

### 8) Logging without secrets
- Use Effect.logDebug/logInfo/logWarning/logError.
- Log identifiers and state transitions, not raw payloads or secrets.

## Migration checklist
1. Replace throw with Effect.fail and typed errors.
2. Wrap promise work with Effect.tryPromise.
3. Move validation to Schema decode of unknown inputs.
4. Add timeout/retry for network and storage I/O.
5. Use acquireRelease for open connections/sessions.
6. Remove ad-hoc side effects from pure functions.

## Anti-patterns
- Throwing errors instead of returning Effect.fail.
- Parsing untrusted JSON without schema validation.
- Returning Promises directly from Effect flows.
- Swallowing errors without mapping to a typed error.
- Logging secrets or entire raw payloads.

## Testing guidance
- Provide test Layers or mock services.
- Use Effect.runPromise for async test assertions.
- Verify both success and failure paths.

End of skill.
