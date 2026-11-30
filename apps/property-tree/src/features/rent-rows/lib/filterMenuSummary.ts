export type FilterOption<V extends string> = { label: string; value: V }

/**
 * The text on a filter menu's button: the chosen options, at most two by
 * name. emptyLabel says what no choice means for that filter.
 */
export const filterMenuSummary = <V extends string>(
  options: readonly FilterOption<V>[],
  selected: readonly V[],
  emptyLabel: string
) => {
  const labels = options
    .filter((option) => selected.includes(option.value))
    .map((option) => option.label)
  if (labels.length === 0) return emptyLabel
  if (labels.length === options.length) return 'Alla'
  if (labels.length <= 2) return labels.join(', ')
  return `${labels.slice(0, 2).join(', ')} +${labels.length - 2}`
}
