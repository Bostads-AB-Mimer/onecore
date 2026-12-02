/**
 * Inspection Action Constants
 *
 * Legacy action codes and their labels. Inspections now store the action name
 * from the component library; older drafts still hold these codes.
 */

// Action type constants
export const ACTION_TYPE = {
  // Wall/Ceiling actions
  PAINTING: 'painting',
  REPAIR: 'repair',
  SPACKLING: 'spackling',
  WALLPAPERING: 'wallpapering',

  // Floor actions
  REPLACEMENT: 'replacement',
  SANDING: 'sanding',
  VARNISHING: 'varnishing',

  // Detail actions
  ADJUSTMENT: 'adjustment',
} as const

export type ActionType = (typeof ACTION_TYPE)[keyof typeof ACTION_TYPE]

// Action configuration with labels
export const ACTION_CONFIG = {
  [ACTION_TYPE.PAINTING]: { value: 'painting', label: 'Målning' },
  [ACTION_TYPE.REPAIR]: { value: 'repair', label: 'Reparation' },
  [ACTION_TYPE.SPACKLING]: { value: 'spackling', label: 'Spackling' },
  [ACTION_TYPE.WALLPAPERING]: { value: 'wallpapering', label: 'Tapetsering' },
  [ACTION_TYPE.REPLACEMENT]: { value: 'replacement', label: 'Byte' },
  [ACTION_TYPE.SANDING]: { value: 'sanding', label: 'Slipning' },
  [ACTION_TYPE.VARNISHING]: { value: 'varnishing', label: 'Lackering' },
  [ACTION_TYPE.ADJUSTMENT]: { value: 'adjustment', label: 'Justering' },
} as const

/**
 * Get action label by action value
 * @param action - The action value string
 * @returns The action label or the original value if not found
 */
export function getActionLabel(action: string): string {
  const config = Object.values(ACTION_CONFIG).find((a) => a.value === action)
  return config?.label || action
}
