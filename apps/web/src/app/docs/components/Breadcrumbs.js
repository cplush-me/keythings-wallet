"use client"

import { Fragment } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { docsItems, flatDocs } from "../toc/items"
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"

function findCrumbs(pathname) {
  for (const section of docsItems) {
    const child = (section.children || []).find(c => pathname.startsWith(c.href))
    if (child) return [ { href: "/docs", label: "Docs" }, { href: child.href, label: child.label } ]
  }
  return [ { href: "/docs", label: "Docs" } ]
}

export default function Breadcrumbs() {
  const pathname = usePathname()
  const crumbs = findCrumbs(pathname)
  return (
    <Breadcrumb className="mb-4">
      <BreadcrumbList>
        {crumbs.map((c, i) => (
          <Fragment key={c.href}>
            <BreadcrumbItem>
              {i < crumbs.length - 1 ? (
                <BreadcrumbLink asChild>
                  <Link href={c.href}>{c.label}</Link>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage>{c.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
            {i < crumbs.length - 1 ? <BreadcrumbSeparator /> : null}
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  )
}


