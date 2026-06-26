import Link from "next/link"

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center p-24">
      <h1 className="text-4xl font-bold text-foreground">
        GBP AI Growth Platform
      </h1>
      <p className="mt-4 text-muted-foreground">
        AI-powered Google Business Profile optimization
      </p>
      <div className="mt-8 flex gap-4">
        <Link
          href="/api/auth/signin"
          className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg transition-colors"
        >
          Sign In
        </Link>
        <Link
          href="/api/auth/signin"
          className="px-6 py-2.5 border border-gray-300 hover:bg-gray-50 text-gray-700 font-semibold rounded-lg transition-colors"
        >
          Sign Up
        </Link>
      </div>
    </main>
  );
}
