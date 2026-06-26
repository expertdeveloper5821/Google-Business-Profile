// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BusinessSnapshot {
  name: string | null
  address: string | null
  phone: string | null
  websiteUrl: string | null
  category: string | null
  description: string | null
  businessHours: Record<string, unknown> | null
  photoCount: number
  reviewCount: number
  averageRating: number  // 0–5; ignored when reviewCount === 0
  recentPostCount: number  // published posts in the last 30 days
  keywordCount: number
  totalImpressions28d: number | null
}

export interface FactorBreakdown {
  factor: string
  label: string
  score: number
  maxScore: number
  weight: number    // 0–1
  deficit: number   // maxScore - score
  dataGap: boolean
}

export interface Recommendation {
  factor: string
  action: string
  priority: number  // weight × deficit — higher means more impactful
  dataGap: boolean
}

export interface HealthScoreResult {
  score: number                    // integer in [0, 100]
  profileCompletenessScore: number // 0–25
  reviewScore: number              // 0–25
  photoScore: number               // 0–15
  postFrequencyScore: number       // 0–15
  keywordPresenceScore: number     // 0–10
  localSeoScore: number            // 0–10
  factorBreakdown: FactorBreakdown[]
  recommendations: Recommendation[]
  dataGaps: string[]
}

// ---------------------------------------------------------------------------
// Score weights and caps (must sum to 1.0 / 100 pts total)
// ---------------------------------------------------------------------------

const WEIGHTS = {
  profileCompleteness: 0.25,
  review: 0.25,
  photo: 0.15,
  postFrequency: 0.15,
  keywordPresence: 0.10,
  localSeo: 0.10,
} as const

const MAX_SCORES = {
  profileCompleteness: 25,
  review: 25,
  photo: 15,
  postFrequency: 15,
  keywordPresence: 10,
  localSeo: 10,
} as const

// ---------------------------------------------------------------------------
// Sub-score helpers
// ---------------------------------------------------------------------------

function profileCompletenessScore(snap: BusinessSnapshot): { score: number; dataGap: boolean } {
  const present = [
    snap.name,
    snap.address,
    snap.phone,
    snap.websiteUrl,
    snap.category,
    snap.description,
    snap.businessHours,
  ].filter((v) => v !== null && v !== undefined && v !== "").length

  const score = Math.round((present / 7) * MAX_SCORES.profileCompleteness)
  return { score, dataGap: present === 0 }
}

function reviewScore(snap: BusinessSnapshot): { score: number; dataGap: boolean } {
  if (snap.reviewCount === 0) return { score: 0, dataGap: true }

  const half = MAX_SCORES.review / 2
  const quantityPart = Math.min(snap.reviewCount / 50, 1) * half
  const ratingPart = (snap.averageRating / 5) * half
  return { score: Math.round(quantityPart + ratingPart), dataGap: false }
}

function photoScore(snap: BusinessSnapshot): { score: number; dataGap: boolean } {
  const score = Math.round(Math.min(snap.photoCount / 10, 1) * MAX_SCORES.photo)
  return { score, dataGap: snap.photoCount === 0 }
}

function postFrequencyScore(snap: BusinessSnapshot): { score: number; dataGap: boolean } {
  const score = Math.round(Math.min(snap.recentPostCount / 4, 1) * MAX_SCORES.postFrequency)
  return { score, dataGap: snap.recentPostCount === 0 }
}

function keywordPresenceScore(snap: BusinessSnapshot): { score: number; dataGap: boolean } {
  const score = Math.round(Math.min(snap.keywordCount / 3, 1) * MAX_SCORES.keywordPresence)
  return { score, dataGap: snap.keywordCount === 0 }
}

function localSeoScore(snap: BusinessSnapshot): { score: number; dataGap: boolean } {
  const presentCount = [
    snap.name,
    snap.address,
    snap.phone,
    snap.category,
    snap.businessHours,
  ].filter((v) => v !== null && v !== undefined && v !== "").length

  const score = Math.round((presentCount / 5) * MAX_SCORES.localSeo)
  return { score, dataGap: presentCount === 0 }
}

// ---------------------------------------------------------------------------
// Recommendation messages
// ---------------------------------------------------------------------------

function profileRecommendation(snap: BusinessSnapshot): string {
  const missing: string[] = []
  if (!snap.name) missing.push("business name")
  if (!snap.address) missing.push("address")
  if (!snap.phone) missing.push("phone number")
  if (!snap.websiteUrl) missing.push("website URL")
  if (!snap.category) missing.push("business category")
  if (!snap.description) missing.push("business description")
  if (!snap.businessHours) missing.push("business hours")
  return missing.length > 0
    ? `Complete missing profile fields: ${missing.join(", ")}.`
    : "Keep all profile fields up-to-date as your business evolves."
}

function reviewRecommendation(snap: BusinessSnapshot): string {
  if (snap.reviewCount === 0)
    return "Request your first reviews — businesses with reviews rank significantly higher in local search."
  if (snap.averageRating < 4)
    return "Respond to negative reviews and act on feedback to improve your average rating."
  return `Increase review volume (currently ${snap.reviewCount}) — aim for 50+ reviews by consistently asking satisfied customers.`
}

function photoRecommendation(snap: BusinessSnapshot): string {
  if (snap.photoCount === 0)
    return "Add photos to your GBP listing — businesses with photos receive 42% more direction requests."
  return `Add more photos (${snap.photoCount}/10 recommended): exterior, interior, products, and team shots.`
}

function postFrequencyRecommendation(snap: BusinessSnapshot): string {
  if (snap.recentPostCount === 0)
    return "Start publishing GBP posts — aim for at least 1 post per week to boost local visibility."
  return `Increase posting frequency (${snap.recentPostCount}/month) — 4+ posts per month keeps your listing fresh.`
}

function keywordRecommendation(snap: BusinessSnapshot): string {
  if (snap.keywordCount === 0)
    return "Add at least 3 target keywords to improve how customers find your business."
  if (snap.keywordCount < 3)
    return `Add ${3 - snap.keywordCount} more keyword${3 - snap.keywordCount > 1 ? "s" : ""} to reach the minimum of 3 for strong local relevance.`
  return "Continue adding relevant keywords — more specific long-tail keywords capture high-intent searches."
}

function localSeoRecommendation(snap: BusinessSnapshot): string {
  const missing: string[] = []
  if (!snap.name) missing.push("business name")
  if (!snap.address) missing.push("address")
  if (!snap.phone) missing.push("phone number")
  if (!snap.category) missing.push("primary category")
  if (!snap.businessHours) missing.push("business hours")
  return missing.length > 0
    ? `Complete local SEO signals to improve map ranking: ${missing.join(", ")}.`
    : "Ensure your NAP (Name, Address, Phone) is consistent across all online directories."
}

// ---------------------------------------------------------------------------
// Main entry point — pure function
// ---------------------------------------------------------------------------

export function computeHealthScore(snap: BusinessSnapshot): HealthScoreResult {
  const pc = profileCompletenessScore(snap)
  const rv = reviewScore(snap)
  const ph = photoScore(snap)
  const pf = postFrequencyScore(snap)
  const kp = keywordPresenceScore(snap)
  const ls = localSeoScore(snap)

  const total = pc.score + rv.score + ph.score + pf.score + kp.score + ls.score

  const factorBreakdown: FactorBreakdown[] = [
    {
      factor: "profileCompleteness",
      label: "Profile Completeness",
      score: pc.score,
      maxScore: MAX_SCORES.profileCompleteness,
      weight: WEIGHTS.profileCompleteness,
      deficit: MAX_SCORES.profileCompleteness - pc.score,
      dataGap: pc.dataGap,
    },
    {
      factor: "review",
      label: "Reviews",
      score: rv.score,
      maxScore: MAX_SCORES.review,
      weight: WEIGHTS.review,
      deficit: MAX_SCORES.review - rv.score,
      dataGap: rv.dataGap,
    },
    {
      factor: "photo",
      label: "Photos",
      score: ph.score,
      maxScore: MAX_SCORES.photo,
      weight: WEIGHTS.photo,
      deficit: MAX_SCORES.photo - ph.score,
      dataGap: ph.dataGap,
    },
    {
      factor: "postFrequency",
      label: "Post Frequency",
      score: pf.score,
      maxScore: MAX_SCORES.postFrequency,
      weight: WEIGHTS.postFrequency,
      deficit: MAX_SCORES.postFrequency - pf.score,
      dataGap: pf.dataGap,
    },
    {
      factor: "keywordPresence",
      label: "Keyword Presence",
      score: kp.score,
      maxScore: MAX_SCORES.keywordPresence,
      weight: WEIGHTS.keywordPresence,
      deficit: MAX_SCORES.keywordPresence - kp.score,
      dataGap: kp.dataGap,
    },
    {
      factor: "localSeo",
      label: "Local SEO",
      score: ls.score,
      maxScore: MAX_SCORES.localSeo,
      weight: WEIGHTS.localSeo,
      deficit: MAX_SCORES.localSeo - ls.score,
      dataGap: ls.dataGap,
    },
  ]

  // Build recommendations ranked by weight × deficit (descending)
  const allRecommendations: Recommendation[] = [
    {
      factor: "profileCompleteness",
      action: profileRecommendation(snap),
      priority: WEIGHTS.profileCompleteness * (MAX_SCORES.profileCompleteness - pc.score),
      dataGap: pc.dataGap,
    },
    {
      factor: "review",
      action: reviewRecommendation(snap),
      priority: WEIGHTS.review * (MAX_SCORES.review - rv.score),
      dataGap: rv.dataGap,
    },
    {
      factor: "photo",
      action: photoRecommendation(snap),
      priority: WEIGHTS.photo * (MAX_SCORES.photo - ph.score),
      dataGap: ph.dataGap,
    },
    {
      factor: "postFrequency",
      action: postFrequencyRecommendation(snap),
      priority: WEIGHTS.postFrequency * (MAX_SCORES.postFrequency - pf.score),
      dataGap: pf.dataGap,
    },
    {
      factor: "keywordPresence",
      action: keywordRecommendation(snap),
      priority: WEIGHTS.keywordPresence * (MAX_SCORES.keywordPresence - kp.score),
      dataGap: kp.dataGap,
    },
    {
      factor: "localSeo",
      action: localSeoRecommendation(snap),
      priority: WEIGHTS.localSeo * (MAX_SCORES.localSeo - ls.score),
      dataGap: ls.dataGap,
    },
  ]

  // Sort descending by priority; always return all 6 (≥ min 3)
  const recommendations = allRecommendations.sort((a, b) => b.priority - a.priority)

  const dataGaps = factorBreakdown.filter((f) => f.dataGap).map((f) => f.factor)

  return {
    score: total,
    profileCompletenessScore: pc.score,
    reviewScore: rv.score,
    photoScore: ph.score,
    postFrequencyScore: pf.score,
    keywordPresenceScore: kp.score,
    localSeoScore: ls.score,
    factorBreakdown,
    recommendations,
    dataGaps,
  }
}
