"use client"

import { Suspense, useEffect, useState } from "react"
import { useParams, useSearchParams } from "next/navigation"
import Image from "next/image"
import Link from "next/link"
import {
  useSocialConnections,
  useFacebookConnect,
  useInstagramConnect,
  useSocialDisconnect,
  type SocialConnection,
} from "@/lib/hooks/use-social"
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
  CONNECTED: { label: "Connected", variant: "default" },
  DISCONNECTED: { label: "Disconnected", variant: "outline" },
  EXPIRED: { label: "Token Expired", variant: "destructive" },
}

const PLATFORM_META = {
  FACEBOOK: {
    label: "Facebook",
    description: "Publish posts to your Facebook Page and collect engagement metrics.",
    icon: "🟦",
    color: "bg-blue-50 border-blue-200",
  },
  INSTAGRAM: {
    label: "Instagram",
    description:
      "Publish content to Instagram Business. Requires Facebook to be connected first.",
    icon: "🟣",
    color: "bg-purple-50 border-purple-200",
  },
}

// ---------------------------------------------------------------------------
// Disconnect dialog
// ---------------------------------------------------------------------------

function DisconnectDialog({
  platform,
  onConfirm,
  onClose,
  isPending,
}: {
  platform: string
  onConfirm: () => void
  onClose: () => void
  isPending: boolean
}) {
  const isFacebook = platform === "FACEBOOK"
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Disconnect {PLATFORM_META[platform as keyof typeof PLATFORM_META]?.label ?? platform}?</DialogTitle>
          <DialogDescription>
            {isFacebook
              ? "This will also disconnect Instagram (they share the same token). Scheduled posts to these platforms will no longer be published."
              : "Scheduled posts to Instagram will no longer be published."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button variant="destructive" onClick={onConfirm} disabled={isPending}>
            {isPending ? "Disconnecting…" : "Disconnect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Platform connection card
// ---------------------------------------------------------------------------

function PlatformCard({
  platform,
  connection,
  isFacebookConnected,
  onFacebookConnect,
  onInstagramConnect,
  onDisconnect,
  isConnecting,
  isDisconnecting,
}: {
  platform: "FACEBOOK" | "INSTAGRAM"
  connection: SocialConnection | undefined
  isFacebookConnected: boolean
  onFacebookConnect: () => void
  onInstagramConnect: () => void
  onDisconnect: (platform: string) => void
  isConnecting: boolean
  isDisconnecting: boolean
}) {
  const meta = PLATFORM_META[platform]
  const isConnected = connection?.status === "CONNECTED"
  const isExpired = connection?.status === "EXPIRED"
  const badgeInfo = connection ? STATUS_BADGE[connection.status] : null
  const [showDisconnect, setShowDisconnect] = useState(false)

  function handleConnect() {
    if (platform === "FACEBOOK") {
      onFacebookConnect()
    } else {
      onInstagramConnect()
    }
  }

  function handleDisconnect() {
    onDisconnect(platform)
    setShowDisconnect(false)
  }

  const connectLabel =
    platform === "INSTAGRAM" && !isFacebookConnected
      ? "Connect Facebook First"
      : isExpired
      ? "Reconnect"
      : `Connect ${meta.label}`

  const connectDisabled =
    isConnecting ||
    (platform === "INSTAGRAM" && !isFacebookConnected)

  return (
    <>
      <div className={`rounded-xl border p-6 space-y-4 ${meta.color}`}>
        {/* Header row */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {connection?.pageImageUrl ? (
              <div className="relative w-10 h-10 rounded-full overflow-hidden border border-gray-200">
                <Image
                  src={connection.pageImageUrl}
                  alt={connection.pageName ?? platform}
                  fill
                  className="object-cover"
                />
              </div>
            ) : (
              <div className="w-10 h-10 rounded-full bg-white border border-gray-200 flex items-center justify-center text-xl select-none">
                {meta.icon}
              </div>
            )}
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-gray-900">
                  {meta.label}
                </span>
                {badgeInfo && (
                  <Badge variant={badgeInfo.variant}>{badgeInfo.label}</Badge>
                )}
              </div>
              {connection?.pageName && (
                <p className="text-xs text-gray-500 mt-0.5">{connection.pageName}</p>
              )}
            </div>
          </div>

          {isConnected ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowDisconnect(true)}
              disabled={isDisconnecting}
            >
              Disconnect
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={handleConnect}
              disabled={connectDisabled}
              title={
                platform === "INSTAGRAM" && !isFacebookConnected
                  ? "Connect Facebook first to enable Instagram"
                  : undefined
              }
            >
              {isConnecting ? "Redirecting…" : connectLabel}
            </Button>
          )}
        </div>

        {/* Description */}
        <p className="text-sm text-gray-600">{meta.description}</p>

        {/* Sync detail for connected accounts */}
        {isConnected && (
          <div className="border-t border-white/60 pt-3 grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-gray-400 uppercase tracking-wide mb-0.5">
                Last synced
              </p>
              <p className="text-gray-700 font-medium">
                {formatRelative(connection?.lastSyncedAt ?? null)}
              </p>
            </div>
            {connection?.tokenExpiry && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-0.5">
                  Token expires
                </p>
                <p className="text-gray-700 font-medium">
                  {new Date(connection.tokenExpiry).toLocaleDateString()}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Token expired recovery panel */}
        {isExpired && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <p className="font-medium mb-0.5">Access token expired</p>
            <p>
              Reconnect {meta.label} to restore publishing.{" "}
              {platform === "FACEBOOK" &&
                "This will also refresh Instagram access."}
            </p>
          </div>
        )}

        {/* Instagram prerequisite notice */}
        {platform === "INSTAGRAM" && !isFacebookConnected && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Connect Facebook first — Instagram is linked through your Facebook Page.
          </div>
        )}
      </div>

      {showDisconnect && (
        <DisconnectDialog
          platform={platform}
          onConfirm={handleDisconnect}
          onClose={() => setShowDisconnect(false)}
          isPending={isDisconnecting}
        />
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Inner page (uses useSearchParams — must be wrapped in Suspense)
// ---------------------------------------------------------------------------

function SocialPageInner() {
  const params = useParams<{ id: string }>()
  const businessId = params.id
  const searchParams = useSearchParams()
  const oauthError = searchParams.get("error")

  const { data, isLoading } = useSocialConnections(businessId)
  const fbConnect = useFacebookConnect(businessId)
  const igConnect = useInstagramConnect(businessId)
  const disconnect = useSocialDisconnect(businessId)

  const connections = data?.connections ?? []
  const fbConnection = connections.find((c) => c.platform === "FACEBOOK")
  const igConnection = connections.find((c) => c.platform === "INSTAGRAM")
  const isFacebookConnected = fbConnection?.status === "CONNECTED"

  // Redirect to Meta OAuth when connect mutation resolves
  useEffect(() => {
    if (fbConnect.data?.authUrl) {
      window.location.href = fbConnect.data.authUrl
    }
  }, [fbConnect.data])

  const mutationError =
    fbConnect.error?.message ??
    igConnect.error?.message ??
    disconnect.error?.message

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
        <h1 className="text-2xl font-bold text-gray-900">Social Media</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Connect Facebook and Instagram to publish content directly from the platform.
        </p>
      </div>

      {/* OAuth error banner */}
      {oauthError && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          Connection failed:{" "}
          <span className="font-medium">{oauthError.replace(/_/g, " ")}</span>
          . Please try again or check that you approved the requested permissions.
        </div>
      )}

      {/* Mutation error banner */}
      {mutationError && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {mutationError}
        </div>
      )}

      {/* Platform cards */}
      {isLoading ? (
        <div className="space-y-4">
          <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
          <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
        </div>
      ) : (
        <div className="space-y-4">
          <PlatformCard
            platform="FACEBOOK"
            connection={fbConnection}
            isFacebookConnected={isFacebookConnected}
            onFacebookConnect={() => fbConnect.mutate()}
            onInstagramConnect={() => igConnect.mutate()}
            onDisconnect={(p) => disconnect.mutate(p)}
            isConnecting={fbConnect.isPending}
            isDisconnecting={disconnect.isPending}
          />
          <PlatformCard
            platform="INSTAGRAM"
            connection={igConnection}
            isFacebookConnected={isFacebookConnected}
            onFacebookConnect={() => fbConnect.mutate()}
            onInstagramConnect={() => igConnect.mutate()}
            onDisconnect={(p) => disconnect.mutate(p)}
            isConnecting={igConnect.isPending}
            isDisconnecting={disconnect.isPending}
          />
        </div>
      )}

      <p className="mt-4 text-xs text-gray-400 text-center">
        Status updates automatically every 30 seconds.
      </p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page export
// ---------------------------------------------------------------------------

export default function SocialPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 max-w-2xl mx-auto space-y-4">
          <div className="h-8 w-48 bg-gray-100 rounded animate-pulse" />
          <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
          <div className="h-40 bg-gray-100 rounded-xl animate-pulse" />
        </div>
      }
    >
      <SocialPageInner />
    </Suspense>
  )
}
