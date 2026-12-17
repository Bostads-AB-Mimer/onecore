import type { KeySystem } from '@/services/types'

export type KeySystemNameAndCode = Pick<KeySystem, 'name' | 'systemCode'>

/**
 * Short label for a key system: its code, or its name when the code is blank.
 * Empty when there is no key system.
 */
export function formatKeySystemLabel(
  keySystem: KeySystemNameAndCode | null | undefined
): string {
  if (!keySystem) return ''
  return keySystem.systemCode.trim() || keySystem.name.trim()
}

/**
 * Tooltip text for a key system: its name, or its code when the name is blank.
 */
export function formatKeySystemTooltip(
  keySystem: KeySystemNameAndCode
): string {
  return keySystem.name.trim() || keySystem.systemCode.trim()
}

/**
 * Texts for a key system in a search dropdown: the label (code, or name when
 * the code is blank) as the main text, and below it the name, followed by any
 * extra details. The name is left out below when it is already the main text.
 */
export function formatKeySystemSearchItem(
  keySystem: KeySystemNameAndCode,
  details: (string | null | undefined)[] = []
): { primaryText: string; secondaryText?: string; searchableText: string } {
  const code = keySystem.systemCode.trim()
  const name = keySystem.name.trim()
  const filledDetails = details
    .map((detail) => detail?.trim())
    .filter((detail): detail is string => !!detail)

  const secondaryParts = code ? [name, ...filledDetails] : filledDetails
  const secondaryText = secondaryParts.filter(Boolean).join(' · ')

  return {
    primaryText: formatKeySystemLabel(keySystem),
    secondaryText: secondaryText || undefined,
    searchableText: [code, name, ...filledDetails].filter(Boolean).join(' '),
  }
}
