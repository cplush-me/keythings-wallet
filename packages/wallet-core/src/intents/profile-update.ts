import type { BuildProfileUpdateInput, ProfileUpdateIntent } from '../profile/profile.js';
import { buildProfileUpdateIntent } from '../profile/profile.js';

import type { BuilderPlan } from './builder-plan.js';

export type ProfileUpdateBundle = {
	intent: ProfileUpdateIntent;
	plan: BuilderPlan;
};

export function buildProfileUpdateBundle(input: BuildProfileUpdateInput & { account?: string }): ProfileUpdateBundle {
	const intent = buildProfileUpdateIntent(input);

	const plan: BuilderPlan = {
		v: 1,
		ops: [
			{
				op: 'updateAccounts',
				accountRef: 'account',
				signerRef: 'signer'
			},
			{
				op: 'setInfo',
				accountRef: 'account',
				signerRef: 'signer',
				info: intent.setInfo
			}
		]
	};

	return({ intent, plan });
}
