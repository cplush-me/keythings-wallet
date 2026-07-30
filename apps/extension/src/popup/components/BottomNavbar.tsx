import React from 'react';
import { History, Home, Inbox, PlugZap, User } from 'lucide-react';
import { Button } from '@keythings/extension-ui';

export type BottomNavView = 'home' | 'connections' | 'inbox' | 'history' | 'profile';

interface BottomNavbarProps {
	activeView: string;
	onNavigate: (view: BottomNavView) => void;
	historyUnseenCount?: number;
	connectionsCount?: number;
	inboxUnreadCount?: number;
}

const clampCount = (value: number | undefined): number =>
	typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;

const badgeLabel = (count: number): string => (count > 9 ? '9+' : String(count));

const BottomNavbar: React.FC<BottomNavbarProps> = ({
	activeView,
	onNavigate,
	historyUnseenCount = 0,
	connectionsCount = 0,
	inboxUnreadCount = 0
}) => {
	const badges: { [id: string]: { count: number; noun: string }} = {
		connections: { count: clampCount(connectionsCount), noun: 'active' },
		inbox: { count: clampCount(inboxUnreadCount), noun: 'unread' },
		history: { count: clampCount(historyUnseenCount), noun: 'new' }
	};

	const navItems = [
		{ id: 'home', icon: <Home size={24} />, label: 'Home' },
		{ id: 'connections', icon: <PlugZap size={24} />, label: 'Connections' },
		{ id: 'inbox', icon: <Inbox size={24} />, label: 'Inbox' },
		{ id: 'history', icon: <History size={24} />, label: 'Transactions' },
		{ id: 'profile', icon: <User size={24} />, label: 'Profile' }
	];

	return (
		<div className="bottom-navbar">
			{navItems.map((item) => {
				const isActive = activeView === item.id;
				const badge = badges[item.id];
				const count = badge?.count ?? 0;
				const ariaLabel = badge && count > 0
					? `${item.label}, ${count} ${badge.noun}`
					: item.label;

				return (
					<Button
						key={item.id}
						className={`bottom-nav-item ${isActive ? 'active' : ''}`}
						type="button"
						variant="ghost"
						onClick={() => onNavigate(item.id as BottomNavView)}
						aria-label={ariaLabel}
					>
						<div className={`bottom-nav-icon ${count > 0 ? 'bottom-nav-icon--badge' : ''}`}>
							{item.icon}
							{count > 0 ? (
								<span className="bottom-nav-badge" aria-hidden="true">
									{badgeLabel(count)}
								</span>
							) : null}
						</div>
						<span className="bottom-nav-label">{item.label}</span>
					</Button>
				);
			})}
		</div>
	);
};

export default BottomNavbar;
