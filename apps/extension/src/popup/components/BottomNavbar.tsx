import React from 'react';
import { History, Home, Inbox, PlugZap, User } from 'lucide-react';
import { Button } from '@keythings/extension-ui';

export type BottomNavView = 'home' | 'connections' | 'inbox' | 'history' | 'profile';

interface BottomNavbarProps {
	activeView: string;
	onNavigate: (view: BottomNavView) => void;
	historyUnseenCount?: number;
}

const BottomNavbar: React.FC<BottomNavbarProps> = ({ activeView, onNavigate, historyUnseenCount = 0 }) => {
	const unseenCount = Number.isFinite(historyUnseenCount) && historyUnseenCount > 0 ? historyUnseenCount : 0;
	const unseenLabel = unseenCount > 9 ? '9+' : String(unseenCount);
	const unseenAriaLabel = unseenCount > 0
		? `Transactions, ${unseenCount} new`
		: 'Transactions';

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
				const isHistoryItem = item.id === 'history';
				return (
					<Button
						key={item.id}
						className={`bottom-nav-item ${isActive ? 'active' : ''}`}
						type="button"
						variant="surface"
						onClick={() => onNavigate(item.id as BottomNavView)}
						aria-label={isHistoryItem ? unseenAriaLabel : item.label}
					>
						<div className={`bottom-nav-icon ${isHistoryItem ? 'bottom-nav-icon--badge' : ''}`}>
							{item.icon}
							{isHistoryItem && unseenCount > 0 ? (
								<span className="bottom-nav-badge" aria-hidden="true">
									{unseenLabel}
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
