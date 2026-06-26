import { auth } from "@/auth"
import { db } from "@/lib/db"
import { PLAN_LIMITS } from "@/lib/plans/limits"
import { PLANS } from "@/lib/constants"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Plan feature matrix
// ---------------------------------------------------------------------------

const PLAN_FEATURES: Record<
  string,
  { label: string; free: string; pro: string; agency: string }[]
> = {
  limits: [
    {
      label: "Businesses",
      free: `${PLAN_LIMITS.FREE.businesses}`,
      pro: "Unlimited",
      agency: `${PLAN_LIMITS.AGENCY.businesses}`,
    },
    {
      label: "AI Credits / month",
      free: `${PLAN_LIMITS.FREE.aiCreditsPerMonth}`,
      pro: `${PLAN_LIMITS.PRO.aiCreditsPerMonth}`,
      agency: "Unlimited",
    },
    {
      label: "Audits per business",
      free: `${PLAN_LIMITS.FREE.auditsPerBusinessPer30Days} / 30 days`,
      pro: "Unlimited",
      agency: "Unlimited",
    },
    {
      label: "Keywords per profile",
      free: `${PLAN_LIMITS.FREE.keywordsPerProfile}`,
      pro: `${PLAN_LIMITS.PRO.keywordsPerProfile}`,
      agency: `${PLAN_LIMITS.AGENCY.keywordsPerProfile}`,
    },
  ],
}

// ---------------------------------------------------------------------------
// Plan card
// ---------------------------------------------------------------------------

function PlanCard({
  name,
  current,
  children,
}: {
  name: string
  current: boolean
  children: React.ReactNode
}) {
  return (
    <div
      className={`rounded-xl border p-5 flex flex-col gap-3 ${
        current
          ? "border-indigo-500 bg-indigo-50"
          : "border-gray-200 bg-white"
      }`}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-gray-900 capitalize">
          {name.toLowerCase()}
        </h2>
        {current && (
          <Badge variant="secondary" className="text-xs">
            Current plan
          </Badge>
        )}
      </div>
      {children}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page (server component — reads session + subscription from DB)
// ---------------------------------------------------------------------------

export default async function BillingPage() {
  const session = await auth()
  const userId = session?.user?.id

  const subscription = userId
    ? await db.subscription.findUnique({
        where: { userId },
        select: {
          plan: true,
          status: true,
          aiCreditsUsed: true,
          aiCreditsMax: true,
          billingCycleStart: true,
        },
      })
    : null

  const currentPlan = subscription?.plan ?? PLANS.FREE

  // Count AI credits used this calendar month
  const cycleStart = new Date()
  cycleStart.setDate(1)
  cycleStart.setHours(0, 0, 0, 0)
  const aiCreditsThisMonth = userId
    ? await db.aiCreditUsage.count({
        where: { userId, createdAt: { gte: cycleStart } },
      })
    : 0

  const creditLimit =
    currentPlan === PLANS.FREE
      ? PLAN_LIMITS.FREE.aiCreditsPerMonth
      : currentPlan === PLANS.PRO
        ? PLAN_LIMITS.PRO.aiCreditsPerMonth
        : null // Agency: unlimited

  const features = PLAN_FEATURES.limits

  return (
    <div className="p-8 max-w-3xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Billing &amp; Plans</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Manage your subscription and view plan limits.
        </p>
      </div>

      {/* Current usage summary */}
      <div className="rounded-xl border border-gray-200 bg-white p-5 mb-8">
        <h2 className="text-sm font-semibold text-gray-700 mb-3">This month&apos;s usage</h2>
        <div className="flex items-end gap-2">
          <span className="text-2xl font-bold text-gray-900">{aiCreditsThisMonth}</span>
          <span className="text-sm text-gray-500 mb-0.5">
            / {creditLimit === null ? "Unlimited" : creditLimit} AI credits used
          </span>
        </div>
        {creditLimit !== null && (
          <div className="mt-2 h-2 w-full rounded-full bg-gray-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-500 transition-all"
              style={{
                width: `${Math.min(100, (aiCreditsThisMonth / creditLimit) * 100)}%`,
              }}
            />
          </div>
        )}
        <p className="mt-2 text-xs text-gray-400">
          Resets on the 1st of each month.
          {subscription?.status && subscription.status !== "ACTIVE" && (
            <span className="ml-2 text-amber-600 font-medium">
              Subscription status: {subscription.status}
            </span>
          )}
        </p>
      </div>

      {/* Plan cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
        {[PLANS.FREE, PLANS.PRO, PLANS.AGENCY].map((plan) => (
          <PlanCard key={plan} name={plan} current={currentPlan === plan}>
            <ul className="space-y-1.5 text-sm text-gray-600">
              {features.map((f) => (
                <li key={f.label} className="flex justify-between gap-2">
                  <span className="text-gray-500">{f.label}</span>
                  <span className="font-medium text-gray-800 text-right">
                    {plan === PLANS.FREE
                      ? f.free
                      : plan === PLANS.PRO
                        ? f.pro
                        : f.agency}
                  </span>
                </li>
              ))}
            </ul>
          </PlanCard>
        ))}
      </div>

      {/* Upgrade note */}
      {currentPlan === PLANS.FREE && (
        <p className="text-sm text-gray-500 text-center">
          To upgrade, contact your account manager or use the in-app upgrade
          flow when you hit a plan limit.
        </p>
      )}
    </div>
  )
}
