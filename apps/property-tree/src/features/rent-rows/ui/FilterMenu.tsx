import { ChevronDown, ListFilter } from 'lucide-react'

import { Button } from '@/shared/ui/Button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/DropdownMenu'

import { filterMenuSummary, type FilterOption } from '../lib/filterMenuSummary'

type FilterMenuProps<V extends string> = {
  /** Shown before the choice on the button, e.g. Status */
  label: string
  /** What the button says when nothing is chosen */
  emptyLabel: string
  options: readonly FilterOption<V>[]
  selected: readonly V[]
  onChange: (selected: V[]) => void
}

/** Values to filter on, as a menu of checkboxes. */
export function FilterMenu<V extends string>({
  label,
  emptyLabel,
  options,
  selected,
  onChange,
}: FilterMenuProps<V>) {
  const toggle = (value: V, checked: boolean) =>
    onChange(
      checked
        ? [...selected, value]
        : selected.filter((current) => current !== value)
    )

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-11 gap-2 px-3.5 text-sm">
          <ListFilter
            className="h-4 w-4 text-muted-foreground"
            aria-hidden="true"
          />
          <span className="text-muted-foreground">{label}:</span>
          <span className="font-semibold">
            {filterMenuSummary(options, selected, emptyLabel)}
          </span>
          <ChevronDown
            className="h-4 w-4 text-muted-foreground"
            aria-hidden="true"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {options.map((option) => (
          <DropdownMenuCheckboxItem
            key={option.value}
            checked={selected.includes(option.value)}
            onCheckedChange={(checked) =>
              toggle(option.value, checked === true)
            }
            // Keep the menu open so several statuses can be chosen in a row
            onSelect={(event) => event.preventDefault()}
            className="h-10 text-sm"
          >
            {option.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start"
          disabled={selected.length === 0}
          onClick={() => onChange([])}
        >
          Återställ
        </Button>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
