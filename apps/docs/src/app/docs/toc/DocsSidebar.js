"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { docsItems } from "./items"

export default function DocsSidebar() {
  const pathname = usePathname()

  return (
    <aside className="w-full max-w-[70vw] shrink-0 font-sans">
      <div className="space-y-6">
        {docsItems.map((section) => (
          <div key={section.label} className="space-y-2">
            {/* Level 1: Main Section Header (Non-collapsible) */}
            <h4 className="px-2 text-[13px] font-semibold text-foreground/90 leading-snug">
              {section.label}
            </h4>

            <nav className="space-y-0.5">
              {(section.children || []).map((item) => {
                // Level 2: Group with children (Level 3)
                if (item.children) {
                  return (
                    <div key={item.label} className="mt-3 mb-2">
                      <div className="px-2 py-1 text-[11px] font-semibold text-foreground/50 uppercase tracking-wider font-sans">
                        {item.label}
                      </div>
                      {/* Indentation for Level 3 items */}
                      <div className="space-y-0.5 pl-3 border-l border-foreground/10 ml-2">
                        {item.children.map((child) => {
                          const active = pathname.startsWith(child.href)
                          return (
                            <Link
                              key={child.href}
                              href={child.href}
                              className={`block px-2 py-1.5 rounded-md text-[13px] transition-colors font-sans ${active
                                  ? "bg-accent/10 text-foreground font-medium"
                                  : "text-foreground/60 hover:text-foreground/90 hover:bg-foreground/5"
                                }`}
                            >
                              {child.label}
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  )
                }

                // Level 2: Direct Link
                const active = pathname.startsWith(item.href)
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`block px-2 py-1.5 rounded-md text-[13px] transition-colors font-sans ${active
                        ? "bg-accent/10 text-foreground font-medium"
                        : "text-foreground/60 hover:text-foreground/90 hover:bg-foreground/5"
                      }`}
                  >
                    {item.label}
                  </Link>
                )
              })}
            </nav>
          </div>
        ))}
      </div>
    </aside>
  )
}
