"use client"

import * as React from "react"
import { cn } from "./lib/utils"

// Custom tabs context for state management
interface TabsContextValue {
	value: string
	onValueChange: (value: string) => void
}

const TabsContext = React.createContext<TabsContextValue | null>(null)

function useTabsContext() {
	const context = React.useContext(TabsContext)
	if (!context) {
		throw new Error("Tabs components must be used within a Tabs provider")
	}
	return context
}

// Tabs Root
interface TabsProps extends React.HTMLAttributes<HTMLDivElement> {
	value?: string
	defaultValue?: string
	onValueChange?: (value: string) => void
}

const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(
	({ className, value, defaultValue, onValueChange, children, ...props }, ref) => {
		const [internalValue, setInternalValue] = React.useState(defaultValue || "")

		const currentValue = value !== undefined ? value : internalValue
		const handleValueChange = React.useCallback(
			(newValue: string) => {
				if (value === undefined) {
					setInternalValue(newValue)
				}
				onValueChange?.(newValue)
			},
			[value, onValueChange]
		)

		return (
			<TabsContext.Provider value={{ value: currentValue, onValueChange: handleValueChange }}>
				<div ref={ref} className={cn("w-full", className)} {...props}>
					{children}
				</div>
			</TabsContext.Provider>
		)
	}
)
Tabs.displayName = "Tabs"

// TabsList
interface TabsListProps extends React.HTMLAttributes<HTMLDivElement> { }

const TabsList = React.forwardRef<HTMLDivElement, TabsListProps>(
	({ className, ...props }, ref) => (
		<div
			ref={ref}
			role="tablist"
			className={cn("flex items-center gap-8", className)}
			{...props}
		/>
	)
)
TabsList.displayName = "TabsList"

// TabsTrigger
interface TabsTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
	value: string
	tabId?: string
	panelId?: string
}

const TabsTrigger = React.forwardRef<HTMLButtonElement, TabsTriggerProps>(
	({ className, value, tabId, panelId, children, ...props }, ref) => {
		const { value: selectedValue, onValueChange } = useTabsContext()
		const isActive = selectedValue === value

		return (
			<button
				ref={ref}
				type="button"
				role="tab"
				aria-selected={isActive}
				aria-controls={panelId}
				id={tabId || props.id}
				className={cn(
					"inline-flex items-center justify-center whitespace-nowrap pb-2 text-sm font-medium transition-colors",
					"focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50",
					"border-b-2 -mb-px",
					isActive
						? "text-foreground border-foreground"
						: "text-muted-foreground border-transparent hover:text-foreground",
					className
				)}
				onClick={() => onValueChange(value)}
				{...props}
			>
				{children}
			</button>
		)
	}
)
TabsTrigger.displayName = "TabsTrigger"

// TabsContent
interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
	value: string
	panelId?: string
	tabId?: string
	forceMount?: boolean
}

const TabsContent = React.forwardRef<HTMLDivElement, TabsContentProps>(
	({ className, value, panelId, tabId, forceMount, children, ...props }, ref) => {
		const { value: selectedValue } = useTabsContext()
		const isActive = selectedValue === value

		// If forceMount is true, always render but hide inactive panels
		if (forceMount) {
			return (
				<div
					ref={ref}
					role="tabpanel"
					id={panelId || props.id}
					aria-labelledby={tabId}
					hidden={!isActive}
					className={cn("mt-2 focus-visible:outline-none", className)}
					{...props}
				>
					{children}
				</div>
			)
		}

		// Otherwise, only render when active
		if (!isActive) return null

		return (
			<div
				ref={ref}
				role="tabpanel"
				id={panelId || props.id}
				aria-labelledby={tabId}
				className={cn("mt-2 focus-visible:outline-none", className)}
				{...props}
			>
				{children}
			</div>
		)
	}
)
TabsContent.displayName = "TabsContent"

export { Tabs, TabsList, TabsTrigger, TabsContent, TabsContent as TabPanel }
