"use client"

import { useLayoutEffect, useState } from "react"
import { usePathname } from "next/navigation"
import { ScrollArea } from "@/components/ui/scroll-area"

const IGNORED_HEADING_LABELS = new Set([
  "user guide",
  "developers guide",
  "testing & security",
  "project",
])

export default function RightToc() {
  const [headings, setHeadings] = useState([])
  const [active, setActive] = useState(null)
  const pathname = usePathname()

  useLayoutEffect(() => {
    const nodes = Array.from(document.querySelectorAll("main h2, main h3"))
    // Generate unique IDs with suffixes if duplicates appear
    const used = new Map()
    const mapped = nodes.map((n) => {
      const base = (n.id || n.textContent?.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "").replace(/(^-|-$)/g, "")
      const count = (used.get(base) || 0) + 1
      used.set(base, count)
      const id = count > 1 ? `${base}-${count}` : base
      const level = n.tagName === "H3" ? 3 : 2
      return { id, text: n.textContent || "", level }
    })
    // Ensure IDs exist on DOM nodes (match mapped ordering)
    nodes.forEach((n, i) => { if (!n.id || n.id !== mapped[i].id) n.id = mapped[i].id })
    const filtered = mapped.filter((h) => !IGNORED_HEADING_LABELS.has(h.text.trim().toLowerCase()))
    setHeadings(filtered)

    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter(e => e.isIntersecting).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)
      if (visible[0]) setActive(visible[0].target.id)
    }, { rootMargin: "-30% 0px -60% 0px", threshold: [0, 0.25, 0.5, 0.75, 1] })
    nodes.forEach(n => observer.observe(n))

    const onHash = () => {
      const id = location.hash.replace('#','')
      if (!id) return
      setActive(id)
    }
    window.addEventListener('hashchange', onHash)
    return () => {
      observer.disconnect()
      window.removeEventListener('hashchange', onHash)
    }
  }, [pathname])

  if (headings.length === 0) return null

  return (
    <aside className="max-xl:hidden w-full">
      <div className="sticky top-[9rem]">
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-[0.28em] text-[--color-muted]">
            On this page
          </div>
          <ScrollArea className="max-h-[calc(100vh-12rem)]">
            <nav className="space-y-0.5 pr-1">
              {headings.map((h) => {
                const isActive = active === h.id
                const isSubheading = h.level > 2
                
                return (
                  <a
                    key={h.id}
                    href={`#${h.id}`}
                    className={`block border-l-2 py-1.5 pl-3 pr-1 text-sm transition-all duration-200 ${
                      isActive
                        ? "border-accent bg-accent/10 text-foreground font-medium"
                        : "border-transparent text-foreground/60 hover:border-foreground/30 hover:text-foreground"
                    } ${isSubheading ? "pl-5 text-xs" : ""}`}
                    aria-current={isActive ? "true" : undefined}
                    onClick={(e) => {
                      e.preventDefault()
                      const el = document.getElementById(h.id)
                      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" })
                      history.replaceState(null, "", `#${h.id}`)
                      setActive(h.id)
                    }}
                  >
                    <span className="line-clamp-2 leading-snug">{h.text}</span>
                  </a>
                )
              })}
            </nav>
          </ScrollArea>
        </div>
      </div>
    </aside>
  )
}


