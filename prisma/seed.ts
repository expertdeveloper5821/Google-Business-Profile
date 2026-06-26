/**
 * Dev-mode seed script.
 * Run with: npx prisma db seed
 *
 * Creates:
 *   - 1 ADMIN user
 *   - 1 BUSINESS_OWNER user with a FREE subscription and one BusinessProfile
 *   - 1 AGENCY user with a PRO subscription and two BusinessProfiles
 */

import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL! });
const prisma = new PrismaClient({ adapter });

async function main() {
  // ── Admin ──────────────────────────────────────────────────────────────────
  const admin = await prisma.user.upsert({
    where: { email: "admin@dev.local" },
    update: {},
    create: {
      email: "admin@dev.local",
      name: "Dev Admin",
      role: "ADMIN",
      onboarded: true,
      subscription: {
        create: {
          plan: "AGENCY",
          status: "ACTIVE",
          aiCreditsMax: 999,
        },
      },
    },
  });

  // ── Business Owner ─────────────────────────────────────────────────────────
  const owner = await prisma.user.upsert({
    where: { email: "owner@dev.local" },
    update: {},
    create: {
      email: "owner@dev.local",
      name: "Dev Owner",
      role: "BUSINESS_OWNER",
      onboarded: true,
      subscription: {
        create: {
          plan: "FREE",
          status: "ACTIVE",
          aiCreditsMax: 10,
        },
      },
      ownedBusinesses: {
        create: [
          {
            name: "Acme Coffee Shop",
            address: "123 Main St, Springfield, IL 62701",
            phone: "+1-555-000-0001",
            websiteUrl: "https://acmecoffee.example.com",
            category: "Coffee Shop",
            description: "Best coffee in Springfield.",
            isActive: true,
          },
        ],
      },
    },
  });

  // ── Agency User ────────────────────────────────────────────────────────────
  const agency = await prisma.user.upsert({
    where: { email: "agency@dev.local" },
    update: {},
    create: {
      email: "agency@dev.local",
      name: "Dev Agency",
      role: "AGENCY",
      onboarded: true,
      subscription: {
        create: {
          plan: "AGENCY",
          status: "ACTIVE",
          aiCreditsMax: 100,
        },
      },
      ownedBusinesses: {
        create: [
          {
            name: "Agency Client A",
            address: "456 Oak Ave, Chicago, IL 60601",
            phone: "+1-555-000-0002",
            category: "Restaurant",
            isActive: true,
          },
          {
            name: "Agency Client B",
            address: "789 Elm St, Naperville, IL 60540",
            phone: "+1-555-000-0003",
            category: "Retail",
            isActive: true,
          },
        ],
      },
    },
  });

  console.log("Seeded users:", {
    admin: admin.email,
    owner: owner.email,
    agency: agency.email,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
