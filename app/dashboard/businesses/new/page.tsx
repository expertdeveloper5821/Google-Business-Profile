"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { useCreateBusiness, type CreateBusinessInput } from "@/lib/hooks/use-businesses"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const EMPTY_FORM: CreateBusinessInput = {
  name: "",
  address: "",
  phone: "",
  websiteUrl: "",
  category: "",
  description: "",
}

export default function NewBusinessPage() {
  const router = useRouter()
  const create = useCreateBusiness()
  const [form, setForm] = useState<CreateBusinessInput>(EMPTY_FORM)

  function set(field: keyof CreateBusinessInput) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((prev) => ({ ...prev, [field]: e.target.value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    await create.mutateAsync(form)
    router.push("/dashboard/businesses")
  }

  return (
    <div className="p-8 max-w-xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <Link
          href="/dashboard/businesses"
          className="text-sm text-gray-500 hover:text-gray-700 mb-3 inline-block"
        >
          ← Back to Businesses
        </Link>
        <h1 className="text-2xl font-bold text-gray-900">Add Business</h1>
        <p className="text-sm text-gray-500 mt-0.5">
          Create a new Google Business Profile to manage.
        </p>
      </div>

      {/* Form */}
      <form onSubmit={handleSubmit} className="space-y-5 bg-white rounded-xl border border-gray-200 p-6">
        {/* Name */}
        <div className="space-y-1.5">
          <Label htmlFor="name">
            Business name <span className="text-red-500">*</span>
          </Label>
          <Input
            id="name"
            placeholder="e.g. Acme Plumbing"
            value={form.name}
            onChange={set("name")}
            required
          />
        </div>

        {/* Category */}
        <div className="space-y-1.5">
          <Label htmlFor="category">Category</Label>
          <Input
            id="category"
            placeholder="e.g. Plumber"
            value={form.category}
            onChange={set("category")}
          />
        </div>

        {/* Address */}
        <div className="space-y-1.5">
          <Label htmlFor="address">Address</Label>
          <Input
            id="address"
            placeholder="e.g. 123 Main St, London"
            value={form.address}
            onChange={set("address")}
          />
        </div>

        {/* Phone */}
        <div className="space-y-1.5">
          <Label htmlFor="phone">Phone</Label>
          <Input
            id="phone"
            type="tel"
            placeholder="e.g. +44 20 1234 5678"
            value={form.phone}
            onChange={set("phone")}
          />
        </div>

        {/* Website */}
        <div className="space-y-1.5">
          <Label htmlFor="websiteUrl">Website</Label>
          <Input
            id="websiteUrl"
            type="url"
            placeholder="https://example.com"
            value={form.websiteUrl}
            onChange={set("websiteUrl")}
          />
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <Label htmlFor="description">Description</Label>
          <textarea
            id="description"
            rows={3}
            placeholder="Brief description of your business…"
            value={form.description}
            onChange={set("description")}
            className="w-full border border-input bg-background rounded-md px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
          />
        </div>

        {/* Error */}
        {create.error && (
          <p className="text-sm text-red-600">{create.error.message}</p>
        )}

        {/* Actions */}
        <div className="flex gap-3 pt-1">
          <Button variant="outline" asChild>
            <Link href="/dashboard/businesses">Cancel</Link>
          </Button>
          <Button type="submit" disabled={create.isPending || !form.name.trim()}>
            {create.isPending ? "Creating…" : "Create business"}
          </Button>
        </div>
      </form>
    </div>
  )
}
