"use client"

import { useEffect, useState } from "react"
import { motion } from "framer-motion"
import Link from "next/link"
import { usePathname } from "next/navigation"
// Connect button removed from header per request
import SearchBar from "./SearchBar"
import ThemeToggle from "./ThemeToggle"
import { siX, siDiscord } from "simple-icons"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import { Button } from "@/components/ui/button"
import { Menu } from "lucide-react"
import CommandMenu from "./CommandMenu"

export default function Navbar() {
  const pathname = usePathname()
  const [cmdOpen, setCmdOpen] = useState(false)

  const linkClass = (href) =>
    `px-3 py-1.5 rounded-full text-sm transition ${pathname.startsWith(href) ? "bg-white/10 text-foreground" : "text-foreground/90 hover:bg-white/5"}`
  return (
    <motion.nav
      className="fixed top-0 left-0 right-0 z-50 backdrop-blur-sm hairline-b"
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6 }}
    >
      <div className="max-w-7xl mx-auto px-6 py-4 grid grid-cols-3 items-center">
        <div className="flex items-center gap-6">
          <a href="https://keythings.xyz/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3">
            <span className="text-lg tracking-tight font-semibold text-foreground">Keythings Wallet</span>
          </a>
        </div>
        <div className="flex items-center justify-center gap-3">
          <SearchBar />
        </div>
        <div className="flex items-center justify-end gap-3">
          <a
            href="https://x.com/keythings"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="X (Twitter)"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full hover:bg-white/5 text-foreground/90"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
              <path d={siX.path} />
            </svg>
          </a>
          <a
            href="https://discord.gg/keythings"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Discord"
            className="inline-flex items-center justify-center w-9 h-9 rounded-full hover:bg-white/5 text-foreground/90"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">
              <path d={siDiscord.path} />
            </svg>
          </a>
          <ThemeToggle />
          <Link href="/docs" className={`${linkClass('/docs')} max-[519px]:hidden`}>Docs</Link>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Open menu</span>
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-80">
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-[--color-muted]">Menu</span>
                </div>
                <div className="grid gap-2">
                  <Link href="/docs" className={linkClass('/docs')}>Docs</Link>
                  <div className="flex items-center gap-3 pt-2">
                    <a href="https://x.com/keythings" target="_blank" rel="noopener noreferrer" aria-label="X (Twitter)" className="inline-flex items-center justify-center w-9 h-9 rounded-full hover:bg-white/5 text-foreground/90">
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d={siX.path} /></svg>
                    </a>
                    <a href="https://discord.gg/keythings" target="_blank" rel="noopener noreferrer" aria-label="Discord" className="inline-flex items-center justify-center w-9 h-9 rounded-full hover:bg-white/5 text-foreground/90">
                      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" role="img" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d={siDiscord.path} /></svg>
                    </a>
                  </div>
                </div>
              </div>
            </SheetContent>
          </Sheet>
          <CommandMenu open={cmdOpen} setOpen={setCmdOpen} />
        </div>
      </div>
    </motion.nav>
  )
}


