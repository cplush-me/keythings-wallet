import { describe, it, expect } from 'vitest'
import { Effect, Fiber } from 'effect'

/**
 * Why the dashboard's token loader hung on its skeletons after a send.
 *
 * The loader set a `loading` flag, then cleared it on the success path and
 * inside `Effect.catchAll`. React interrupts that fiber whenever a dependency
 * changes — and `refetchTokenBalances()` mutates values that are in the
 * effect's own dependency array, so it interrupts itself.
 *
 * `catchAll` handles the failure channel. It does not run on interruption, so
 * the flag was never cleared. These tests pin that distinction, because the fix
 * depends on it.
 */
describe('effect finalizers under interruption', () => {
	it('catchAll does NOT run when a fiber is interrupted', async () => {
		let cleared = false

		const program = Effect.never.pipe(
			Effect.catchAll(() => Effect.sync(() => { cleared = true }))
		)

		const fiber = Effect.runFork(program)
		await Effect.runPromise(Fiber.interrupt(fiber))

		// This is the bug: the handler the loader relied on never fired.
		expect(cleared).toBe(false)
	})

	it('ensuring DOES run when a fiber is interrupted', async () => {
		let cleared = false

		const program = Effect.never.pipe(
			Effect.ensuring(Effect.sync(() => { cleared = true }))
		)

		const fiber = Effect.runFork(program)
		await Effect.runPromise(Fiber.interrupt(fiber))

		expect(cleared).toBe(true)
	})

	it('ensuring also runs on an early return, which catchAll never sees', async () => {
		let cleared = false

		// Mirrors the loader's cached-snapshot path: it returns before reaching
		// any of the code that cleared the flag.
		const program = Effect.gen(function* () {
			yield* Effect.sync(() => void 0)
			return ('early')
		}).pipe(
			Effect.catchAll(() => Effect.sync(() => { cleared = true })),
			Effect.ensuring(Effect.sync(() => { cleared = true }))
		)

		const result = await Effect.runPromise(program)

		expect(result).toBe('early')
		expect(cleared).toBe(true)
	})

	it('ensuring runs on success and on failure too', async () => {
		let successCleared = false
		let failureCleared = false

		await Effect.runPromise(
			Effect.succeed(1).pipe(Effect.ensuring(Effect.sync(() => { successCleared = true })))
		)

		await Effect.runPromise(
			Effect.fail('boom').pipe(
				Effect.ensuring(Effect.sync(() => { failureCleared = true })),
				Effect.catchAll(() => Effect.void)
			)
		)

		expect(successCleared).toBe(true)
		expect(failureCleared).toBe(true)
	})
})
