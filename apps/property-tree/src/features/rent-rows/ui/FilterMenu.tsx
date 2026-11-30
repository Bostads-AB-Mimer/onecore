import { Check, ChevronDown, ListFilter } from 'lucide-react'

import { cn } from '@/shared/lib/utils'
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
        {options.map((option) => {
          const checked = selected.includes(option.value)
          return (
            <DropdownMenuCheckboxItem
              key={option.value}
              checked={checked}
              onCheckedChange={(checked) =>
                toggle(option.value, checked === true)
              }
              // Keep the menu open so several statuses can be chosen in a row
              onSelect={(event) => event.preventDefault()}
              // The shared item only shows a tick once checked; hide it and
              // draw a box, so the choices read as checkboxes before any is set
              className="h-10 gap-2.5 pl-2.5 text-sm [&>span:first-child]:hidden"
            >
              <span
                aria-hidden="true"
                className={cn(
                  'flex h-4 w-4 flex-none items-center justify-center rounded border',
                  checked
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-muted-foreground/60 bg-background'
                )}
              >
                {checked && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              {option.label}
            </DropdownMenuCheckboxItem>
          )
        })}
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
