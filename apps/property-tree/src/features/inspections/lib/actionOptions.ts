import { getActionLabel } from '../constants/actions'

export interface ActionOption {
  value: string
  label: string
}

/**
 * The actions an inspector can toggle for a component: the component's list
 * by name, then anything already selected that the list no longer offers
 * (older drafts store legacy codes such as 'painting').
 */
export const buildActionOptions = (
  available: string[] | undefined,
  selected: string[]
): ActionOption[] => {
  const names = available ?? []
  const kept = selected.filter((value) => !names.includes(value))

  return [
    ...names.map((name) => ({ value: name, label: name })),
    ...kept.map((value) => ({ value, label: getActionLabel(value) })),
  ]
}
