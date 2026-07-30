# Advanced Effect TS guidance

## Error channel discipline
- Keep domain errors in the error channel; avoid mixing domain failures into success values.
- If you need to accumulate non-fatal issues, return a structured success type that includes warnings.

## Error mapping and recovery
```ts
const handled = effect.pipe(
	Effect.mapError((error) => new ExampleError({ operation: 'step', message: String(error), cause: error })),
	Effect.catchTag('ExampleError', (error) => Effect.succeed({ ok: false, error }))
)
```

## Cause handling
- Use Effect.catchAllCause when you need defect/interruption details.
- Use Effect.sandbox if you need to inspect and reclassify defects.

## Interruption
- Prefer letting interruption propagate.
- Wrap critical cleanup with Effect.uninterruptible if needed, and re-enable interruptibility for long work.

## Scopes and lifetimes
- Use Effect.scoped for resources that must be released with scope end.
- Avoid leaking fibers; prefer forkScoped or manage fiber lifetimes explicitly.

## Concurrency patterns
```ts
const results = yield* Effect.forEach(inputs, (item) => doWork(item), { concurrency: 4 })
const first = yield* Effect.race(effectA, effectB)
```

## Structured logging
- Use Effect.logDebug/logInfo/logWarning/logError with concise messages.
- Log identifiers and control flow, not raw payloads or secrets.

## Data modeling
- Use Option for optional data, Either for recoverable errors.
- Prefer branded types for opaque identifiers (e.g., Address).

## When to avoid Effect
- Pure, synchronous transformations can be plain functions.
- Heavy CPU work should be isolated to avoid blocking the event loop; consider worker offload if needed.

End of advanced guidance.
