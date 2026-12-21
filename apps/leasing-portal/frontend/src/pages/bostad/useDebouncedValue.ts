import { useEffect, useState } from 'react'

/** The value, but only once it has stopped changing for ms. A copy of
 * property-tree's useDebounce (apps do not share code outside libs). */
export function useDebouncedValue<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState<T>(value)

  useEffect(() => {
    const handle = setTimeout(() => setDebounced(value), ms)
    return () => clearTimeout(handle)
  }, [value, ms])

  return debounced
}
