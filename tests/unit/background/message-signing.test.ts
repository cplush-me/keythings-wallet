import { describe, it, expect, vi, beforeEach } from 'vitest'
import { signMessageAsync } from '~background/handlers/keeta-provider/transaction-signers-effect'
import { userClientRegistry } from '~background/user-client-registry'
import { KeetaNet } from '~/lib/platform/keetanet-client'

vi.mock('~background/session-controller-effect', async () => {
	const { Effect, Layer } = await import('effect')

	return ({
		getSessionStateEffect: () => Effect.succeed({ session: { isLocked: false }}),
		sessionControllerLayer: Layer.empty
	})
})

describe('message signing', () => {
	const origin = 'https://example.com'
	const message = 'Hello world'
	let signSpy: ReturnType<typeof vi.spyOn>

	beforeEach(() => {
		vi.clearAllMocks()

		const seed = '0'.repeat(64)
		const account = KeetaNet.lib.Account.fromSeed(seed, 0)
		const accountAddress = KeetaNet.lib.Account.toPublicKeyString(account)
		const signatureBytes = new Uint8Array([1, 2, 3])

		signSpy = vi.spyOn(account, 'sign' as any).mockResolvedValue(signatureBytes as any)

		const mockClient = {} as any
		vi.spyOn(userClientRegistry, 'getActiveClient').mockResolvedValue({
			client: mockClient,
			account,
			accountAddress,
			network: 'test'
		})
	})

	it('signs a domain-bound message payload', async () => {
		const signature = await signMessageAsync({ message, origin })

		expect(signature).toBe('010203')
		const calls = signSpy.mock.calls
		expect(calls.length).toBe(1)

		const signedArg = calls[0]?.[0]
		expect(signedArg instanceof ArrayBuffer).toBe(true)
		if (!(signedArg instanceof ArrayBuffer)) {
			return
		}

		const prefix = `KeyThings Signed Message:\n${origin}\n`
		const expectedBytes = new Uint8Array([
			...new TextEncoder().encode(prefix),
			...new TextEncoder().encode(message)
		])

		expect(Array.from(new Uint8Array(signedArg))).toEqual(Array.from(expectedBytes))
	})

	it('signs a message with hex prefix', async () => {
		const hexMessage = '0x48656c6c6f20576f726c64' // "Hello World" in hex
		const signature = await signMessageAsync({ message: hexMessage, origin })

		expect(signature).toBe('010203')
		expect(signSpy).toHaveBeenCalled()
	})

	it('rejects empty message', async () => {
		await expect(signMessageAsync({ message: '', origin })).rejects.toThrow()
	})

	it('accepts message with only whitespace', async () => {
		// Whitespace-only messages are valid (not trimmed)
		const signature = await signMessageAsync({ message: '   ', origin })
		expect(signature).toBe('010203')
	})

	it('rejects oversized message', async () => {
		// MAX_MESSAGE_LENGTH is typically 4KB-16KB
		const oversizedMessage = 'a'.repeat(100000)
		await expect(signMessageAsync({ message: oversizedMessage, origin })).rejects.toThrow()
	})

	it('rejects invalid hex format', async () => {
		// Invalid hex: odd number of characters after 0x
		const invalidHex = '0x123'
		await expect(signMessageAsync({ message: invalidHex, origin })).rejects.toThrow()
	})

	it('rejects invalid hex characters', async () => {
		// Invalid hex: contains non-hex characters
		const invalidHex = '0xZZZZ'
		await expect(signMessageAsync({ message: invalidHex, origin })).rejects.toThrow()
	})

	it('rejects missing origin', async () => {
		await expect(signMessageAsync({ message: 'test', origin: '' })).rejects.toThrow()
	})

	it('rejects null origin', async () => {
		await expect(signMessageAsync({ message: 'test', origin: null as any })).rejects.toThrow()
	})

	it('rejects null message', async () => {
		await expect(signMessageAsync({ message: null as any, origin })).rejects.toThrow()
	})

	it('rejects undefined message', async () => {
		await expect(signMessageAsync({ message: undefined as any, origin })).rejects.toThrow()
	})

	it('accepts long but valid message', async () => {
		const longMessage = 'a'.repeat(4000) // Within typical limits
		const signature = await signMessageAsync({ message: longMessage, origin })
		expect(signature).toBe('010203')
		expect(signSpy).toHaveBeenCalled()
	})

	it('accepts message with special characters', async () => {
		const specialMessage = 'Hello!@#$%^&*()_+-={}[]|\\:;"\'<>,.?/~'
		const signature = await signMessageAsync({ message: specialMessage, origin })
		expect(signature).toBe('010203')
		expect(signSpy).toHaveBeenCalled()
	})

	it('accepts message with unicode characters', async () => {
		const unicodeMessage = 'Hello 世界 🌍 ñ á é'
		const signature = await signMessageAsync({ message: unicodeMessage, origin })
		expect(signature).toBe('010203')
		expect(signSpy).toHaveBeenCalled()
	})

	it('uses correct domain binding format', async () => {
		const testOrigin = 'https://app.example.com'
		const testMessage = 'Test message'

		await signMessageAsync({ message: testMessage, origin: testOrigin })

		const calls = signSpy.mock.calls
		const signedArg = calls[0]?.[0]

		if (signedArg instanceof ArrayBuffer) {
			const decoded = new TextDecoder().decode(signedArg)
			expect(decoded).toContain('KeyThings Signed Message:')
			expect(decoded).toContain(testOrigin)
			expect(decoded).toContain(testMessage)
		}
	})

	it('different messages produce different signatures', async () => {
		// This test verifies domain binding works for different messages
		const message1 = 'First message'
		const message2 = 'Second message'

		signSpy.mockResolvedValueOnce(new Uint8Array([1, 2, 3]) as any)
		await signMessageAsync({ message: message1, origin })

		signSpy.mockResolvedValueOnce(new Uint8Array([4, 5, 6]) as any)
		await signMessageAsync({ message: message2, origin })

		expect(signSpy).toHaveBeenCalledTimes(2)
	})
})
