import { useState } from 'react'
import {
  Button,
  Calendar,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@onecore/ui'
import { format, parseISO } from 'date-fns'
import { sv } from 'date-fns/locale'
import { CalendarIcon, X } from 'lucide-react'

import type { BostadFilters } from './filters'

type FilterKey = keyof BostadFilters

// The range Calendar's mode="range" selects (react-day-picker's DateRange,
// which this package does not depend on directly).
type DateRange = { from: Date | undefined; to?: Date | undefined }

// Radix SelectItem cannot have the value "", so "all" stands for no filter.
const ALL = 'all'

const toDay = (date: Date | undefined) =>
  date ? format(date, 'yyyy-MM-dd') : null

const showDay = (day: string) =>
  format(parseISO(day), 'd MMM yyyy', { locale: sv })

const periodText = (from: string | null, to: string | null) => {
  if (from && to) return `${showDay(from)} – ${showDay(to)}`
  if (from) return `Från ${showDay(from)}`
  if (to) return `Till ${showDay(to)}`
  return 'Publicerad'
}

function PublishedFilter({
  from,
  to,
  onChange,
}: {
  from: string | null
  to: string | null
  onChange: (key: FilterKey, value: string | null) => void
}) {
  const [open, setOpen] = useState(false)
  // yyyy-MM-dd as a local day, so the calendar marks the day that was picked.
  const selected: DateRange | undefined =
    from || to
      ? {
          from: from ? parseISO(from) : undefined,
          to: to ? parseISO(to) : undefined,
        }
      : undefined

  const setPeriod = (range: DateRange | undefined) => {
    onChange('publishedFrom', toDay(range?.from))
    onChange('publishedTo', toDay(range?.to))
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="justify-between gap-2">
          {periodText(from, to)}
          <CalendarIcon className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        {/* min={1}: the first click sets only the start, an open-ended
            period; without it react-day-picker makes a one-day range. */}
        <Calendar
          mode="range"
          min={1}
          defaultMonth={selected?.from}
          selected={selected}
          onSelect={setPeriod}
        />
        {selected && (
          <div className="border-t p-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start"
              onClick={() => {
                setPeriod(undefined)
                setOpen(false)
              }}
            >
              <X className="mr-1 h-3 w-3" />
              Rensa
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

/** The filter row above the Bostad tabs: Område, Distrikt and Publicerad. */
export function BostadFilterBar({
  filters,
  options,
  onChange,
}: {
  filters: BostadFilters
  options: { areas: { code: string; name: string }[]; districts: string[] }
  onChange: (key: FilterKey, value: string | null) => void
}) {
  const pick = (key: FilterKey) => (value: string) =>
    onChange(key, value === ALL ? null : value)

  return (
    <div className="flex flex-wrap gap-2">
      <Select value={filters.area ?? ALL} onValueChange={pick('area')}>
        <SelectTrigger aria-label="Område" className="w-48">
          <SelectValue placeholder="Område" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Alla områden</SelectItem>
          {options.areas.map((area) => (
            <SelectItem key={area.code} value={area.code}>
              {area.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={filters.district ?? ALL} onValueChange={pick('district')}>
        <SelectTrigger aria-label="Distrikt" className="w-48">
          <SelectValue placeholder="Distrikt" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Alla distrikt</SelectItem>
          {options.districts.map((district) => (
            <SelectItem key={district} value={district}>
              {district}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <PublishedFilter
        from={filters.publishedFrom}
        to={filters.publishedTo}
        onChange={onChange}
      />
    </div>
  )
}
