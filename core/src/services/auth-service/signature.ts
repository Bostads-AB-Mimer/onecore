/**
 * Abbreviates a full name the way OneCore has always signed notes: the first
 * three letters of the first word and of the last word, uppercased.
 * A single-word name gives up to six letters.
 *
 * Examples:
 * - "David Lindblom" → "DAVLIN"
 * - "Bo" → "BO"
 */
export function abbreviateName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)

  if (parts.length === 0) return ''
  if (parts.length === 1) return parts[0].substring(0, 6).toUpperCase()

  const first = parts[0].substring(0, 3)
  const last = parts[parts.length - 1].substring(0, 3)
  return (first + last).toUpperCase()
}

/**
 * The signature a user signs notes with. The `signature` user attribute in
 * Keycloak wins, so a user whose abbreviated name doesn't match their Xpand
 * signature can be given the right one. Without it, the signature is
 * abbreviated from the name.
 *
 * Both arguments come straight from the verified token, whose payload is
 * untyped, so anything that isn't a non-blank string counts as missing.
 *
 * @returns the signature, or undefined when there is neither an attribute nor
 * a name to abbreviate
 */
export function resolveSignature(
  name: unknown,
  signatureClaim: unknown
): string | undefined {
  if (typeof signatureClaim === 'string' && signatureClaim.trim()) {
    return signatureClaim.trim().toUpperCase()
  }

  if (typeof name === 'string') {
    return abbreviateName(name) || undefined
  }

  return undefined
}
