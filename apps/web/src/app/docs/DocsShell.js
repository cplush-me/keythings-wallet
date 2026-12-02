"use client"

import { useEffect, useState, useTransition } from "react"
import { usePathname } from "next/navigation"
import DocsSidebar from "./toc/DocsSidebar"
import RightToc from "./toc/RightToc"
import DocNav from "./components/DocNav"
import Breadcrumbs from "./components/Breadcrumbs"
import HeadingAnchors from "./components/HeadingAnchors"
import ScrollRestorer from "./components/ScrollRestorer"
import { Separator } from "@/components/ui/separator"
import { ScrollArea } from "@/components/ui/scroll-area"

export default function DocsShell({ children }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [_, startTransition] = useTransition()
  const pathname = usePathname()

  useEffect(() => {
    startTransition(() => setMobileOpen(false))
  }, [pathname, startTransition])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') setMobileOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div>
      <ScrollRestorer />
      <div className="flex flex-col xl:grid xl:grid-cols-[16rem_minmax(0,1fr)_16rem] xl:gap-12 relative items-start">

        {/* Left Sidebar (Desktop) */}
        <aside className="hidden xl:block fixed top-20 z-30 h-[calc(100vh-6rem)] w-[16rem] shrink-0 overflow-y-auto border-r border-black/5 pb-10 pr-6">
          <DocsSidebar />
        </aside>

        {/* Spacer for Left Sidebar */}
        <div className="hidden xl:block w-[16rem] shrink-0" />

        {/* Main Content */}
        <main className="min-w-0 flex-1 py-2 w-full max-w-full">
          <div className="xl:hidden mb-4">
            <button
              className="px-3 py-2 rounded-full border border-white/10 hover:bg-white/5 text-sm font-medium"
              onClick={() => setMobileOpen(true)}
            >
              Menu
            </button>
          </div>
          <Breadcrumbs />
          <HeadingAnchors />

          <div id="docs-main" className="origin-top animate-fadein-500 mt-6 max-w-full">
            {children}
          </div>

          <Separator className="my-12 opacity-50 bg-black/10" />
          <div className="pb-10">
            <DocNav />
          </div>
        </main>

        {/* Right Sidebar (Desktop) */}
        <div className="hidden xl:block">
          <div className="fixed top-24 w-[16rem]">
            <RightToc />
          </div>
        </div>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-[90] xl:hidden">
          <button className="absolute inset-0 bg-black/50 backdrop-blur-sm" aria-label="Close" onClick={() => setMobileOpen(false)} />
          <div className="absolute left-0 top-0 bottom-0 w-48 max-w-[85vw] bg-[#0b0b0b] shadow-2xl hairline-r overflow-y-auto overflow-x-hidden scroll-y-subtle p-2">
            <DocsSidebar />
          </div>
        </div>
      )}
    </div>
  )
}


