import React from 'react';
import { Wallet } from 'lucide-react';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { useContactProfile } from '~/lib/profile-cache';

const shortAddress = (value: string): string =>
	value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

interface ReviewAddressDisplayProps {
	client: KeetaNet.UserClient | null;
	address: string | null;
	fallbackName?: string;
	network?: string;
}

export const ReviewAddressDisplay: React.FC<ReviewAddressDisplayProps> = ({
	client,
	address,
	fallbackName,
	network
}) => {
	const profile = useContactProfile(client, address ?? '', network);

	const displayName = (profile?.displayName && profile.displayName !== 'Anonymous')
		? profile.displayName
		: (fallbackName || (address ? shortAddress(address) : 'Unknown'));

	const avatarUrl = profile?.avatar
		? (profile.avatar.format === 'svg'
			? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
			: `data:image/webp;base64,${profile.avatar.data}`)
		: null;

	return (
		<div className="send-review-address-row">
			<div className="send-review-info">
				<span className="send-review-name" title={displayName}>{displayName}</span>
				<div className="send-review-short-address">
					<Wallet size={12} className="send-review-address-icon" />
					<span>{address ? shortAddress(address) : 'N/A'}</span>
				</div>
			</div>
			<div className="send-review-avatar">
				{avatarUrl ? (
					<img src={avatarUrl} alt="" className="send-review-avatar-image" />
				) : (
					<div className="send-review-avatar-placeholder">
						<Wallet size={20} />
					</div>
				)}
			</div>
		</div>
	);
};
