import type { ReactNode } from 'react'

import type { LeaseRentRow } from '@/services/api/core/leaseRentRowService'

type Category = LeaseRentRow['rentalObjectCategory']

// Sign-like icons: a filled tile with a white inner frame and a white
// symbol. The tile colours also differ in lightness, so the four can be
// told apart without seeing colour.
const CATEGORIES: Record<
  Category,
  { label: string; fill: string; symbol: ReactNode }
> = {
  residence: {
    label: 'Bostad',
    fill: '#17704a',
    symbol: (
      <path
        fill="#ffffff"
        stroke="#ffffff"
        strokeWidth="0.6"
        strokeLinejoin="round"
        d="M12 5.3L18.7 11.1h-1.9v7.3h-3.3v-4.5h-3v4.5H7.2v-7.3H5.3z"
      />
    ),
  },
  parking: {
    label: 'Bilplats',
    fill: '#0b64b4',
    symbol: (
      <path
        fill="#ffffff"
        fillRule="evenodd"
        d="M8.4 18.6V5.4h4.9a4.1 4.1 0 0 1 0 8.2h-2.2v5zM11.1 7.8v3.4h2a1.7 1.7 0 0 0 0-3.4z"
      />
    ),
  },
  commercial: {
    label: 'Lokal',
    fill: '#b4530a',
    symbol: (
      <>
        <path
          fill="#ffffff"
          stroke="#ffffff"
          strokeWidth="0.5"
          strokeLinejoin="round"
          d="M6.2 5.8h11.6l1.4 3.8H4.8z"
        />
        <path fill="#ffffff" d="M6 10.7h12v7.7h-4.2v-4.6h-3.6v4.6H6z" />
      </>
    ),
  },
  other: {
    label: 'Övrigt',
    fill: '#5b3aa8',
    symbol: (
      <>
        <rect x="5" y="5.6" width="14" height="3.4" rx="0.6" fill="#ffffff" />
        <path fill="#ffffff" d="M6 9.8h12v8.6H6z" />
        {/* The slot is drawn in the tile colour, cut out of the box */}
        <path
          d="M10 12.4h4"
          stroke="#5b3aa8"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </>
    ),
  },
}

/** The kind of rental object a lease is for, as a small sign-like icon. */
export function RentalObjectCategoryIcon({ category }: { category: Category }) {
  const { label, fill, symbol } = CATEGORIES[category]
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 flex-none"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-8 w-8">
        <rect x="0.5" y="0.5" width="23" height="23" rx="4.5" fill={fill} />
        <rect
          x="2.2"
          y="2.2"
          width="19.6"
          height="19.6"
          rx="3"
          fill="none"
          stroke="#ffffff"
          strokeWidth="1.1"
        />
        {symbol}
      </svg>
    </span>
  )
}
