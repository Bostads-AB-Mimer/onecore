import {
  House,
  type LucideIcon,
  Package,
  SquareParking,
  Store,
} from 'lucide-react'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

import { cn } from '@/shared/lib/utils'

type Category = LeaseRentRow['rentalObjectCategory']

// The colours also differ in lightness, so the four can be told apart
// without seeing colour.
const CATEGORIES: Record<
  Category,
  { label: string; icon: LucideIcon; className: string }
> = {
  residence: {
    label: 'Bostad',
    icon: House,
    className: 'bg-blue-100 text-blue-800',
  },
  parking: {
    label: 'Bilplats',
    icon: SquareParking,
    className: 'bg-stone-200 text-stone-800',
  },
  commercial: {
    label: 'Lokal',
    icon: Store,
    className: 'bg-orange-100 text-orange-900',
  },
  other: {
    label: 'Övrigt',
    icon: Package,
    className: 'bg-violet-100 text-violet-900',
  },
}

/** The kind of rental object a lease is for, as a small coloured icon. */
export function RentalObjectCategoryIcon({ category }: { category: Category }) {
  const { label, icon: Icon, className } = CATEGORIES[category]
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex h-8 w-8 flex-none items-center justify-center rounded-md',
        className
      )}
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
    </span>
  )
}
