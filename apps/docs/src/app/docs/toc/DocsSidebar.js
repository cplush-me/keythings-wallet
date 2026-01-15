"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { docsItems } from "./items"
import { useLayoutEffect, useState } from "react"
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

export default function DocsSidebar() {
  const pathname = usePathname()
  const [defaultValue, setDefaultValue] = useState([])

  // Auto-open the section containing the current page
  useLayoutEffect(() => {
    const openSections = []
    for (const section of docsItems) {
      const has = (section.children || []).some(c => pathname.startsWith(c.href))
      if (has) openSections.push(section.label)
    }
    setDefaultValue(openSections)
  }, [pathname])

  return (
    <aside className="w-full max-w-[70vw] shrink-0 font-sans">
      <div className="space-y-1">
        <Accordion type="multiple" defaultValue={defaultValue} className="w-full space-y-1">
          {docsItems.map((section) => (
            <AccordionItem key={section.label} value={section.label} className="border-none mb-0">
              <AccordionTrigger className="text-[13px] font-medium text-foreground/90 hover:no-underline hover:text-foreground px-2 py-1 leading-snug text-left rounded-md transition-colors [&[data-state=open]]:text-foreground">
                <span className="whitespace-normal text-left">{section.label}</span>
              </AccordionTrigger>
              <AccordionContent className="pb-1 pt-1">
                <nav className="space-y-0.5">
                  {(section.children || []).map((item) => {
                    if (item.children) {
                      return (
                        <div key={item.label} className="mt-2 mb-1">
                          <div className="px-2 py-1 text-[11px] font-semibold text-foreground/40 uppercase tracking-wider font-sans">
                            {item.label}
                          </div>
                          <div className="space-y-0.5 pl-3 border-l border-foreground/10 ml-2">
                            {item.children.map((child) => {
                              const active = pathname.startsWith(child.href)
                              return (
                                <Link
                                  key={child.href}
                                  href={child.href}
                                  className={`block px-2 py-1.5 rounded-md text-[13px] transition-colors font-sans ${
                                    active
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
                    const active = pathname.startsWith(item.href)
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={`block px-2 py-1.5 rounded-md text-[13px] transition-colors font-sans ${
                          active
                            ? "bg-accent/10 text-foreground font-medium"
                            : "text-foreground/60 hover:text-foreground/90 hover:bg-foreground/5"
                        }`}
                      >
                        {item.label}
                      </Link>
                    )
                  })}
                </nav>
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </div>
    </aside>
  )
}


