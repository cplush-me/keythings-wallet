"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect } from "react"
import { flatDocs } from "../toc/items"

export default function DocNav() {
  const pathname = usePathname()
  const router = useRouter()
  const index = flatDocs.findIndex(i => pathname.startsWith(i.href))
  const prev = index > 0 ? flatDocs[index - 1] : null
  const next = index >= 0 && index < flatDocs.length - 1 ? flatDocs[index + 1] : null

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target && e.target.tagName) || ""
      const editable = (e.target && (e.target.isContentEditable || e.target.getAttribute && e.target.getAttribute('contenteditable') === 'true'))
      if (editable || /INPUT|TEXTAREA|SELECT/.test(tag)) return
      if (e.key === 'ArrowLeft' && prev) {
        e.preventDefault()
        router.push(prev.href)
      } else if (e.key === 'ArrowRight' && next) {
        e.preventDefault()
        router.push(next.href)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [prev, next, router])

  if (!prev && !next) return null

  return (
    <div className="mt-8">
      {/* Edit Link Placeholder - removed per request */}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {prev ? (
          <Link
            href={prev.href}
            className="group block p-4 rounded-xl border border-black/10 hover:border-black/20 bg-transparent hover:bg-black/5 transition-all duration-200"
          >
            <div className="text-xs font-medium text-muted-foreground mb-1 group-hover:text-foreground/80 transition-colors">
              &larr; Previous
            </div>
            <div className="font-semibold text-foreground mb-1">
              {prev.label}
            </div>
            {prev.description && (
              <div className="text-sm text-muted-foreground line-clamp-2">
                {prev.description}
              </div>
            )}
          </Link>
        ) : <div />}

        {next ? (
          <Link
            href={next.href}
            className="group block p-4 rounded-xl border border-black/10 hover:border-black/20 bg-transparent hover:bg-black/5 transition-all duration-200 text-right"
          >
            <div className="text-xs font-medium text-muted-foreground mb-1 group-hover:text-foreground/80 transition-colors">
              Next &rarr;
            </div>
            <div className="font-semibold text-foreground mb-1">
              {next.label}
            </div>
            {next.description && (
              <div className="text-sm text-muted-foreground line-clamp-2">
                {next.description}
              </div>
            )}
          </Link>
        ) : <div />}
      </div>
    </div>
  )
}


