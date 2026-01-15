import { redirect } from "next/navigation"

export const metadata = {
  title: "Keythings Wallet Documentation",
  description:
    "Complete documentation for Keythings Wallet - a secure non-custodial Chrome extension for the Keeta Network.",
}

export default function Home() {
  redirect("/docs/introduction")
}
