export type StatusOption<V extends string> = { label: string; value: V }

/**
 * The text on the menu button: the chosen statuses, at most two by name.
 * No choice means the list's default, not "nothing".
 */
export const statusMenuSummary = <V extends string>(
  options: readonly StatusOption<V>[],
  selected: readonly V[]
) => {
  const labels = options
    .filter((option) => selected.includes(option.value))
    .map((option) => option.label)
  if (labels.length === 0) return 'Standard'
  if (labels.length === options.length) return 'Alla'
  if (labels.length <= 2) return labels.join(', ')
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`
}
