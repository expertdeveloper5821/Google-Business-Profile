"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"

type Step = 1 | 2 | 3

const TOTAL_STEPS = 3

const PLAN_OPTIONS = [
  {
    id: "FREE",
    label: "Free",
    description: "1 business, 10 AI credits/month",
  },
  {
    id: "PRO",
    label: "Pro",
    description: "Unlimited businesses, 100 AI credits/month",
  },
  {
    id: "AGENCY",
    label: "Agency",
    description: "Up to 50 client businesses, white-label reports",
  },
]

export default function OnboardingPage() {
  const router = useRouter()
  const { update } = useSession()
  const [step, setStep] = useState<Step>(1)
  const [businessName, setBusinessName] = useState("")
  const [selectedPlan, setSelectedPlan] = useState("FREE")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function complete() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/user/onboarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ businessName, plan: selectedPlan }),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data?.error ?? "Failed to complete onboarding")
      }
      await update({ onboarded: true })
      router.push("/dashboard")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong")
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm border border-gray-200 p-8">
        {/* Progress indicator */}
        <div className="flex items-center gap-2 mb-8">
          {([1, 2, 3] as Step[]).map((s) => (
            <div key={s} className="flex items-center gap-2 flex-1">
              <div
                className={[
                  "w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold shrink-0",
                  step >= s
                    ? "bg-blue-600 text-white"
                    : "bg-gray-100 text-gray-400",
                ].join(" ")}
              >
                {s}
              </div>
              {s < TOTAL_STEPS && (
                <div
                  className={[
                    "h-0.5 flex-1",
                    step > s ? "bg-blue-600" : "bg-gray-200",
                  ].join(" ")}
                />
              )}
            </div>
          ))}
        </div>

        {/* Step 1: Welcome */}
        {step === 1 && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-2">
              Welcome to GBP AI Growth Platform
            </h1>
            <p className="text-gray-500 mb-6">
              Let&apos;s get your account set up in a few quick steps.
            </p>
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="businessName"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  What&apos;s your primary business name?
                </label>
                <input
                  id="businessName"
                  type="text"
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="e.g. Acme Plumbing"
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <button
              onClick={() => setStep(2)}
              disabled={!businessName.trim()}
              className="mt-6 w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition-colors"
            >
              Continue
            </button>
          </div>
        )}

        {/* Step 2: Plan selection */}
        {step === 2 && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-2">
              Choose your plan
            </h1>
            <p className="text-gray-500 mb-6">
              You can upgrade at any time from the billing page.
            </p>
            <div className="space-y-3">
              {PLAN_OPTIONS.map((plan) => (
                <button
                  key={plan.id}
                  onClick={() => setSelectedPlan(plan.id)}
                  className={[
                    "w-full text-left border rounded-lg px-4 py-3 transition-colors",
                    selectedPlan === plan.id
                      ? "border-blue-600 bg-blue-50"
                      : "border-gray-200 hover:border-gray-300",
                  ].join(" ")}
                >
                  <p className="font-semibold text-gray-900">{plan.label}</p>
                  <p className="text-sm text-gray-500 mt-0.5">
                    {plan.description}
                  </p>
                </button>
              ))}
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setStep(1)}
                className="flex-1 border border-gray-300 text-gray-700 font-semibold py-2.5 rounded-lg hover:bg-gray-50 transition-colors"
              >
                Back
              </button>
              <button
                onClick={() => setStep(3)}
                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 rounded-lg transition-colors"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Confirmation */}
        {step === 3 && (
          <div>
            <h1 className="text-2xl font-bold text-gray-900 mb-2">
              You&apos;re all set!
            </h1>
            <p className="text-gray-500 mb-6">
              Here&apos;s a summary of your setup:
            </p>
            <div className="bg-gray-50 rounded-lg p-4 space-y-2 mb-6">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Business name</span>
                <span className="font-medium text-gray-900">{businessName}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Plan</span>
                <span className="font-medium text-gray-900">
                  {PLAN_OPTIONS.find((p) => p.id === selectedPlan)?.label}
                </span>
              </div>
            </div>

            {error && (
              <p className="text-sm text-red-600 mb-4">{error}</p>
            )}

            <div className="flex gap-3">
              <button
                onClick={() => setStep(2)}
                disabled={loading}
                className="flex-1 border border-gray-300 text-gray-700 font-semibold py-2.5 rounded-lg hover:bg-gray-50 disabled:opacity-50 transition-colors"
              >
                Back
              </button>
              <button
                onClick={complete}
                disabled={loading}
                className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition-colors"
              >
                {loading ? "Setting up…" : "Go to Dashboard"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
