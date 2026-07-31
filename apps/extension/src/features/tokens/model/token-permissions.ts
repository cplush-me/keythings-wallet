import type * as KeetaNet from '~/lib/platform/keetanet-client';
import type { TokenAddress } from '~/lib/keeta-account-types';
import { Schema, Either } from 'effect';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';

export type TokenPermissionSummary = {
	hasPermissions: boolean;
	permissions: string[];
	isOwner: boolean;
	isAdmin: boolean;
	canUpdateInfo: boolean;
	error?: string;
};

const TokenAclSchema = Schema.Struct({
	principal: Schema.Struct({
		publicKeyString: Schema.Unknown
	}),
	permissions: Schema.optional(Schema.Struct({
		base: Schema.optional(Schema.Struct({
			flags: Schema.optional(Schema.Array(Schema.String))
		}))
	}))
});

type TokenAcl = Schema.Schema.Type<typeof TokenAclSchema>;

const PermissionFlagsArraySchema = Schema.Array(Schema.String);

export async function getTokenPermissionSummary(params: {
	client: KeetaNet.UserClient;
	token: TokenAddress;
	accountAddress: string;
}): Promise<TokenPermissionSummary> {
	const { client, token, accountAddress } = params;

	try {
		const acls = await client.listACLsByEntity({ account: token });
		const parsedAcls: TokenAcl[] = [];
		for (const acl of acls) {
			const result = Schema.validateEither(TokenAclSchema)(acl);
			if (Either.isRight(result)) {
				parsedAcls.push(result.right);
			}
		}

		const accountACL = parsedAcls.find((acl: TokenAcl) => {
			try {
				const pkString = normalizeAccountPublicKey(acl.principal.publicKeyString);
				return (pkString === accountAddress);
			} catch {
				return (false);
			}
		});

		if (!accountACL) {
			return({
				hasPermissions: false,
				permissions: [],
				isOwner: false,
				isAdmin: false,
				canUpdateInfo: false,
				error: `Account ${accountAddress} does not have any permissions on token ${token.publicKeyString.get()}`
			});
		}

		const flagsResult = Schema.validateEither(PermissionFlagsArraySchema)(accountACL.permissions?.base?.flags ?? []);
		const permissions = Either.isRight(flagsResult) ? flagsResult.right : [];

		if (permissions.length === 0) {
			return({
				hasPermissions: false,
				permissions: [],
				isOwner: false,
				isAdmin: false,
				canUpdateInfo: false,
				error: `Account ${accountAddress} does not have any permissions on token ${token.publicKeyString.get()}`
			});
		}

		const isOwner = permissions.includes('OWNER');
		const isAdmin = permissions.includes('ADMIN');
		const canUpdateInfo = permissions.includes('UPDATE_INFO');

		return({
			hasPermissions: true,
			permissions: [...permissions],
			isOwner,
			isAdmin,
			canUpdateInfo
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		return({
			hasPermissions: false,
			permissions: [],
			isOwner: false,
			isAdmin: false,
			canUpdateInfo: false,
			error: `Failed to check permissions: ${message}`
		});
	}
}

export async function assertCanUpdateTokenInfo(params: {
	client: KeetaNet.UserClient;
	token: TokenAddress;
	adminAddress: string;
}): Promise<void> {
	const summary = await getTokenPermissionSummary({
		client: params.client,
		token: params.token,
		accountAddress: params.adminAddress
	});

	if (!summary.hasPermissions || (!summary.isAdmin && !summary.isOwner && !summary.canUpdateInfo)) {
		const baseMessage = summary.error ??
      `Account ${params.adminAddress} does not have ADMIN, OWNER, or UPDATE_INFO permissions on token ${params.token.publicKeyString.get()}. Required permissions: [ADMIN, OWNER, or UPDATE_INFO]`;
		throw(new Error(`Permission denied: ${baseMessage}`));
	}

}

// TODO(keeta-sdk-service-cleanup): Replace manual ACL parsing once the SDK
// exposes typed helpers for `listACLsByPrincipalWithInfo`. Track this with the
// SDK team to guarantee downstream utilities stay type-safe.
