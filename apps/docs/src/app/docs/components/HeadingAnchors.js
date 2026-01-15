"use client"

import { useEffect } from "react"

function slugify(text) {
  return (text || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")
}

export default function HeadingAnchors() {
  useEffect(() => {
    try {
      const headings = Array.from(document.querySelectorAll("main h2, main h3"))
      const usedIds = new Map()
      headings.forEach((h) => {
        if (!h.id) h.id = slugify(h.textContent)
        // Ensure uniqueness by appending a numeric suffix when needed
        let base = h.id
        let count = usedIds.get(base) || 0
        if (count > 0) {
          h.id = `${base}-${count + 1}`
        }
        usedIds.set(base, count + 1)
        h.classList.add("group", "relative", "pr-8")
        // Anchor buttons temporarily disabled to avoid hover artifacts
      })
    } catch {}
  })
  return null
}


