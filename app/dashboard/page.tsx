import Link from "next/link"
import { auth } from "@/auth"
import { db } from "@/lib/db"

export default async function DashboardPage() {
  const session = await auth()
  const userId = session!.user.id

  const [businessCount, recentBusinesses] = await Promise.all([
    db.businessProfile.count({ where: { ownerId: userId } }),
    db.businessProfile.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, name: true, category: true, gbpConnection: { select: { syncStatus: true } } },
    }),
  ])

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Overview</h1>
      <p className="text-sm text-gray-500 mb-8">
        Welcome back, {session!.user.name ?? session!.user.email}
      </p>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        <StatCard label="Businesses" value={businessCount} />
        <StatCard label="GBP Connected" value={recentBusinesses.filter((b) => b.gbpConnection).length} />
        <StatCard label="Plan" value={session!.user.subscriptionPlan ?? "FREE"} />
      </div>

      {/* Recent businesses */}
      <div className="bg-white rounded-xl border border-gray-200">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 className="font-semibold text-gray-900 text-sm">Recent businesses</h2>
          <Link href="/dashboard/businesses" className="text-xs text-blue-600 hover:underline">
            View all
          </Link>
        </div>

        {recentBusinesses.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-sm text-gray-500 mb-4">No businesses yet.</p>
            <Link
              href="/dashboard/businesses/new"
              className="inline-block px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              Add your first business
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {recentBusinesses.map((b) => (
              <li key={b.id}>
                <Link
                  href={`/dashboard/businesses/${b.id}`}
                  className="flex items-center justify-between px-5 py-3 hover:bg-gray-50 transition-colors"
                >
                  <div>
                    <p className="text-sm font-medium text-gray-900">{b.name ?? "Unnamed"}</p>
                    {b.category && <p className="text-xs text-gray-400">{b.category}</p>}
                  </div>
                  <span
                    className={[
                      "text-xs font-medium px-2 py-0.5 rounded-full",
                      b.gbpConnection
                        ? "bg-green-50 text-green-700"
                        : "bg-gray-100 text-gray-500",
                    ].join(" ")}
                  >
                    {b.gbpConnection ? "GBP connected" : "Not connected"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 px-5 py-4">
      <p className="text-xs text-gray-500 mb-1">{label}</p>
      <p className="text-2xl font-bold text-gray-900">{value}</p>
    </div>
  )
}
