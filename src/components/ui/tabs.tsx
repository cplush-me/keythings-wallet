import React from 'react';
import { cn } from '~/lib/utils';

export type TabsListProps = React.HTMLAttributes<HTMLElement>;

export const TabsList = React.forwardRef<HTMLElement, TabsListProps>(
  ({ className, role = 'tablist', ...rest }, ref) => (
    <nav
      ref={ref}
      className={cn('modern-tabs', className)}
      role={role}
      {...rest}
    />
  ),
);

TabsList.displayName = 'TabsList';

export type TabTriggerProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  isActive: boolean;
  tabId?: string;
  panelId?: string;
};

export const TabTrigger = React.forwardRef<HTMLButtonElement, TabTriggerProps>(
  (
    {
      isActive,
      className,
      type = 'button',
      role = 'tab',
      tabIndex,
      tabId,
      panelId,
      'aria-selected': ariaSelected,
      'aria-controls': ariaControls,
      disabled,
      id,
      ...rest
    },
    ref,
  ) => {
    const classes = cn(
      'modern-tab',
      isActive ? 'modern-tab--active' : null,
      disabled ? 'modern-tab--disabled' : null,
      className,
    );

    return (
      <button
        ref={ref}
        id={tabId ?? id}
        type={type}
        role={role}
        aria-selected={ariaSelected ?? isActive}
        aria-controls={ariaControls ?? panelId}
        aria-disabled={disabled || undefined}
        tabIndex={typeof tabIndex === 'number' ? tabIndex : isActive ? 0 : -1}
        className={classes}
        disabled={disabled}
        {...rest}
      />
    );
  },
);

TabTrigger.displayName = 'TabTrigger';

export type TabPanelProps = React.HTMLAttributes<HTMLDivElement> & {
  isActive: boolean;
  tabId?: string;
  panelId?: string;
};

export const TabPanel = React.forwardRef<HTMLDivElement, TabPanelProps>(
  (
    {
      isActive,
      className,
      tabId,
      panelId,
      role = 'tabpanel',
      id,
      'aria-labelledby': ariaLabelledBy,
      hidden,
      ...rest
    },
    ref,
  ) => (
    <div
      ref={ref}
      id={panelId ?? id}
      role={role}
      aria-labelledby={ariaLabelledBy ?? tabId}
      aria-hidden={!isActive}
      hidden={hidden ?? !isActive}
      tabIndex={-1}
      className={className}
      {...rest}
    />
  ),
);

TabPanel.displayName = 'TabPanel';
