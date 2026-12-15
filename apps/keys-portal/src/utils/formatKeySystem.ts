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
