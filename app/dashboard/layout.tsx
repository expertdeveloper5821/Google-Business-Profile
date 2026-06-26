import { auth } from "@/auth"
import { redirect } from "next/navigation"
import { SidebarNav } from "@/components/dashboard/sidebar-nav"

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const session = await auth()
  if (!session?.user) redirect("/api/auth/signin")

  return (
    <div className="min-h-screen flex bg-gray-50">
      <SidebarNav
        userEmail={session.user.email ?? ""}
        userName={session.user.name}
      />
      <main className="flex-1 overflow-auto">{children}</main>
    </div>
  )
}
