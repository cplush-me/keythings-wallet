"use client"

import { useEffect, useMemo } from "react"
import { useRouter } from "next/navigation"
import { docsItems } from "@/app/docs/toc/items"
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from "@/components/ui/command"

export default function CommandMenu({ open, setOpen }) {
  const router = useRouter()

  const pages = useMemo(() => {
    const out = []
    for (const section of docsItems) {
      for (const child of section.children || []) {
        out.push({ section: section.label, href: child.href, label: child.label, description: child.description })
      }
    }
    return out
  }, [])

  useEffect(() => {
    const down = (e) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((prev) => !prev)
      }
    }
    document.addEventListener("keydown", down)
    return () => document.removeEventListener("keydown", down)
  }, [setOpen])

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput placeholder="Search docs…" />
      <CommandList>
        <CommandEmpty>No results found.</CommandEmpty>
        {Array.from(new Set(pages.map((p) => p.section))).map((section) => (
          <CommandGroup key={section} heading={section}>
            {pages.filter((p) => p.section === section).map((p) => (
              <CommandItem key={p.href} onSelect={() => { setOpen(false); router.push(p.href) }}>
                <span className="text-foreground">{p.label}</span>
                <span className="ml-auto text-xs text-foreground/50">{p.description}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem onSelect={() => { setOpen(false); router.push("/docs/search") }}>Open search</CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}
