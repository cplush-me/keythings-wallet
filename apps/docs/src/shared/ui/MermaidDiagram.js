"use client"

import { useEffect, useId } from "react"
import { Download } from "lucide-react"

let mermaidLoadPromise = null

function loadMermaidFromCdn(forceLight = false) {
  if (typeof window === "undefined") return Promise.resolve(null)

  // If mermaid is already on the window, reuse it
  if (window.mermaid) {
    return Promise.resolve(window.mermaid)
  }

  if (!mermaidLoadPromise) {
    mermaidLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script")
      script.src = "https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"
      script.async = true
      script.onload = () => {
        try {
          if (window.mermaid) {
            const root = document.documentElement
            const isDark = !forceLight && (root.classList.contains("dark") || root.getAttribute("data-theme") !== "light")
            window.mermaid.initialize({ startOnLoad: false, theme: isDark ? "dark" : "default" })
            resolve(window.mermaid)
            return
          }
        } catch (error) {
          console.error("Failed to initialize mermaid", error)
        }
        resolve(null)
      }
      script.onerror = (error) => {
        console.error("Failed to load mermaid from CDN", error)
        reject(error)
      }
      document.body.appendChild(script)
    })
  }

  return mermaidLoadPromise
}

export default function MermaidDiagram({ code, fileName, forceLight = false }) {
  const reactId = useId()
  const elementId = `mermaid-${reactId.replace(/[:]/g, "-")}`

  useEffect(() => {
    let cancelled = false

    loadMermaidFromCdn(forceLight)
      .then((mermaid) => {
        if (!mermaid || cancelled) return
        const target = document.getElementById(elementId)
        if (!target) return

        // Clear any previous content
        target.innerHTML = ""

        try {
          // Mermaid v10+: render returns a Promise
          const renderResult = mermaid.render(`${elementId}-svg`, code)

          if (renderResult && typeof renderResult.then === "function") {
            renderResult
              .then((res) => {
                if (cancelled || !target) return
                const svg = typeof res === "string" ? res : res?.svg
                if (svg) {
                  target.innerHTML = svg
                  if (res && typeof res.bindFunctions === "function") {
                    res.bindFunctions(target)
                  }
                }
              })
              .catch((error) => {
                console.error("Failed to render mermaid diagram (async)", error)
              })
          } else {
            // Fallback for older Mermaid versions that still accept a callback
            mermaid.render(`${elementId}-svg`, code, (svg) => {
              if (!cancelled && target) {
                target.innerHTML = svg
              }
            })
          }
        } catch (error) {
          console.error("Failed to render mermaid diagram", error)
        }
      })
      .catch(() => {
        // Errors are already logged in loadMermaidFromCdn
      })

    return () => {
      cancelled = true
    }
  }, [code, elementId, forceLight])

  const handleDownloadPng = () => {
    if (typeof window === "undefined") return

    const container = document.getElementById(elementId)
    if (!container) return

    const svgElement = container.querySelector("svg")
    if (!svgElement) return

    try {
      const baseName = typeof fileName === "string" && fileName.trim() ? fileName.trim() : "diagram"
      const safeName = baseName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/(^-|-$)/g, "") || "diagram"

      const serializer = new XMLSerializer()
      const svgString = serializer.serializeToString(svgElement)
      const encoded = encodeURIComponent(svgString)
      const url = `data:image/svg+xml;charset=utf-8,${encoded}`

      const link = document.createElement("a")
      link.href = url
      link.download = `${safeName}.svg`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
    } catch (error) {
      console.error("Failed to export Mermaid diagram as SVG", error)
    }
  }

  return (
    <div className="space-y-2">
      <div
        id={elementId}
        className="mermaid-diagram"
        style={forceLight ? { background: '#f3f4f6', border: '1px solid rgba(0,0,0,0.08)' } : undefined}
      />
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleDownloadPng}
          className="inline-flex items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1 text-[11px] font-medium text-subtle shadow-sm hover:bg-surface-strong hover:text-foreground hover:shadow-md active:scale-95 transition-colors transition-transform duration-150"
        >
          <Download className="h-3 w-3" aria-hidden="true" />
          <span>Download SVG</span>
        </button>
      </div>
    </div>
  )
}
