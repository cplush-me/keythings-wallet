import { Data, Effect, Schema, Either } from 'effect'
import type { KeetaNetworkName } from '@keetanetwork/wallet-core'
import { NETWORK_CHAIN_IDS } from '~/lib/wallet-provider'
import type { SessionControllerService } from '~/background/session-controller-effect'
import {
	getSessionStateEffect,
	sessionControllerLayer,
	switchSessionNetworkEffect
} from '~/background/session-controller-effect'
import { runBackgroundEffect } from '~/background/effect-runtime'
import { userClientRegistry } from '~/background/user-client-registry'

export class NetworkHandlerError extends Data.TaggedError('NetworkHandlerError')<{
	operation: string
	message: string
	cause?: unknown
}> {}

interface NetworkInfo {
	name: KeetaNetworkName
	chainId: string
	displayName: string
	rpcUrl: string
	blockExplorerUrl: string
}

const SwitchNetworkParamsSchema = Schema.Struct({
	network: Schema.Union(Schema.Literal('test'), Schema.Literal('main'))
})

type SwitchNetworkParams = Schema.Schema.Type<typeof SwitchNetworkParamsSchema>

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error) {
		return (error.message)
	}
	if (typeof error === 'string') {
		return (error)
	}
	return ('Unknown error')
}

const buildNetworkInfo = (network: KeetaNetworkName): NetworkInfo => ({
	name: network,
	chainId: NETWORK_CHAIN_IDS[network],
	displayName: network === 'main' ? 'Keeta Main Network' : 'Keeta Test Network',
	rpcUrl: '',
	blockExplorerUrl: network === 'main' ? 'https://explorer.keeta.com' : 'https://explorer.test.keeta.com'
})

const validateSwitchNetworkParams = (
	params: unknown
): Effect.Effect<SwitchNetworkParams, NetworkHandlerError> =>
	Effect.gen(function* () {
		const decoded = Schema.decodeUnknownEither(SwitchNetworkParamsSchema)(params)
		if (Either.isLeft(decoded)) {
			return (yield* Effect.fail(new NetworkHandlerError({
				operation: 'switchNetwork',
				message: 'Invalid network parameter'
			})))
		}

		return (decoded.right)
	})

const getNetworkEffect = (): Effect.Effect<KeetaNetworkName, NetworkHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const state = yield* getSessionStateEffect()

		if (!state.session) {
			return (yield* Effect.fail(new NetworkHandlerError({
				operation: 'getNetwork',
				message: 'No active session'
			})))
		}

		const network = state.session.network
		if (network !== 'test' && network !== 'main') {
			return (yield* Effect.fail(new NetworkHandlerError({
				operation: 'getNetwork',
				message: 'Invalid network in session'
			})))
		}

		return (network)
	}).pipe(
		Effect.mapError((error) =>
			error instanceof NetworkHandlerError
				? error
				: new NetworkHandlerError({
					operation: 'getNetwork',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

const switchNetworkEffect = (
	params: SwitchNetworkParams
): Effect.Effect<NetworkInfo, NetworkHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const validated = yield* validateSwitchNetworkParams(params)
		const currentNetwork = yield* getNetworkEffect()

		if (currentNetwork === validated.network) {
			return (buildNetworkInfo(validated.network))
		}

		yield* switchSessionNetworkEffect(validated.network)
		yield* Effect.sync(() => userClientRegistry.invalidate())

		return (buildNetworkInfo(validated.network))
	}).pipe(
		Effect.mapError((error) =>
			error instanceof NetworkHandlerError
				? error
				: new NetworkHandlerError({
					operation: 'switchNetwork',
					message: getErrorMessage(error),
					cause: error
				})
		)
	)

const getNetworkInfoEffect = (): Effect.Effect<NetworkInfo, NetworkHandlerError, SessionControllerService> =>
	Effect.gen(function* () {
		const network = yield* getNetworkEffect()
		return (buildNetworkInfo(network))
	}).pipe(
		Effect.mapError((error) =>
			new NetworkHandlerError({
				operation: 'getNetworkInfo',
				message: getErrorMessage(error),
				cause: error
			})
		)
	)

export const switchNetworkAsync = async (params: SwitchNetworkParams): Promise<NetworkInfo> => {
	return (await runBackgroundEffect(
		switchNetworkEffect(params).pipe(Effect.provide(sessionControllerLayer))
	))
}

export const getNetworkAsync = async (): Promise<KeetaNetworkName> => {
	return (await runBackgroundEffect(
		getNetworkEffect().pipe(Effect.provide(sessionControllerLayer))
	))
}

export const getNetworkInfoAsync = async (): Promise<NetworkInfo> => {
	return (await runBackgroundEffect(
		getNetworkInfoEffect().pipe(Effect.provide(sessionControllerLayer))
	))
}

export {
	switchNetworkEffect,
	getNetworkEffect,
	getNetworkInfoEffect
}

export type { NetworkInfo, SwitchNetworkParams }
