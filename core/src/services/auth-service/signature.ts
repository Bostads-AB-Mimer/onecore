import { logger } from '@onecore/utilities'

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

// A signature is written into the note text as "YYYY-MM-DD HH:MM SIGNATURE:".
// Leasing reads notes back by matching a signature without whitespace followed
// by a colon, and caps the author at 50 characters: whitespace would split the
// signature when it is read back. A colon is rejected too, so the boundary
// between signature and note text stays unambiguous.
const VALID_SIGNATURE = /^[^\s:]{1,50}$/u

// Users whose invalid attribute has been logged, as "userId:signature". The
// signature is resolved on every request, so each user and value is logged
// once per process instead of on every call. Only invalid attributes are
// added, so the set grows only when an admin sets a new invalid value.
const loggedInvalidSignatures = new Set<string>()

function warnOnce(
  userId: unknown,
  value: string,
  fields: Record<string, unknown>,
  message: string
) {
  const logKey = `${String(userId)}:${value}`
  if (loggedInvalidSignatures.has(logKey)) return

  loggedInvalidSignatures.add(logKey)
  logger.warn(fields, message)
}

/**
 * The signature a user signs notes with. The `signature` user attribute in
 * Keycloak wins, so a user whose abbreviated name doesn't match their Xpand
 * signature can be given the right one. Without it, the signature is
 * abbreviated from the name. The attribute is uppercased, like Xpand
 * signatures.
 *
 * The arguments come straight from the verified token, whose payload is
 * untyped, so anything that isn't a non-blank string counts as missing. An
 * attribute that can't be used as a signature, or a claim that isn't a string
 * (a misconfigured token mapper, e.g. multivalued), is logged once per user
 * and value and ignored.
 *
 * @returns the signature, or undefined when there is neither a usable
 * attribute nor a name to abbreviate
 */
export function resolveSignature(
  name: unknown,
  signatureClaim: unknown,
  userId: unknown
): string | undefined {
  if (typeof signatureClaim === 'string' && signatureClaim.trim()) {
    const signature = signatureClaim.trim().toUpperCase()
    if (VALID_SIGNATURE.test(signature)) return signature

    warnOnce(
      userId,
      signature,
      { userId, signature },
      'resolveSignature: invalid signature attribute, using the name instead'
    )
  } else if (signatureClaim != null && typeof signatureClaim !== 'string') {
    warnOnce(
      userId,
      JSON.stringify(signatureClaim),
      {
        userId,
        claimType: Array.isArray(signatureClaim)
          ? 'array'
          : typeof signatureClaim,
      },
      'resolveSignature: signature claim is not a string, check the token mapper; using the name instead'
    )
  }

  if (typeof name === 'string') {
    return abbreviateName(name) || undefined
  }

  return undefined
}
