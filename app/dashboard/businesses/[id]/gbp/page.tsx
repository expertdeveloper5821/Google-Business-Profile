"use client"

import { Suspense, useEffect, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  useGbpSyncStatus,
  useGbpConnect,
  useGbpDisconnect,
  useGbpSync,
} from "@/lib/hooks/use-gbp"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatRelative(iso: string | null): string {
  if (!iso) return "Never"
  const diff = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diff / 60_000)
  if (mins < 1) return "Just now"
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? "" : "s"} ago`
}

const STATUS_BADGE: Record<
  string,
  { label: string; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  PENDING: { label: "Pending", variant: "secondary" },
  OK: { label: "Synced", variant: "default" },
  ERROR: { label: "Error", variant: "destructive" },
  DISCONNECTED: { label: "Disconnected", variant: "outline" },
}

// ---------------------------------------------------------------------------
// Disconnect confirmation dialog
// ---------------------------------------------------------------------------

function DisconnectDialog({
  onConfirm,
  onClose,
  isPending,
}: {
  onConfirm: () => void
  onClose: () => void
  isPending: boolean
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Disconnect Google Business Profile?</DialogTitle>
          <DialogDescription>
            This will revoke access and stop syncing reviews and business data.
            Your existing synced data will be retained.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={onConfirm}
            disabled={isPending}
          >
            {isPending ? "Disconnecting…" : "Disconnect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Inner page (uses useSearchParams — must be inside Suspense)
// ---------------------------------------------------------------------------

function GbpPageInner() {
  const params = useParams<{ id: string }>()
  const businessId = params.id
  const searchParams = useSearchParams()
  const oauthError = searchParams.get("error")

  const { data: status, isLoading } = useGbpSyncStatus(businessId)
  const connect = useGbpConnect(businessId)
  const disconnect = useGbpDisconnect(businessId)
  const sync = useGbpSync(businessId)

  const [showDisconnect, setShowDisconnect] = useState(false)

  // Redirect browser to Google OAuth URL when connect mutation succeeds
  useEffect(() => {
    if (connect.data?.authUrl) {
      window.location.href = connect.data.authUrl
    }
  }, [connect.data])

  async function handleConnect() {
    await connect.mutateAsync()
  }

  async function handleDisconnect() {
    await disconnect.mutateAsync()
    setShowDisconnect(false)
  }

  const isConnected = status?.connected && status.syncStatus !== "DISCONNECTED"
  const badgeInfo =
    status?.syncStatus ? STATUS_BADGE[status.syncStatus] : null

  return (
    <div className="p-8 max-w-2xl mx-auto">
      {/* Back link */}
      <div className="mb-6">
        <Link
          href="/dashboard/businesses"
          className="text-sm text-gray-500 hover:text-gray-700"
        >
          ← Businesses
        </Link>
      </div>

      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">
          Google Business Profile
        </h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Connect your GBP location to sync reviews, business info, and insights.
        </p>
      </div>

      {/* OAuth error banner */}
      {oauthError && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Connection failed:{" "}
          <span className="font-medium">{oauthError.replace(/_/g, " ")}</span>
          . Please try again.
        </div>
      )}

      {/* Connect error banner */}
      {connect.error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {connect.error.message}
        </div>
      )}

      {/* Disconnect error banner */}
      {disconnect.error && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {disconnect.error.message}
        </div>
      )}

      {/* Status card */}
      <div className="rounded-xl border border-gray-200 bg-white p-6 space-y-5">
        {isLoading ? (
          <div className="space-y-3">
            <div className="h-5 w-48 bg-gray-100 rounded animate-pulse" />
            <div className="h-4 w-32 bg-gray-100 rounded animate-pulse" />
          </div>
        ) : (
          <>
            {/* Connection state */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-sm font-semibold text-gray-900">
                    {isConnected ? "Connected" : "Not connected"}
                  </span>
                  {badgeInfo && (
                    <Badge variant={badgeInfo.variant}>{badgeInfo.label}</Badge>
                  )}
                </div>

                {isConnected && status?.gbpLocationId && (
                  <p className="text-xs text-gray-500 font-mono">
                    {status.gbpLocationId}
                  </p>
                )}
              </div>

              {isConnected ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowDisconnect(true)}
                >
                  Disconnect
                </Button>
              ) : (
                <Button
                  size="sm"
                  onClick={handleConnect}
                  disabled={connect.isPending}
                >
                  {connect.isPending ? "Redirecting…" : "Connect GBP"}
                </Button>
              )}
            </div>

            {/* Sync details */}
            {isConnected && (
              <div className="border-t border-gray-100 pt-4 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-gray-400 uppercase tracking-wide mb-0.5">
                    Last synced
                  </p>
                  <p className="text-gray-700 font-medium">
                    {formatRelative(status?.lastSyncedAt ?? null)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-400 uppercase tracking-wide mb-0.5">
                    Connected since
                  </p>
                  <p className="text-gray-700 font-medium">
                    {status?.connectedAt
                      ? new Date(status.connectedAt).toLocaleDateString()
                      : "—"}
                  </p>
                </div>
              </div>
            )}

            {/* Sync error detail */}
            {status?.syncStatus === "ERROR" && status.syncError && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium mb-0.5">Last sync error</p>
                    <p className="font-mono text-xs">{status.syncError}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="shrink-0 border-amber-300 text-amber-800 hover:bg-amber-100"
                    onClick={() => sync.mutate()}
                    disabled={sync.isPending}
                  >
                    {sync.isPending ? "Retrying…" : "Retry sync"}
                  </Button>
                </div>
                {sync.error && (
                  <p className="mt-2 text-xs text-red-600 font-medium">{sync.error.message}</p>
                )}
              </div>
            )}

            {/* Info when not connected */}
            {!isConnected && !isLoading && (
              <div className="border-t border-gray-100 pt-4 text-sm text-gray-500 space-y-2">
                <p>Connecting will allow the platform to:</p>
                <ul className="list-disc list-inside space-y-1">
                  <li>Sync your business name, address, phone and hours</li>
                  <li>Import customer reviews and enable AI reply suggestions</li>
                  <li>Track search impressions and performance insights</li>
                </ul>
              </div>
            )}
          </>
        )}
      </div>

      {/* Auto-refresh notice */}
      {isConnected && (
        <p className="mt-4 text-xs text-gray-400 text-center">
          Status updates automatically every 30 seconds.
        </p>
      )}

      {/* Disconnect dialog */}
      {showDisconnect && (
        <DisconnectDialog
          onConfirm={handleDisconnect}
          onClose={() => setShowDisconnect(false)}
          isPending={disconnect.isPending}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page export — wraps inner component in Suspense (required for useSearchParams)
// ---------------------------------------------------------------------------

export default function GbpPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 max-w-2xl mx-auto space-y-4">
          <div className="h-8 w-48 bg-gray-100 rounded animate-pulse" />
          <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
        </div>
      }
    >
      <GbpPageInner />
    </Suspense>
  )
}
