"use client"

import { useState } from "react"
import Link from "next/link"
import {
  useBusinesses,
  useDeleteBusiness,
  useUpdateBusiness,
  type Business,
  type CreateBusinessInput,
} from "@/lib/hooks/use-businesses"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"

// ---------------------------------------------------------------------------
// Edit dialog
// ---------------------------------------------------------------------------

function EditDialog({
  business,
  onClose,
}: {
  business: Business
  onClose: () => void
}) {
  const update = useUpdateBusiness(business.id)
  const [form, setForm] = useState<Omit<CreateBusinessInput, "name"> & { name: string }>({
    name: business.name ?? "",
    address: business.address ?? "",
    phone: business.phone ?? "",
    websiteUrl: business.websiteUrl ?? "",
    category: business.category ?? "",
    description: business.description ?? "",
  })

  function set(field: keyof typeof form) {
    return (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }))
  }

  async function handleSave() {
    await update.mutateAsync(form)
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Business</DialogTitle>
          <DialogDescription>Update your business profile details.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1">
            <Label htmlFor="edit-name">Business name *</Label>
            <Input id="edit-name" value={form.name} onChange={set("name")} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-category">Category</Label>
            <Input id="edit-category" value={form.category} onChange={set("category")} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-address">Address</Label>
            <Input id="edit-address" value={form.address} onChange={set("address")} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-phone">Phone</Label>
            <Input id="edit-phone" type="tel" value={form.phone} onChange={set("phone")} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-website">Website</Label>
            <Input id="edit-website" type="url" value={form.websiteUrl} onChange={set("websiteUrl")} />
          </div>
        </div>

        {update.error && (
          <p className="text-sm text-red-600">{update.error.message}</p>
        )}

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={update.isPending}>Cancel</Button>
          </DialogClose>
          <Button
            onClick={handleSave}
            disabled={update.isPending || !form.name.trim()}
          >
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Delete confirmation dialog
// ---------------------------------------------------------------------------

function DeleteDialog({
  business,
  onClose,
}: {
  business: Business
  onClose: () => void
}) {
  const deleteBusiness = useDeleteBusiness()

  async function handleDelete() {
    await deleteBusiness.mutateAsync(business.id)
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete business?</DialogTitle>
          <DialogDescription>
            This will permanently remove{" "}
            <strong>{business.name ?? "this business"}</strong> and all associated
            data. This action cannot be undone.
          </DialogDescription>
        </DialogHeader>

        {deleteBusiness.error && (
          <p className="text-sm text-red-600">{deleteBusiness.error.message}</p>
        )}

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={deleteBusiness.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={deleteBusiness.isPending}
          >
            {deleteBusiness.isPending ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---------------------------------------------------------------------------
// Business row
// ---------------------------------------------------------------------------

function BusinessRow({
  business,
  onEdit,
  onDelete,
}: {
  business: Business
  onEdit: () => void
  onDelete: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4 bg-white rounded-lg border border-gray-200 hover:border-gray-300 transition-colors">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="font-medium text-gray-900 truncate">
            {business.name ?? "Unnamed business"}
          </p>
          {business.agentEnabled && (
            <Badge variant="secondary" className="text-xs shrink-0">AI Agent</Badge>
          )}
        </div>
        <p className="text-sm text-gray-500 truncate mt-0.5">
          {[business.category, business.address].filter(Boolean).join(" · ") || "No details yet"}
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <Button asChild variant="default" size="sm">
          <Link href={`/dashboard/businesses/${business.id}`}>Manage</Link>
        </Button>
        <Button variant="outline" size="sm" onClick={onEdit}>
          Edit
        </Button>
        <Button variant="destructive" size="sm" onClick={onDelete}>
          Delete
        </Button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function BusinessesPage() {
  const { data: businesses, isLoading, error } = useBusinesses()
  const [editing, setEditing] = useState<Business | null>(null)
  const [deleting, setDeleting] = useState<Business | null>(null)

  return (
    <div className="p-8 max-w-3xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Businesses</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Manage your Google Business Profiles
          </p>
        </div>
        <Button asChild>
          <Link href="/dashboard/businesses/new">Add Business</Link>
        </Button>
      </div>

      {/* States */}
      {isLoading && (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-gray-100 rounded-lg animate-pulse" />
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error.message}
        </div>
      )}

      {businesses && businesses.length === 0 && (
        <div className="text-center py-16 border-2 border-dashed border-gray-200 rounded-xl">
          <p className="text-gray-500 mb-4">No businesses yet.</p>
          <Button asChild>
            <Link href="/dashboard/businesses/new">Add your first business</Link>
          </Button>
        </div>
      )}

      {businesses && businesses.length > 0 && (
        <div className="space-y-3">
          {businesses.map((b) => (
            <BusinessRow
              key={b.id}
              business={b}
              onEdit={() => setEditing(b)}
              onDelete={() => setDeleting(b)}
            />
          ))}
        </div>
      )}

      {/* Dialogs */}
      {editing && (
        <EditDialog business={editing} onClose={() => setEditing(null)} />
      )}
      {deleting && (
        <DeleteDialog business={deleting} onClose={() => setDeleting(null)} />
      )}
    </div>
  )
}
