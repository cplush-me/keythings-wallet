import { z } from 'zod';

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
		defaultPermissionInput?: PermissionFlagNames | z.infer<typeof PermissionsAcceptedInputSchema>;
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

const BuilderPlanUpdateAccountsOpSchema = z.object({
	op: z.literal('updateAccounts'),
	accountRef: z.literal('account'),
	signerRef: z.literal('signer').optional()
});

const BuilderPlanSetInfoOpSchema = z.object({
	op: z.literal('setInfo'),
	accountRef: z.enum(['account', 'target']),
	signerRef: z.literal('signer').optional(),
	info: z.object({
		name: z.string(),
		description: z.string(),
		metadata: z.string(),
		defaultPermissionInput: z.union([
			z.array(z.string()),
			PermissionsAcceptedInputSchema
		]).optional()
	})
});

const BuilderPlanSendOpSchema = z.object({
	op: z.literal('send'),
	toAddress: z.string(),
	tokenAddress: z.string(),
	amount: z.string(),
	memo: z.string().optional(),
	external: z.string().optional()
});

const BuilderPlanUpdatePermissionsOpSchema = z.object({
	op: z.literal('updatePermissions'),
	principalAddress: z.string().optional(),
	principalRef: z.literal('signer').optional(),
	permissions: z.array(z.string()),
	method: z.enum(['ADD', 'SUBTRACT', 'SET']).optional(),
	includeTarget: z.boolean().optional(),
	targetAddress: z.string().optional(),
	accountRef: z.enum(['account', 'target'])
});

const BuilderPlanGenerateIdentifierOpSchema = z.object({
	op: z.literal('generateIdentifier'),
	algorithm: z.enum(['TOKEN', 'STORAGE'])
});

const BuilderPlanComputeBlocksOpSchema = z.object({
	op: z.literal('computeBlocks')
});

const BuilderPlanModifyTokenSupplyOpSchema = z.object({
	op: z.literal('modifyTokenSupply'),
	amount: z.string(),
	accountRef: z.enum(['account', 'target'])
});

const BuilderPlanOpSchema = z.discriminatedUnion('op', [
	BuilderPlanUpdateAccountsOpSchema,
	BuilderPlanSetInfoOpSchema,
	BuilderPlanSendOpSchema,
	BuilderPlanUpdatePermissionsOpSchema,
	BuilderPlanGenerateIdentifierOpSchema,
	BuilderPlanComputeBlocksOpSchema,
	BuilderPlanModifyTokenSupplyOpSchema
]);

export const BuilderPlanSchema = z.object({
	v: z.literal(1),
	ops: z.array(BuilderPlanOpSchema)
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

const AmountStringSchema = z.string().regex(/^-?\d+$/, 'Amount must be a base-10 integer string');

const resolveAmountBigInt = (value: string): bigint => {
	const parsed = AmountStringSchema.safeParse(value);
	if (!parsed.success) {
		throw (new Error('Amount is invalid'));
	}
	try {
		return (BigInt(parsed.data));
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
	const validated = BuilderPlanSchema.safeParse(plan);
	if (!validated.success) {
		throw (new Error('Invalid builder plan'));
	}

	for (const operation of validated.data.ops) {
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
					const tupleParsed = PermissionsAcceptedInputSchema.safeParse(operation.info.defaultPermissionInput);
					if (tupleParsed.success) {
						const tupleFlags = tupleParsed.data[0];
						const offsets = tupleParsed.data[1];
						const emptyFlags: PermissionFlagNames = [];
						const flags = tupleFlags.length === 0
							? emptyFlags
							: (toPermissionFlagNames(tupleFlags) ?? fallbackFlags);
						return (ensurePermissions([flags, offsets]));
					}

					const flagsParsed = z.array(z.string()).safeParse(operation.info.defaultPermissionInput);
					if (flagsParsed.success) {
						const rawFlags = flagsParsed.data;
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
					if (!operation.targetAddress) {
						throw (new Error('Builder plan requires targetAddress but none provided'));
					}

					const account = Account.fromPublicKeyString(operation.targetAddress);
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
	const validated = BuilderPlanSchema.safeParse(plan);
	if (!validated.success) {
		throw (new Error('Invalid builder plan'));
	}

	const state: BuilderPlanContext<GenericAccount, TSigner> = { ...context };
	let pendingGenerated: unknown = null;

	for (const operation of validated.data.ops) {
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
					const tupleParsed = PermissionsAcceptedInputSchema.safeParse(operation.info.defaultPermissionInput);
					if (tupleParsed.success) {
						const tupleFlags = tupleParsed.data[0];
						const offsets = tupleParsed.data[1];
						const emptyFlags: PermissionFlagNames = [];
						const flags = tupleFlags.length === 0
							? emptyFlags
							: (toPermissionFlagNames(tupleFlags) ?? fallbackFlags);
						return (ensurePermissions([flags, offsets]));
					}

					const flagsParsed = z.array(z.string()).safeParse(operation.info.defaultPermissionInput);
					if (flagsParsed.success) {
						const rawFlags = flagsParsed.data;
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
					if (!operation.targetAddress) {
						throw (new Error('Builder plan requires targetAddress but none provided'));
					}
					const account = Account.fromPublicKeyString(operation.targetAddress);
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
