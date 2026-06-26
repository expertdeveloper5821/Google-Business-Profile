"use client"

import Link from "next/link"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"

interface UpgradePromptProps {
  open: boolean
  onDismiss: () => void
  featureName: string
  currentLimit: string
  targetPlan: "PRO" | "AGENCY"
}

// Reusable modal shown whenever a plan-gated action is blocked.
// Requires explicit dismiss so the user consciously acknowledges the limit.
export function UpgradePrompt({
  open,
  onDismiss,
  featureName,
  currentLimit,
  targetPlan,
}: UpgradePromptProps) {
  const planLabel = targetPlan === "PRO" ? "Pro" : "Agency"

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onDismiss()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upgrade to {planLabel}</DialogTitle>
          <DialogDescription>
            You&apos;ve reached the limit for <strong>{featureName}</strong> on
            your current plan ({currentLimit}). Upgrade to {planLabel} to
            continue.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" onClick={onDismiss}>
              Dismiss
            </Button>
          </DialogClose>
          <Button asChild>
            <Link href="/dashboard/billing">View Plans</Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
