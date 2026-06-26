import Link from "next/link"
import { notFound } from "next/navigation"
import { auth } from "@/auth"
import { db } from "@/lib/db"

type Props = { params: Promise<{ id: string }> }

export default async function BusinessDetailPage({ params }: Props) {
  const { id } = await params
  const session = await auth()
  const userId = session!.user.id
  const role = session!.user.role

  const business = await db.businessProfile.findUnique({
    where: { id, isActive: true },
    select: {
      id: true,
      name: true,
      category: true,
      address: true,
      phone: true,
      websiteUrl: true,
      ownerId: true,
      agencyId: true,
      gbpConnection: {
        select: { syncStatus: true, lastSyncedAt: true, gbpLocationId: true },
      },
    },
  })

  if (
    !business ||
    (role !== "ADMIN" &&
      business.ownerId !== userId &&
      business.agencyId !== userId)
  ) {
    notFound()
  }

  const base = `/dashboard/businesses/${id}`
  const syncStatus = business.gbpConnection?.syncStatus ?? null

  type CardStatus = "connected" | "error" | "pending" | "not-connected"
  const gbpCardStatus: CardStatus =
    syncStatus === "OK"           ? "connected"     :
    syncStatus === "ERROR"        ? "error"          :
    syncStatus === "PENDING"      ? "pending"        :
    /* DISCONNECTED or no row */    "not-connected"

  const gbpDescription =
    syncStatus === "OK"      ? "Synced — reviews, photos, and insights are up to date." :
    syncStatus === "ERROR"   ? "Sync failed. Open to see the error and reconnect." :
    syncStatus === "PENDING" ? "Initial sync in progress…" :
    "Connect your GBP location to start syncing."

  const features = [
    {
      href: `${base}/gbp`,
      title: "Google Business Profile",
      description: gbpDescription,
      status: gbpCardStatus,
      icon: "🔗",
    },
    {
      href: `${base}/health`,
      title: "Health Score",
      description: "View your profile completeness score and improvement tips.",
      status: "default",
      icon: "📊",
    },
    {
      href: `${base}/audits`,
      title: "AI Business Audit",
      description: "Run an AI-powered audit across 5 performance dimensions.",
      status: "default",
      icon: "🤖",
    },
    {
      href: `${base}/content`,
      title: "Content Studio",
      description: "Generate and schedule GBP posts, Facebook, and Instagram content.",
      status: "default",
      icon: "✏️",
    },
  ]

  return (
    <div className="p-8 max-w-4xl mx-auto">
      {/* Back */}
      <div className="mb-6">
        <Link
          href="/dashboard/businesses"
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          ← Businesses
        </Link>
      </div>

      {/* Header */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">
          {business.name ?? "Unnamed Business"}
        </h1>
        <p className="text-sm text-gray-500 mt-0.5">
          {[business.category, business.address].filter(Boolean).join(" · ") ||
            "No details added yet."}
        </p>
      </div>

      {/* Feature cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {features.map((f) => (
          <Link
            key={f.href}
            href={f.href}
            className="group flex gap-4 items-start bg-white rounded-xl border border-gray-200 hover:border-blue-300 hover:shadow-sm transition-all p-5"
          >
            <span className="text-2xl shrink-0 mt-0.5">{f.icon}</span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <p className="font-semibold text-gray-900 text-sm group-hover:text-blue-600 transition-colors">
                  {f.title}
                </p>
                {f.status === "connected" && (
                  <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-green-50 text-green-700">
                    Connected
                  </span>
                )}
                {f.status === "error" && (
                  <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-red-50 text-red-600">
                    Error
                  </span>
                )}
                {f.status === "pending" && (
                  <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-yellow-50 text-yellow-700">
                    Syncing
                  </span>
                )}
                {f.status === "not-connected" && (
                  <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">
                    Not connected
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-500 leading-relaxed">
                {f.description}
              </p>
            </div>
            <span className="ml-auto text-gray-300 group-hover:text-blue-400 text-lg shrink-0 transition-colors">
              →
            </span>
          </Link>
        ))}
      </div>
    </div>
  )
}
