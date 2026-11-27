import { ChevronDown, ListFilter } from 'lucide-react'

import { Button } from '@/shared/ui/Button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/DropdownMenu'

import { statusMenuSummary,type StatusOption } from '../lib/statusMenuSummary'

type LeaseStatusMenuProps<V extends string> = {
  options: readonly StatusOption<V>[]
  selected: readonly V[]
  onChange: (selected: V[]) => void
}

/** Lease statuses to filter on, as a menu of checkboxes. */
export function LeaseStatusMenu<V extends string>({
  options,
  selected,
  onChange,
}: LeaseStatusMenuProps<V>) {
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
          <span className="text-muted-foreground">Status:</span>
          <span className="font-semibold">
            {statusMenuSummary(options, selected)}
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
