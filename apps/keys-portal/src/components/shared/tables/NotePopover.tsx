import { StickyNote } from 'lucide-react'
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from '@/components/ui/popover'

export interface NotePopoverProps {
  text: string | null | undefined
  label?: string
  align?: 'start' | 'center' | 'end'
}

/** Small StickyNote icon that opens a popover with the note text. Renders nothing if text is falsy. */
export function NotePopover({
  text,
  label = 'Notering',
  align = 'end',
}: NotePopoverProps) {
  if (!text) return null

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded">
          <StickyNote className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      {/* Keep the popover compact (at most 20rem high) and never larger than
          the space Radix measures as free around the icon. Longer notes scroll
          inside, so no part of the note is cut off at the window edge. */}
      <PopoverContent
        align={align}
        collisionPadding={8}
        className="w-80 text-sm max-w-[var(--radix-popover-content-available-width)] max-h-[min(20rem,var(--radix-popover-content-available-height))] overflow-y-auto"
      >
        <p className="font-medium text-xs text-muted-foreground mb-1">
          {label}
        </p>
        {/* break-words wraps long unbroken strings (URLs, codes) instead of
            causing a horizontal scrollbar. */}
        <p className="whitespace-pre-wrap break-words">{text}</p>
      </PopoverContent>
    </Popover>
  )
}
