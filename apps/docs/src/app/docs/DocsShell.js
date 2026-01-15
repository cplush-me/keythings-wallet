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
      <div className="flex flex-col gap-8 xl:grid xl:grid-cols-[12rem_minmax(0,1fr)_12rem] xl:h-[calc(100vh-9rem)] xl:overflow-hidden xl:gap-y-8 xl:gap-x-2">
        <div className="hidden xl:block sticky top-[9rem] h-[calc(100vh-9rem)] w-48 flex-shrink-0 overflow-y-auto overflow-x-hidden"><DocsSidebar /></div>
        <div className="flex-1 min-w-0 h-full overflow-auto xl:w-full">
          <div className="xl:hidden mb-4 hidden">
            <button className="px-3 py-2 rounded-full hairline hover:bg-white/5" onClick={() => setMobileOpen(true)}>Docs menu</button>
          </div>
          <Breadcrumbs />
          <HeadingAnchors />
          <Separator className="my-4" />
          <div id="docs-main" className="origin-top animate-fadein-500">
            {children}
          </div>
          <Separator className="my-6" />
          <div className="mt-6 pt-4">
            <DocNav />
          </div>
        </div>
        <div className="hidden xl:block sticky top-[9rem] h-[calc(100vh-9rem)] w-48 flex-shrink-0 overflow-y-auto overflow-x-hidden"><RightToc /></div>
      </div>

      {mobileOpen && (
        <div className="fixed inset-0 z-[90] xl:hidden">
          <button className="absolute inset-0 bg-black/50 backdrop-blur-sm" aria-label="Close" onClick={()=>setMobileOpen(false)} />
          <div className="absolute left-0 top-0 bottom-0 w-48 max-w-[85vw] bg-[#0b0b0b] shadow-2xl hairline-r overflow-y-auto overflow-x-hidden scroll-y-subtle p-2">
            <DocsSidebar />
          </div>
        </div>
      )}
    </div>
  )
}


