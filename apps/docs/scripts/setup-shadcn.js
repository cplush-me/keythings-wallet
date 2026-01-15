#!/usr/bin/env node

/**
 * Setup script for shadcn/ui integration in Keythings Docs
 * This script automates the installation and configuration of shadcn/ui
 */

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

console.log('🚀 Setting up shadcn/ui for Keythings Docs...\n');

// Check if we're in the right directory
const packageJsonPath = path.join(process.cwd(), 'package.json');
if (!fs.existsSync(packageJsonPath)) {
  console.error('❌ Error: package.json not found. Please run this script from the project root.');
  process.exit(1);
}

try {
  // Step 1: Install shadcn/ui dependencies
  console.log('📦 Installing shadcn/ui dependencies...');
  execSync('bun add class-variance-authority clsx tailwind-merge lucide-react', { stdio: 'inherit' });
  execSync('bun add @radix-ui/react-slot @radix-ui/react-dialog @radix-ui/react-dropdown-menu', { stdio: 'inherit' });
  execSync('bun add tailwindcss-animate', { stdio: 'inherit' });

  // Step 2: Create components.json
  console.log('⚙️  Creating components.json...');
  const componentsJson = {
    "$schema": "https://ui.shadcn.com/schema.json",
    "style": "default",
    "rsc": true,
    "tsx": false,
    "tailwind": {
      "config": "tailwind.config.js",
      "css": "src/app/globals.css",
      "baseColor": "slate",
      "cssVariables": true,
      "prefix": ""
    },
    "aliases": {
      "components": "src/components",
      "utils": "src/lib/utils"
    }
  };

  fs.writeFileSync('components.json', JSON.stringify(componentsJson, null, 2));

  // Step 3: Create utils.js
  console.log('🔧 Creating utils.js...');
  const utilsDir = path.join('src', 'lib');
  if (!fs.existsSync(utilsDir)) {
    fs.mkdirSync(utilsDir, { recursive: true });
  }

  const utilsContent = `import { clsx } from "clsx"

export function cn(...inputs) {
  return clsx(inputs)
}
`;

  fs.writeFileSync(path.join(utilsDir, 'utils.js'), utilsContent);

  // Step 4: Create components directory
  console.log('📁 Creating components directory...');
  const componentsDir = path.join('src', 'components', 'ui');
  if (!fs.existsSync(componentsDir)) {
    fs.mkdirSync(componentsDir, { recursive: true });
  }

  // Step 5: Update package.json scripts
  console.log('📝 Updating package.json scripts...');
  const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  packageJson.scripts = {
    ...packageJson.scripts,
    "ui:add": "shadcn@latest add"
  };
  fs.writeFileSync('package.json', JSON.stringify(packageJson, null, 2));

  // Step 6: Create example components
  console.log('🎨 Creating example components...');
  
  // Button component
  const buttonComponent = `import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline:
          "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props}
    />
  )
})
Button.displayName = "Button"

export { Button, buttonVariants }
`;

  fs.writeFileSync(path.join(componentsDir, 'button.js'), buttonComponent);

  // Card component
  const cardComponent = `import * as React from "react"

import { cn } from "@/lib/utils"

const Card = React.forwardRef(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "rounded-lg border bg-card text-card-foreground shadow-sm",
      className
    )}
    {...props}
  />
))
Card.displayName = "Card"

const CardHeader = React.forwardRef(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
))
CardHeader.displayName = "CardHeader"

const CardTitle = React.forwardRef(({ className, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn(
      "text-2xl font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
CardTitle.displayName = "CardTitle"

const CardDescription = React.forwardRef(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
CardDescription.displayName = "CardDescription"

const CardContent = React.forwardRef(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
))
CardContent.displayName = "CardContent"

const CardFooter = React.forwardRef(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props}
  />
))
CardFooter.displayName = "CardFooter"

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent }
`;

  fs.writeFileSync(path.join(componentsDir, 'card.js'), cardComponent);

  console.log('\n✅ shadcn/ui setup complete!');
  console.log('\n📚 Next steps:');
  console.log('1. Read the Modernization Guide: ./MODERNIZATION_GUIDE.md');
  console.log('2. Add more components: bun run ui:add <component-name>');
  console.log('3. Start the dev server: bun run dev');
  console.log('\n🎉 Happy coding!');

} catch (error) {
  console.error('❌ Setup failed:', error.message);
  process.exit(1);
}


