import { describe, it, expect } from "vitest"
import * as fc from "fast-check"
import { PERMISSIONS, hasPermission } from "../rbac"
import type { Role } from "../constants"
import { ROLES } from "../constants"

const ALL_ROLES = Object.values(ROLES) as Role[]
const ALL_ACTIONS = Object.keys(PERMISSIONS)

// Property 11: RBAC Rejection Completeness
// For any (action, role) pair where the role is NOT in the allowed list,
// hasPermission returns false (i.e. the handler would return 403 without mutation).
describe("Property 11 – RBAC Rejection Completeness", () => {
  it("returns false for every unauthorised (action, role) pair", () => {
    // Build the exhaustive set of denied pairs and verify each one
    for (const action of ALL_ACTIONS) {
      const allowed = PERMISSIONS[action]
      const denied = ALL_ROLES.filter((r) => !allowed.includes(r))
      for (const role of denied) {
        expect(
          hasPermission(role, action),
          `Expected hasPermission('${role}', '${action}') to be false`
        ).toBe(false)
      }
    }
  })

  it("returns true for every authorised (action, role) pair", () => {
    for (const action of ALL_ACTIONS) {
      for (const role of PERMISSIONS[action]) {
        expect(
          hasPermission(role as Role, action),
          `Expected hasPermission('${role}', '${action}') to be true`
        ).toBe(true)
      }
    }
  })

  it("returns false for unknown actions regardless of role", () => {
    fc.assert(
      fc.property(
        fc.string().filter((s) => !ALL_ACTIONS.includes(s)),
        fc.constantFrom(...ALL_ROLES),
        (unknownAction, role) => {
          expect(hasPermission(role, unknownAction)).toBe(false)
        }
      ),
      { numRuns: 100 }
    )
  })

  it("ADMIN role has permission for all defined actions", () => {
    for (const action of ALL_ACTIONS) {
      if (PERMISSIONS[action].includes("ADMIN")) {
        expect(hasPermission("ADMIN", action)).toBe(true)
      }
    }
  })

  it("admin-only actions are rejected for non-ADMIN roles", () => {
    const adminOnlyActions = ALL_ACTIONS.filter(
      (a) =>
        PERMISSIONS[a].length === 1 && PERMISSIONS[a][0] === "ADMIN"
    )
    const nonAdminRoles = ALL_ROLES.filter((r) => r !== "ADMIN")

    for (const action of adminOnlyActions) {
      for (const role of nonAdminRoles) {
        expect(
          hasPermission(role, action),
          `Non-ADMIN role '${role}' should not have admin-only action '${action}'`
        ).toBe(false)
      }
    }
  })
})
