import { describe, it, expect, beforeAll } from "vitest"
import * as fc from "fast-check"

// Provide a deterministic 32-byte key for all tests
beforeAll(() => {
  process.env.ENCRYPTION_KEY = "a".repeat(64)
})

// Import after env is set so getKey() doesn't throw
const { encryptToken, decryptToken } = await import("../token-encryption")

// Property 10: Token Encryption Round-Trip
// For any token string, decrypt(encrypt(token)) === token AND encrypt(token) !== token.
describe("Property 10 – Token Encryption Round-Trip", () => {
  it("round-trips arbitrary token strings", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (token) => {
        const ciphertext = encryptToken(token)
        const recovered = decryptToken(ciphertext)
        expect(recovered).toBe(token)
      }),
      { numRuns: 100 }
    )
  })

  it("ciphertext differs from plaintext", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (token) => {
        const ciphertext = encryptToken(token)
        expect(ciphertext).not.toBe(token)
      }),
      { numRuns: 100 }
    )
  })

  it("produces unique ciphertexts for the same input (random IV)", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), (token) => {
        const c1 = encryptToken(token)
        const c2 = encryptToken(token)
        // IVs are random so outputs should differ
        expect(c1).not.toBe(c2)
      }),
      { numRuns: 50 }
    )
  })

  it("handles empty string", () => {
    const token = ""
    expect(decryptToken(encryptToken(token))).toBe(token)
  })

  it("handles unicode / multi-byte characters", () => {
    const token = "🔐 こんにちは OAuth token abc123"
    expect(decryptToken(encryptToken(token))).toBe(token)
  })

  it("throws on tampered ciphertext", () => {
    const token = "test-token"
    const ciphertext = encryptToken(token)
    // Flip a byte in the ciphertext portion
    const buf = Buffer.from(ciphertext, "base64")
    buf[buf.length - 1] ^= 0xff
    const tampered = buf.toString("base64")
    expect(() => decryptToken(tampered)).toThrow()
  })
})
