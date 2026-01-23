import { Schema, Either } from 'effect';

import {
	Account,
	AdjustMethod,
	ensurePermissions,
	Permissions,
	PermissionsAcceptedInputSchema,
	toPermissionFlagNames,
	type PermissionFlagNames,
	type PermissionsInstance
} from '../keeta-sdk.js';

import type { GenericAccount, TokenAddress } from '../keeta-sdk.js';
import { resolveSendPlanAccounts } from './send.js';

export type BuilderPlanUpdateAccountsOp = {
	op: 'updateAccounts';
	accountRef: 'account';
	signerRef?: 'signer';
};

export type BuilderPlanSetInfoOp = {
	op: 'setInfo';
	accountRef: 'account' | 'target';
	signerRef?: 'signer';
	info: {
		name: string;
		description: string;
		metadata: string;
		defaultPermissionInput?: PermissionFlagNames | Schema.Schema.Type<typeof PermissionsAcceptedInputSchema>;
	};
};

export type BuilderPlanSendOp = {
	op: 'send';
	toAddress: string;
	tokenAddress: string;
	amount: string;
	memo?: string;
	external?: string;
};

export type BuilderPlanUpdatePermissionsOp = {
	op: 'updatePermissions';
	principalAddress?: string;
	principalRef?: 'signer';
	permissions: string[];
	method?: 'ADD' | 'SUBTRACT' | 'SET';
	includeTarget?: boolean;
	targetAddress?: string;
	accountRef: 'account' | 'target';
};

export type BuilderPlanGenerateIdentifierOp = {
	op: 'generateIdentifier';
	algorithm: 'TOKEN' | 'STORAGE';
};

export type BuilderPlanComputeBlocksOp = {
	op: 'computeBlocks';
};

export type BuilderPlanModifyTokenSupplyOp = {
	op: 'modifyTokenSupply';
	amount: string;
	accountRef: 'account' | 'target';
};

export type BuilderPlanOp =
	| BuilderPlanUpdateAccountsOp
	| BuilderPlanSetInfoOp
	| BuilderPlanSendOp
	| BuilderPlanUpdatePermissionsOp
	| BuilderPlanGenerateIdentifierOp
	| BuilderPlanComputeBlocksOp
	| BuilderPlanModifyTokenSupplyOp;

export type BuilderPlan = {
	v: 1;
	ops: BuilderPlanOp[];
};

const BuilderPlanUpdateAccountsOpSchema = Schema.Struct({
	op: Schema.Literal('updateAccounts'),
	accountRef: Schema.Literal('account'),
	signerRef: Schema.optional(Schema.Literal('signer'))
});

const BuilderPlanSetInfoOpSchema = Schema.Struct({
	op: Schema.Literal('setInfo'),
	accountRef: Schema.Union(Schema.Literal('account'), Schema.Literal('target')),
	signerRef: Schema.optional(Schema.Literal('signer')),
	info: Schema.Struct({
		name: Schema.String,
		description: Schema.String,
		metadata: Schema.String,
		defaultPermissionInput: Schema.optional(Schema.Union(
			Schema.Array(Schema.String),
			PermissionsAcceptedInputSchema
		))
	})
});

const BuilderPlanSendOpSchema = Schema.Struct({
	op: Schema.Literal('send'),
	toAddress: Schema.String,
	tokenAddress: Schema.String,
	amount: Schema.String,
	memo: Schema.optional(Schema.String),
	external: Schema.optional(Schema.String)
});

const BuilderPlanUpdatePermissionsOpSchema = Schema.Struct({
	op: Schema.Literal('updatePermissions'),
	principalAddress: Schema.optional(Schema.String),
	principalRef: Schema.optional(Schema.Literal('signer')),
	permissions: Schema.Array(Schema.String),
	method: Schema.optional(Schema.Union(Schema.Literal('ADD'), Schema.Literal('SUBTRACT'), Schema.Literal('SET'))),
	includeTarget: Schema.optional(Schema.Boolean),
	targetAddress: Schema.optional(Schema.String),
	accountRef: Schema.Union(Schema.Literal('account'), Schema.Literal('target'))
});

const BuilderPlanGenerateIdentifierOpSchema = Schema.Struct({
	op: Schema.Literal('generateIdentifier'),
	algorithm: Schema.Union(Schema.Literal('TOKEN'), Schema.Literal('STORAGE'))
});

const BuilderPlanComputeBlocksOpSchema = Schema.Struct({
	op: Schema.Literal('computeBlocks')
});

const BuilderPlanModifyTokenSupplyOpSchema = Schema.Struct({
	op: Schema.Literal('modifyTokenSupply'),
	amount: Schema.String,
	accountRef: Schema.Union(Schema.Literal('account'), Schema.Literal('target'))
});

const BuilderPlanOpSchema = Schema.Union(
	BuilderPlanUpdateAccountsOpSchema,
	BuilderPlanSetInfoOpSchema,
	BuilderPlanSendOpSchema,
	BuilderPlanUpdatePermissionsOpSchema,
	BuilderPlanGenerateIdentifierOpSchema,
	BuilderPlanComputeBlocksOpSchema,
	BuilderPlanModifyTokenSupplyOpSchema
);

export const BuilderPlanSchema = Schema.Struct({
	v: Schema.Literal(1),
	ops: Schema.Array(BuilderPlanOpSchema)
});

export type BuilderPlanContext<TAccount, TSigner = TAccount> = {
	account: TAccount;
	signer?: TSigner;
	target?: TAccount;
};

type AdjustMethodValue = (typeof AdjustMethod)[keyof typeof AdjustMethod];
type IdentifierAlgorithmValue = (typeof Account.AccountKeyAlgorithm)[
	| 'NETWORK'
	| 'TOKEN'
	| 'STORAGE'
	| 'MULTISIG'
];

export interface BuilderPlanApplier<TAccount, TSigner = TAccount> {
	updateAccounts?: (options: Partial<{ account: TAccount; signer: TSigner }>) => void;
	setInfo?: (
		info: { name: string; description: string; metadata: string; defaultPermission?: PermissionsInstance },
		options: Partial<{ account: TAccount; signer: TSigner }>
	) => void;
	send?: (recipient: GenericAccount, value: bigint, token: TokenAddress, external?: string) => void;
	generateIdentifier?: (
		algorithm: IdentifierAlgorithmValue,
		options?: Partial<{ account: TAccount; signer: TSigner }>
	) => unknown;
	computeBlocks?: () => Promise<unknown>;
	modifyTokenSupply?: (value: bigint, options?: Partial<{ account: TAccount; signer: TSigner }>) => void;
	updatePermissions?: (
		principal: GenericAccount,
		permissions: PermissionsInstance,
		target?: GenericAccount,
		method?: AdjustMethodValue,
		options?: Partial<{ account: TAccount; signer: TSigner }>
	) => void;
};

const AmountStringSchema = Schema.String.pipe(Schema.pattern(/^-?\d+$/));

const resolveAmountBigInt = (value: string): bigint => {
	const parsed = Schema.decodeUnknownEither(AmountStringSchema)(value);
	if (Either.isLeft(parsed)) {
		throw (new Error('Amount is invalid'));
	}
	try {
		return (BigInt(parsed.right));
	} catch {
		throw (new Error('Amount is invalid'));
	}
};

const isAccountInstance = (value: unknown): value is GenericAccount =>
	(Account.isInstance?.(value) ?? false);

const extractGeneratedAccount = (pending: unknown): GenericAccount | null => {
	if (!pending) {
		return (null);
	}

	if (isAccountInstance(pending)) {
		return (pending);
	}

	if (typeof pending === 'object' && pending !== null) {
		const maybeAccount: unknown = Reflect.get(pending, 'account');
		if (isAccountInstance(maybeAccount)) {
			return (maybeAccount);
		}
	}

	return (null);
};

export function applyBuilderPlan<TAccount, TSigner = TAccount>(
	builder: BuilderPlanApplier<TAccount, TSigner>,
	plan: BuilderPlan,
	context: BuilderPlanContext<TAccount, TSigner>
): void {
	const validated = Schema.decodeUnknownEither(BuilderPlanSchema)(plan);
	if (Either.isLeft(validated)) {
		throw (new Error('Invalid builder plan'));
	}

	for (const operation of validated.right.ops) {
		switch (operation.op) {
			case 'updateAccounts': {
				if (typeof builder.updateAccounts !== 'function') {
					throw (new Error('Builder does not support updateAccounts'));
				}
				const signer = operation.signerRef ? context.signer : undefined;
				builder.updateAccounts({ account: context.account, signer });
				break;
			}
			case 'setInfo': {
				if (typeof builder.setInfo !== 'function') {
					throw (new Error('Builder does not support setInfo'));
				}
				const signer = operation.signerRef ? context.signer : undefined;

				const resolveAccount = (): TAccount => {
					if (operation.accountRef === 'account') {
						return (context.account);
					}
					if (!context.target) {
						throw (new Error('Builder plan requires target account but none provided'));
					}
					return (context.target);
				};

				const defaultPermission = (() => {
					if (operation.info.defaultPermissionInput === undefined) {
						return (undefined);
					}

					const fallbackFlags: PermissionFlagNames = ['ACCESS'];
					const tupleParsed = Schema.decodeUnknownEither(PermissionsAcceptedInputSchema)(operation.info.defaultPermissionInput);
					if (Either.isRight(tupleParsed)) {
						const tupleFlags = tupleParsed.right[0];
						const offsets = tupleParsed.right[1];
						const emptyFlags: PermissionFlagNames = [];
						const flags = tupleFlags.length === 0
							? emptyFlags
							: (toPermissionFlagNames(tupleFlags) ?? fallbackFlags);
						return (ensurePermissions([flags, offsets] as any));
					}

					const flagsParsed = Schema.decodeUnknownEither(Schema.Array(Schema.String))(operation.info.defaultPermissionInput);
					if (Either.isRight(flagsParsed)) {
						const rawFlags = flagsParsed.right;
						if (rawFlags.length === 0) {
							const emptyFlags: PermissionFlagNames = [];
							return (ensurePermissions(emptyFlags));
						}
						return (ensurePermissions(toPermissionFlagNames(rawFlags) ?? fallbackFlags));
					}

					return (ensurePermissions(fallbackFlags));
				})();

				builder.setInfo(
					{
						name: operation.info.name,
						description: operation.info.description,
						metadata: operation.info.metadata,
						defaultPermission
					},
					{ account: resolveAccount(), signer }
				);
				break;
			}
			case 'send': {
				if (typeof builder.send !== 'function') {
					throw (new Error('Builder does not support send'));
				}

				const { recipient, token, amount } = resolveSendPlanAccounts({
					toAddress: operation.toAddress,
					tokenAddress: operation.tokenAddress,
					amount: operation.amount
				});

				const isBuilderWithMemo = (v: unknown): v is { setMemo(memo: string): void } =>
					typeof v === 'object' && v !== null && 'setMemo' in v;

				const fourthArg = (!isBuilderWithMemo(builder) && operation.memo) ? operation.memo : operation.external;
				builder.send(recipient, amount, token, fourthArg);

				if (operation.memo && isBuilderWithMemo(builder)) {
					builder.setMemo(operation.memo);
				}
				break;
			}
			case 'updatePermissions': {
				if (typeof builder.updatePermissions !== 'function') {
					throw (new Error('Builder does not support updatePermissions'));
				}

				const principal = (() => {
					if (operation.principalRef === 'signer') {
						const signer = context.signer;
						if (!signer) {
							throw (new Error('Builder plan requires signer principal but none provided'));
						}

						const isGenericAccount = (v: unknown): v is GenericAccount =>
							(Account.isInstance?.(v) ?? false);

						if (!isGenericAccount(signer)) {
							throw (new Error('Builder plan signer principal is invalid'));
						}
						return (signer);
					}
					const address = operation.principalAddress?.trim();
					if (!address) {
						throw (new Error('Builder plan requires principalAddress but none provided'));
					}

					const account = Account.fromPublicKeyString(address);
					const isGenericAccount = (v: unknown): v is GenericAccount => true;
					if (isGenericAccount(account)) {
						return (account);
					}
					throw (new Error('Failed to derive account from principalAddress'));
				})();
				const permissionFlags = toPermissionFlagNames(operation.permissions) ?? [];
				const permissionSet = new Permissions(permissionFlags);

				const target = (() => {
					if (!operation.includeTarget) {
						return (undefined);
					}
					const address = operation.targetAddress?.trim();
					if (!address) {
						// In sync mode, callers can still supply a target via the plan context.
						if (context.target && (Account.isInstance?.(context.target) ?? false)) {
							try {
								globalThis.console?.log?.('[builder-plan] updatePermissions using context.target', {
									accountRef: operation.accountRef,
									principalRef: operation.principalRef,
									permissions: operation.permissions
								});
							} catch {
								// ignore logging failures
							}
							return (context.target as unknown as GenericAccount);
						}
						throw (new Error('Builder plan requires targetAddress but none provided'));
					}

					const account = Account.fromPublicKeyString(address);
					const isGenericAccount = (v: unknown): v is GenericAccount => true;
					if (isGenericAccount(account)) {
						return (account);
					}
					return (undefined);
				})();

				const resolvedMethod = (() => {
					switch (operation.method) {
						case 'SET':
							return (AdjustMethod.SET);
						case 'SUBTRACT':
							return (AdjustMethod.SUBTRACT);
						case 'ADD':
						default:
							return (AdjustMethod.ADD);
					}
				})();

				const optionsAccount = operation.accountRef === 'target' ? context.target : context.account;
				if (operation.accountRef === 'target' && !context.target) {
					throw (new Error('Builder plan requires target account but none provided'));
				}

				builder.updatePermissions(
					principal,
					permissionSet,
					target,
					resolvedMethod,
					{ account: optionsAccount, signer: context.signer }
				);
				break;
			}
			case 'generateIdentifier':
			case 'computeBlocks':
			case 'modifyTokenSupply': {
				throw (new Error('Builder plan contains async-only operations. Use applyBuilderPlanAsync.'));
			}
			default: {
				const exhaustive: never = operation;
				throw (new Error(`Unsupported builder plan op: ${String(exhaustive)}`));
			}
		}
	}
}

export async function applyBuilderPlanAsync<TSigner = GenericAccount>(
	builder: BuilderPlanApplier<GenericAccount, TSigner>,
	plan: BuilderPlan,
	context: BuilderPlanContext<GenericAccount, TSigner>
): Promise<BuilderPlanContext<GenericAccount, TSigner>> {
	const decoded = Schema.decodeUnknownEither(BuilderPlanSchema)(plan);
	if (Either.isLeft(decoded)) {
		throw (new Error('Invalid builder plan'));
	}

	const state: BuilderPlanContext<GenericAccount, TSigner> = { ...context };
	let pendingGenerated: unknown = null;

	for (const operation of decoded.right.ops) {
		switch (operation.op) {
			case 'updateAccounts': {
				if (typeof builder.updateAccounts !== 'function') {
					throw (new Error('Builder does not support updateAccounts'));
				}
				const signer = operation.signerRef ? state.signer : undefined;
				builder.updateAccounts({ account: state.account, signer });
				break;
			}
			case 'generateIdentifier': {
				if (typeof builder.generateIdentifier !== 'function') {
					throw (new Error('Builder does not support generateIdentifier'));
				}

				const algorithm = operation.algorithm === 'STORAGE'
					? Account.AccountKeyAlgorithm.STORAGE
					: Account.AccountKeyAlgorithm.TOKEN;

				pendingGenerated = builder.generateIdentifier(algorithm, {
					account: state.account,
					signer: state.signer
				});
				break;
			}
			case 'computeBlocks': {
				if (typeof builder.computeBlocks !== 'function') {
					throw (new Error('Builder does not support computeBlocks'));
				}
				await builder.computeBlocks();
				const generated = extractGeneratedAccount(pendingGenerated);
				if (generated) {
					state.target = generated;
					pendingGenerated = null;
				}
				break;
			}
			case 'setInfo': {
				if (typeof builder.setInfo !== 'function') {
					throw (new Error('Builder does not support setInfo'));
				}
				const signer = operation.signerRef ? state.signer : undefined;

				const account = operation.accountRef === 'target' ? state.target : state.account;
				if (!account) {
					throw (new Error('Builder plan requires target account but none provided'));
				}

				const defaultPermission = (() => {
					if (operation.info.defaultPermissionInput === undefined) {
						return (undefined);
					}

					const fallbackFlags: PermissionFlagNames = ['ACCESS'];
					const tupleParsed = Schema.decodeUnknownEither(PermissionsAcceptedInputSchema)(operation.info.defaultPermissionInput);
					if (Either.isRight(tupleParsed)) {
						const tupleFlags = tupleParsed.right[0];
						const offsets = tupleParsed.right[1];
						const emptyFlags: PermissionFlagNames = [];
						const flags = tupleFlags.length === 0
							? emptyFlags
							: (toPermissionFlagNames(tupleFlags) ?? fallbackFlags);
						return (ensurePermissions([flags, offsets] as any));
					}

					const flagsParsed = Schema.decodeUnknownEither(Schema.Array(Schema.String))(operation.info.defaultPermissionInput);
					if (Either.isRight(flagsParsed)) {
						const rawFlags = flagsParsed.right;
						if (rawFlags.length === 0) {
							const emptyFlags: PermissionFlagNames = [];
							return (ensurePermissions(emptyFlags));
						}
						return (ensurePermissions(toPermissionFlagNames(rawFlags) ?? fallbackFlags));
					}

					return (ensurePermissions(fallbackFlags));
				})();

				builder.setInfo(
					{
						name: operation.info.name,
						description: operation.info.description,
						metadata: operation.info.metadata,
						defaultPermission
					},
					{ account, signer }
				);
				break;
			}
			case 'modifyTokenSupply': {
				if (typeof builder.modifyTokenSupply !== 'function') {
					throw (new Error('Builder does not support modifyTokenSupply'));
				}

				const account = operation.accountRef === 'target' ? state.target : state.account;
				if (!account) {
					throw (new Error('Builder plan requires target account but none provided'));
				}
				builder.modifyTokenSupply(resolveAmountBigInt(operation.amount), {
					account,
					signer: state.signer
				});
				break;
			}
			case 'send': {
				if (typeof builder.send !== 'function') {
					throw (new Error('Builder does not support send'));
				}

				const { recipient, token, amount } = resolveSendPlanAccounts({
					toAddress: operation.toAddress,
					tokenAddress: operation.tokenAddress,
					amount: operation.amount
				});

				const isBuilderWithMemo = (v: unknown): v is { setMemo(memo: string): void } =>
					typeof v === 'object' && v !== null && 'setMemo' in v;

				const fourthArg = (!isBuilderWithMemo(builder) && operation.memo) ? operation.memo : operation.external;
				builder.send(recipient, amount, token, fourthArg);

				if (operation.memo && isBuilderWithMemo(builder)) {
					builder.setMemo(operation.memo);
				}
				break;
			}
			case 'updatePermissions': {
				if (typeof builder.updatePermissions !== 'function') {
					throw (new Error('Builder does not support updatePermissions'));
				}

				const principal = (() => {
					if (operation.principalRef === 'signer') {
						const signer = state.signer;
						if (!signer) {
							throw (new Error('Builder plan requires signer principal but none provided'));
						}
						const isGenericAccount = (v: unknown): v is GenericAccount =>
							(Account.isInstance?.(v) ?? false);

						if (!isGenericAccount(signer)) {
							throw (new Error('Builder plan signer principal is invalid'));
						}
						return (signer);
					}
					const address = operation.principalAddress?.trim();
					if (!address) {
						throw (new Error('Builder plan requires principalAddress but none provided'));
					}
					const account = Account.fromPublicKeyString(address);
					const isGenericAccount = (v: unknown): v is GenericAccount => true;
					if (isGenericAccount(account)) {
						return (account);
					}
					throw (new Error('Failed to derive account from principalAddress'));
				})();
				const permissionFlags = toPermissionFlagNames(operation.permissions) ?? [];
				const permissionSet = new Permissions(permissionFlags);

				const target = (() => {
					if (!operation.includeTarget) {
						return (undefined);
					}
					const address = operation.targetAddress?.trim();
					if (address) {
						const account = Account.fromPublicKeyString(address);
						const isGenericAccount = (v: unknown): v is GenericAccount => true;
						if (isGenericAccount(account)) {
							return (account);
						}
						return (undefined);
					}

					// Allow callers to reference the generated target in the plan context.
					// This is needed for flows that create an identifier and then update its permissions.
					if (state.target) {
						try {
							globalThis.console?.log?.('[builder-plan] updatePermissions using state.target', {
								accountRef: operation.accountRef,
								principalRef: operation.principalRef,
								permissions: operation.permissions
							});
						} catch {
							// ignore logging failures
						}
						return (state.target);
					}

					throw (new Error('Builder plan requires targetAddress or generated target but none provided'));
				})();

				const resolvedMethod = (() => {
					switch (operation.method) {
						case 'SET':
							return (AdjustMethod.SET);
						case 'SUBTRACT':
							return (AdjustMethod.SUBTRACT);
						case 'ADD':
						default:
							return (AdjustMethod.ADD);
					}
				})();

				const optionsAccount = operation.accountRef === 'target' ? state.target : state.account;
				if (!optionsAccount) {
					throw (new Error('Builder plan requires target account but none provided'));
				}

				builder.updatePermissions(
					principal,
					permissionSet,
					target,
					resolvedMethod,
					{ account: optionsAccount, signer: state.signer }
				);
				break;
			}
			default: {
				const exhaustive: never = operation;
				throw (new Error(`Unsupported builder plan op: ${String(exhaustive)}`));
			}
		}
	}

	return (state);
}
