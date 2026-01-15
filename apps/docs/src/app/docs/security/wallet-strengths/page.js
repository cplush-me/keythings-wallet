import { redirect } from "next/navigation"

export const metadata = {
  title: "Wallet Security Strengths — Keythings Wallet Docs",
  description:
    "Consolidated security strengths of the Keythings Extension Wallet. This content now lives on the main Security page.",
  alternates: { canonical: "/docs/security" },
}

export default function WalletSecurityStrengthsPage() {
  redirect("/docs/security")
}
