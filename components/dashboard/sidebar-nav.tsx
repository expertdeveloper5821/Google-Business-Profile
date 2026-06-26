"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState, useEffect } from "react"

// ---------------------------------------------------------------------------
// Business sub-page definitions
// ---------------------------------------------------------------------------

const BUSINESS_SUB_PAGES = [
  { slug: "",           label: "Overview",       icon: "▤"  },
  { slug: "/gbp",       label: "GBP",            icon: "🔗" },
  { slug: "/health",    label: "Health Score",   icon: "📊" },
  { slug: "/audits",    label: "AI Audit",       icon: "🤖" },
  { slug: "/content",   label: "Content Studio", icon: "✏️" },
  { slug: "/reviews",   label: "Reviews",        icon: "⭐" },
  { slug: "/keywords",  label: "Keywords",       icon: "🔑" },
  { slug: "/calendar",  label: "Calendar",       icon: "📅" },
  { slug: "/social",    label: "Social Media",   icon: "📱" },
  { slug: "/analytics", label: "Analytics",      icon: "📈" },
  { slug: "/agent",     label: "AI Agent",       icon: "🧠" },
]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function isNavActive(href: string, pathname: string, exact = false): boolean {
  if (exact) return pathname === href
  return pathname === href || pathname.startsWith(href + "/")
}

// ---------------------------------------------------------------------------
// Top-level nav link
// ---------------------------------------------------------------------------

function TopNavLink({
  href,
  label,
  pathname,
  exact,
}: {
  href: string
  label: string
  pathname: string
  exact?: boolean
}) {
  const active = isNavActive(href, pathname, exact)
  return (
    <Link
      href={href}
      className={`flex items-center px-3 py-2 rounded-lg text-sm transition-colors ${
        active
          ? "bg-indigo-50 text-indigo-700 font-medium"
          : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
      }`}
    >
      {label}
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Business sub-nav link
// ---------------------------------------------------------------------------

function SubNavLink({
  href,
  icon,
  label,
  pathname,
  exact,
}: {
  href: string
  icon: string
  label: string
  pathname: string
  exact?: boolean
}) {
  const active = isNavActive(href, pathname, exact)
  return (
    <Link
      href={href}
      className={`flex items-center gap-2.5 pl-4 pr-3 py-1.5 rounded-lg text-sm transition-colors ${
        active
          ? "bg-indigo-50 text-indigo-700 font-medium"
          : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
      }`}
    >
      <span className="text-base leading-none shrink-0">{icon}</span>
      <span className="truncate">{label}</span>
    </Link>
  )
}

// ---------------------------------------------------------------------------
// Main sidebar nav
// ---------------------------------------------------------------------------

interface SidebarNavProps {
  userEmail: string
  userName?: string | null
}

export function SidebarNav({ userEmail, userName }: SidebarNavProps) {
  const pathname = usePathname()

  // Extract businessId from paths like /dashboard/businesses/[id] or /dashboard/businesses/[id]/something
  const businessMatch = pathname.match(/^\/dashboard\/businesses\/([^/]+)/)
  const businessId = businessMatch?.[1]
  // Exclude the "new" route — it's not a business detail page
  const isBusinessPage = Boolean(businessId && businessId !== "new")

  // Fetch the business name with plain fetch so no QueryClientProvider is required
  const [businessName, setBusinessName] = useState<string>("Business")
  useEffect(() => {
    if (!isBusinessPage || !businessId) return
    let cancelled = false
    fetch(`/api/businesses/${businessId}`)
      .then((r) => r.json())
      .then((json) => {
        if (!cancelled) setBusinessName(json?.data?.name ?? "Business")
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [businessId, isBusinessPage])
  const basePath = isBusinessPage ? `/dashboard/businesses/${businessId}` : null

  // Avatar initials
  const initials = (userName ?? userEmail).slice(0, 1).toUpperCase()

  return (
    <aside className="w-60 shrink-0 bg-white border-r border-gray-200 flex flex-col">
      {/* Logo */}
      <div className="px-5 py-4 border-b border-gray-200">
        <Link
          href="/dashboard"
          className="text-sm font-semibold text-gray-900 hover:text-indigo-700 transition-colors"
        >
          GBP Platform
        </Link>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
        <TopNavLink href="/dashboard" label="Overview" pathname={pathname} exact />
        <TopNavLink href="/dashboard/businesses" label="Businesses" pathname={pathname} exact />
        <TopNavLink href="/dashboard/billing" label="Billing" pathname={pathname} exact />

        {/* Business sub-nav */}
        {isBusinessPage && basePath && (
          <div className="pt-3">
            {/* Business name — links back to its overview */}
            <Link
              href={basePath}
              className="block px-3 py-1 mb-1 text-xs font-semibold text-gray-400 uppercase tracking-wide truncate hover:text-indigo-600 transition-colors"
              title={businessName}
            >
              {businessName}
            </Link>

            <div className="space-y-0.5">
              {BUSINESS_SUB_PAGES.map(({ slug, label, icon }) => {
                const href = `${basePath}${slug}`
                return (
                  <SubNavLink
                    key={slug || "__overview"}
                    href={href}
                    icon={icon}
                    label={label}
                    pathname={pathname}
                    exact={slug === ""}
                  />
                )
              })}
            </div>
          </div>
        )}
      </nav>

      {/* User footer */}
      <div className="px-4 py-3 border-t border-gray-200 flex items-center gap-2.5">
        <div className="h-7 w-7 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-700 text-xs font-semibold shrink-0">
          {initials}
        </div>
        <span className="text-xs text-gray-400 truncate">{userEmail}</span>
      </div>
    </aside>
  )
}
