import React from 'react';
import { Home, Inbox, User, Settings, Users } from 'lucide-react';
import { Button } from '~/components/ui';

export type BottomNavView = 'overview' | 'contacts' | 'settings' | 'profile' | 'inbox';

interface BottomNavbarProps {
    activeView: string;
    onNavigate: (view: BottomNavView) => void;
}

const BottomNavbar: React.FC<BottomNavbarProps> = ({ activeView, onNavigate }) => {
    const navItems = [
        { id: 'overview', icon: <Home size={24} />, label: 'Home', isDisabled: false },
        { id: 'inbox', icon: <Inbox size={24} />, label: 'Inbox', isDisabled: true }, // Placeholder view
        { id: 'contacts', icon: <Users size={24} />, label: 'Contacts', isDisabled: true },
        { id: 'profile', icon: <User size={24} />, label: 'Profile', isDisabled: true }, // Maps to Profile/Developer? Or just Profile settings?
        { id: 'settings', icon: <Settings size={24} />, label: 'Settings', isDisabled: false },
    ];

    return (
        <div className="bottom-navbar">
            {navItems.map((item) => {
                const isActive = activeView === item.id || (item.id === 'profile' && activeView === 'developer'); // Map developer to profile for now if needed
                return (
                    <Button
                        key={item.id}
                        className={`bottom-nav-item ${isActive ? 'active' : ''}`}
                        type="button"
                        variant="surface"
                        onClick={() => {
                            if (!item.isDisabled) {
                                onNavigate(item.id as BottomNavView);
                            }
                        }}
                        disabled={item.isDisabled}
                        aria-label={item.label}
                    >
                        <div className="bottom-nav-icon">
                            {item.icon}
                        </div>
                        <span className="bottom-nav-label">{item.label}</span>
                    </Button>
                );
            })}
        </div>
    );
};

export default BottomNavbar;
