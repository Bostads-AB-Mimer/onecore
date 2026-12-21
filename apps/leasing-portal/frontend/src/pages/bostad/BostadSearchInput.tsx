import { useEffect, useState } from 'react'
import { Input } from '@onecore/ui'
import { Search } from 'lucide-react'

import { useDebouncedValue } from './useDebouncedValue'

const DEBOUNCE_MS = 300

/** The Bostad search box (UTH-384). Typing is debounced before it reaches the
 * URL; a search set from outside (a link, "Rensa filter") is copied back in. */
export function BostadSearchInput({
  value,
  onChange,
}: {
  value: string | null
  onChange: (value: string | null) => void
}) {
  const [text, setText] = useState(value ?? '')
  const debounced = useDebouncedValue(text, DEBOUNCE_MS)
  const typed = debounced.trim() || null

  // Typing settled: write it, unless the URL already has it.
  useEffect(() => {
    if (typed !== value) onChange(typed)
    // Only a settled change of the typed text writes; a new value from the
    // URL is handled by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced])

  // The URL changed on its own: show it, unless it is what was typed.
  useEffect(() => {
    if (value !== typed) setText(value ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  return (
    <div className="relative max-w-xl">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        aria-label="Sök annons"
        placeholder="Sök på adress, objektsnummer eller område..."
        className="pl-9"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  )
}
