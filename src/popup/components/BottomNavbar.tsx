import React from 'react';
import { Home, Inbox, User, Settings, Users } from 'lucide-react';

export type BottomNavView = 'overview' | 'contacts' | 'settings' | 'profile' | 'inbox';

interface BottomNavbarProps {
    activeView: string;
    onNavigate: (view: BottomNavView) => void;
}

const BottomNavbar: React.FC<BottomNavbarProps> = ({ activeView, onNavigate }) => {
    const navItems = [
        { id: 'overview', icon: <Home size={24} />, label: 'Home' },
        { id: 'inbox', icon: <Inbox size={24} />, label: 'Inbox' }, // Placeholder view
        { id: 'profile', icon: <User size={24} />, label: 'Profile' }, // Maps to Profile/Developer? Or just Profile settings?
        { id: 'settings', icon: <Settings size={24} />, label: 'Settings' },
        { id: 'contacts', icon: <Users size={24} />, label: 'Contacts' },
    ];

    return (
        <div className="bottom-navbar">
            {navItems.map((item) => {
                const isActive = activeView === item.id || (item.id === 'profile' && activeView === 'developer'); // Map developer to profile for now if needed
                return (
                    <button
                        key={item.id}
                        className={`bottom-nav-item ${isActive ? 'active' : ''}`}
                        onClick={() => onNavigate(item.id as BottomNavView)}
                        aria-label={item.label}
                    >
                        <div className="bottom-nav-icon">
                            {item.icon}
                        </div>
                        <span className="bottom-nav-label">{item.label}</span>
                    </button>
                );
            })}
        </div>
    );
};

export default BottomNavbar;
