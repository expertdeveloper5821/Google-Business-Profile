import { createCipheriv, createDecipheriv, randomBytes } from "crypto"

// AES-256-GCM: key = 32 bytes, IV = 12 bytes, authTag = 16 bytes
// Encoded output format: base64(iv[12] + authTag[16] + ciphertext)

function getKey(): Buffer {
  const hex = process.env.ENCRYPTION_KEY
  if (!hex || hex.length !== 64) {
    throw new Error("ENCRYPTION_KEY must be exactly 64 hex characters")
  }
  return Buffer.from(hex, "hex")
}

export function encryptToken(plaintext: string): string {
  const key = getKey()
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv)

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ])

  const authTag = cipher.getAuthTag()

  return Buffer.concat([iv, authTag, encrypted]).toString("base64")
}

export function decryptToken(ciphertext: string): string {
  const key = getKey()
  const data = Buffer.from(ciphertext, "base64")

  if (data.length < 28) {
    throw new Error("Invalid ciphertext: too short")
  }

  const iv = data.subarray(0, 12)
  const authTag = data.subarray(12, 28)
  const encrypted = data.subarray(28)

  const decipher = createDecipheriv("aes-256-gcm", key, iv)
  decipher.setAuthTag(authTag)

  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString(
    "utf8"
  )
}
