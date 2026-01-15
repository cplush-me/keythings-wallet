"use client"

import React from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import CodeBlock from "@/shared/ui/CodeBlock"

function CodeRenderer({ inline, className = "", children, ...props }) {
  const languageMatch = /language-(\w+)/.exec(className || "")

  if (!inline && languageMatch) {
    const code = typeof children === "string"
      ? children
      : React.Children.toArray(children).join("")

    return (
      <CodeBlock
        code={code.replace(/\n$/, "")}
        language={languageMatch[1]}
      />
    )
  }

  return (
    <code className={className} {...props}>
      {children}
    </code>
  )
}

export default function Markdown({ children, className = "" }) {
  return (
    <article className={`docs-prose ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <>{children}</>,
          code: CodeRenderer,
          table: ({ node, ...props }) => (
            <div className="w-full overflow-x-auto my-4 rounded-lg border border-white/10">
              <table className="w-full border-collapse min-w-max" {...props} />
            </div>
          ),
          th: ({ node, ...props }) => (
            <th className="border border-white/20 px-4 py-2 text-left text-foreground font-semibold" {...props} />
          ),
          td: ({ node, ...props }) => (
            <td className="border border-white/20 px-4 py-2 text-foreground/80" {...props} />
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </article>
  )
}
