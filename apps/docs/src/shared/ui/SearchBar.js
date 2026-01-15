"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Search, X } from "lucide-react"
import { docsItems, flatDocs } from "@/app/docs/toc/items"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"

// Build a quick lookup from href -> section label for breadcrumb-like hint
const hrefToSection = (() => {
  const map = new Map()
  for (const section of docsItems) {
    for (const child of section.children || []) {
      map.set(child.href, section.label)
    }
  }
  return map
})()

export default function SearchBar() {
  const router = useRouter()
  const [query, setQuery] = useState("")
  const [focused, setFocused] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    const onKey = (e) => {
      // Quick focus with Cmd+K or Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault()
        inputRef.current?.focus()
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const onSelect = (href) => {
    setQuery("")
    setFocused(false)
    router.push(href)
  }

  const filteredDocs = useMemo(() => {
    if (!query.trim()) return []
    const lowerQuery = query.toLowerCase()
    return flatDocs.filter((item) => {
      const section = hrefToSection.get(item.href) || ""
      const searchText = `${item.label} ${item.description || ""} ${section}`.toLowerCase()
      return searchText.includes(lowerQuery)
    })
  }, [query])

  const showResults = focused && query.trim().length > 0

  return (
    <div className="relative w-full max-w-[20rem]">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          placeholder="Search documentation..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 200)}
          className="w-full h-9 pl-9 pr-16 rounded-md border border-input bg-background text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-0 transition-shadow"
        />
        <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <kbd className="pointer-events-none hidden h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium opacity-100 sm:flex">
              <span className="text-xs">⌘</span>K
            </kbd>
          )}
        </div>
      </div>

      {showResults && (
        <div className="absolute top-full left-0 right-0 mt-2 bg-popover border border-border rounded-md shadow-lg max-h-[400px] overflow-auto z-50">
          <Command>
            <CommandList>
              {filteredDocs.length === 0 ? (
                <CommandEmpty>No results found.</CommandEmpty>
              ) : (
                <CommandGroup>
                  {filteredDocs.map((item) => {
                    const section = hrefToSection.get(item.href)
                    return (
                      <CommandItem
                        key={item.href}
                        value={item.href}
                        onSelect={() => onSelect(item.href)}
                        className="cursor-pointer"
                      >
                        <div className="flex flex-col">
                          <div className="text-sm font-medium">
                            {section ? `${section} / ${item.label}` : item.label}
                          </div>
                          {item.description && (
                            <div className="text-xs text-muted-foreground">{item.description}</div>
                          )}
                        </div>
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </div>
      )}
    </div>
  )
}
