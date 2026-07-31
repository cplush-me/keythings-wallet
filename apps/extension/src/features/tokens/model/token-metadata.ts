import type * as KeetaNet from '~/lib/platform/keetanet-client';
import { assertCanUpdateTokenInfo } from './token-permissions';
import { assertSignerAccount, type TokenAddress } from '~/lib/keeta-account-types';
import { extractPublishIdentifier } from './token-access-control';
import { readAccountDefaultPermission } from '@keetanetwork/wallet-core';
import { secureLogger } from '~/lib/secure-logger';
import {
	applyBuilderPlan,
	buildTokenUpdateInfoBundle,
	parseTokenMetadataV2
} from '@keetanetwork/wallet-core';
import { Schema, Either } from 'effect';

/**
 * Parsed token metadata structure - V2 aligned with KeetaNet SDK.
 * Uses 'name' for display name and 'ticker' for symbol.
 * Icons: SVG preferred (iconSvg), raster fallback (icon/iconType).
 */
export type ParsedTokenMetadata = {
	/** Schema version */
	v?: '2';
	/** Display name (long form) - V2 uses 'name' not 'displayName' */
	name?: string;
	/** Token ticker/symbol - aligned with SDK naming */
	ticker?: string;
	/** Number of decimal places */
	decimalPlaces?: number;
	/** Access mode */
	accessMode?: 'private' | 'public';
	/** SVG icon string (preferred - vector, scalable, most efficient) */
	iconSvg?: string;
	/** Base64-encoded raster icon (fallback for complex images) */
	icon?: string;
	/** Icon MIME type for raster icon */
	iconType?: string;
	[key: string]: unknown;
};

const ParsedTokenMetadataSchema = Schema.Struct({
	v: Schema.optional(Schema.Literal('2')),
	name: Schema.optional(Schema.String),
	ticker: Schema.optional(Schema.String),
	decimalPlaces: Schema.optional(Schema.Number.pipe(Schema.int())),
	accessMode: Schema.optional(Schema.Union(Schema.Literal('private'), Schema.Literal('public'))),
	iconSvg: Schema.optional(Schema.String),
	icon: Schema.optional(Schema.String),
	iconType: Schema.optional(Schema.String)
});

export function parseTokenMetadata(metadataBase64?: string | null): ParsedTokenMetadata | null {
	const parsed = parseTokenMetadataV2(metadataBase64 ?? undefined);
	if (!parsed) {
		return (null);
	}

	const validated = Schema.validateEither(ParsedTokenMetadataSchema)(parsed);
	return (Either.isRight(validated) ? validated.right : null);
}

/**
 * Update token display name and ticker.
 * @param params.ticker - Token ticker/symbol (aligned with SDK naming)
 */
export async function updateTokenInfo(params: {
	client: KeetaNet.UserClient;
	token: TokenAddress;
	adminAddress: string;
	name: string;
	ticker: string;
}): Promise<string> {
	const { client, token, adminAddress, name, ticker } = params;

	await assertCanUpdateTokenInfo({ client, token, adminAddress });

	const builder = client.initBuilder();

	// CRITICAL: Update accounts context to establish proper permission checks
	const signerAccount = assertSignerAccount(client.account);
	builder.updateAccounts({ signer: signerAccount, account: client.account });

	let accountState: Awaited<ReturnType<KeetaNet.UserClient['state']>> | null = null;
	try {
		accountState = await client.state({ account: token });
	} catch (error) {
		secureLogger.warn('Could not load token state, continuing with defaults:', error);
	}

	const previousMetadataBase64 = accountState?.info?.metadata ?? null;
	const previousDefaultPermInput = readAccountDefaultPermission(accountState?.info);

	const bundle = buildTokenUpdateInfoBundle({
		tokenAddress: token.publicKeyString.get(),
		adminAddress,
		name,
		ticker,
		previousMetadataBase64,
		defaultPermissionInput: previousDefaultPermInput
	});

	applyBuilderPlan(
		builder,
		bundle.plan,
		{ account: client.account, signer: signerAccount, target: token }
	);

	await builder.computeBlocks();
	const publishResult = await client.publishBuilder(builder);
	return(extractPublishIdentifier(publishResult));
}
