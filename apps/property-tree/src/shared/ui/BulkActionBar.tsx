import { useState } from 'react'
import { ChevronDown, ChevronUp, Mail, MessageSquare, X } from 'lucide-react'

import { cn } from '@/shared/lib/utils'
import { Button } from '@/shared/ui/Button'

export interface BulkActionBarRow {
  id: string
  label: string
  detail: string
}

interface BulkActionBarProps {
  selectedCount: number
  /** Some of the selected items are not in the results currently shown */
  includesItemsNotShown?: boolean
  /** Rows for the expandable list of selected items; no list without them */
  selectedItems?: BulkActionBarRow[]
  /** Remove one row from the selection */
  onRemove?: (id: string) => void
  onClear: () => void
  onSendSms: () => void
  onSendEmail?: () => void
  isLoading?: boolean
  className?: string
}

export function BulkActionBar({
  selectedCount,
  includesItemsNotShown,
  selectedItems,
  onRemove,
  onClear,
  onSendSms,
  onSendEmail,
  isLoading,
  className,
}: BulkActionBarProps) {
  const [isListOpen, setIsListOpen] = useState(false)

  // The bar unmounts its content when nothing is selected: start closed again
  if (selectedCount === 0) {
    if (isListOpen) setIsListOpen(false)
    return null
  }

  const showList = selectedItems !== undefined
  // The list is hidden without rows (all-results mode): start closed when
  // they come back
  if (!showList && isListOpen) setIsListOpen(false)

  return (
    <div
      className={cn(
        'fixed bottom-0 left-0 right-0 z-50 border-t bg-background p-4 shadow-lg animate-in slide-in-from-bottom-4',
        className
      )}
    >
      <div className="container mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <span className="text-sm font-medium">
            {selectedCount.toLocaleString('sv-SE')} valda
            {includesItemsNotShown && (
              <span className="font-normal text-muted-foreground">
                {' '}
                (även från andra sidor eller sökningar)
              </span>
            )}
          </span>
          <button
            onClick={onClear}
            className="text-sm text-muted-foreground hover:text-foreground"
          >
            &times; Rensa
          </button>
          {showList && (
            <button
              type="button"
              onClick={() => setIsListOpen((open) => !open)}
              aria-expanded={isListOpen}
              className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              {isListOpen ? 'Dölj valda' : 'Visa valda'}
              {isListOpen ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={onSendSms} disabled={isLoading}>
            <MessageSquare className="mr-2 h-4 w-4" />
            {isLoading ? 'Laddar...' : 'Skicka SMS'}
          </Button>
          {onSendEmail && (
            <Button
              variant="outline"
              onClick={onSendEmail}
              disabled={isLoading}
            >
              <Mail className="mr-2 h-4 w-4" />
              {isLoading ? 'Laddar...' : 'Skicka mejl'}
            </Button>
          )}
        </div>
      </div>
      {showList && isListOpen && (
        // Grows up from the right edge of the bar
        <ul
          aria-label="Valda"
          className="absolute bottom-full right-0 max-h-[50dvh] w-full overflow-y-auto border bg-background shadow-lg md:max-h-[40vh] md:w-[420px]"
        >
          {selectedItems.map((row) => (
            <li
              key={row.id}
              className="flex items-start justify-between gap-2 border-b px-4 py-2 last:border-b-0"
            >
              <div className="min-w-0 text-sm">
                <div className="font-medium">{row.label}</div>
                <div className="text-muted-foreground">{row.detail}</div>
              </div>
              <button
                type="button"
                onClick={() => onRemove?.(row.id)}
                aria-label={`Ta bort ${row.label}`}
                className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
