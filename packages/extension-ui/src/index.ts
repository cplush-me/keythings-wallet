// Real shadcn/ui components using Radix primitives
// Source of truth for UI primitives in the extension

// Core components
export { Button, buttonVariants, type ButtonProps } from './button'
export { Input } from './input'
export { Textarea } from './textarea'
export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent } from './card'
export { Badge, badgeVariants, type BadgeProps } from './badge'
export { Skeleton } from './skeleton'

// Navigation
export { BackButton, type BackButtonProps } from './back-button'
export { Tabs, TabsList, TabsTrigger, TabsTrigger as TabTrigger, TabsContent, TabsContent as TabPanel } from './tabs'

// Forms
export { Checkbox } from './checkbox'
export { Toggle, Switch } from './toggle'
export { RadioGroup, RadioGroupItem, Radio, type RadioProps } from './radio'
export {
	Select,
	SelectGroup,
	SelectValue,
	SelectTrigger,
	SelectContent,
	SelectLabel,
	SelectItem,
	SelectSeparator
} from './select'
export { InputMessage, type InputMessageProps } from './input-message'

// Buttons
export { IconButton, iconButtonVariants, type IconButtonProps } from './icon-button'

// Feedback
export { Banner, bannerVariants, type BannerProps } from './banner'
export { Spinner, type SpinnerProps } from './spinner'

// Overlays
export {
	Dialog,
	DialogPortal,
	DialogOverlay,
	DialogTrigger,
	DialogClose,
	DialogContent,
	DialogHeader,
	DialogFooter,
	DialogTitle,
	DialogDescription
} from './dialog'
export { Modal, ModalClose, type ModalProps } from './modal'
export {
	Sheet,
	SheetPortal,
	SheetOverlay,
	SheetTrigger,
	SheetClose,
	SheetContent,
	SheetHeader,
	SheetFooter,
	SheetTitle,
	SheetDescription,
	Drawer,
	type DrawerProps
} from './sheet'

// Specialized
export { SwapCard, type SwapCardProps } from './swap-card'

// New additions
export { Avatar, AvatarImage, AvatarFallback } from './avatar'
export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor } from './popover'
export {
	Command,
	CommandDialog,
	CommandInput,
	CommandList,
	CommandEmpty,
	CommandGroup,
	CommandItem,
	CommandShortcut,
	CommandSeparator
} from './command'
export {
	DropdownMenu,
	DropdownMenuTrigger,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuCheckboxItem,
	DropdownMenuRadioItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuShortcut,
	DropdownMenuGroup,
	DropdownMenuPortal,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuRadioGroup
} from './dropdown-menu'
export { Label } from './label'
export { Separator } from './separator'
export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from './tooltip'
export { HoverCard, HoverCardTrigger, HoverCardContent } from './hover-card'
export { ScrollArea, ScrollBar } from './scroll-area'
