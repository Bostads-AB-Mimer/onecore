import { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { ArrowRight, type LucideIcon } from 'lucide-react'

interface SearchResultItemProps {
  icon: LucideIcon
  label: string
  prefix?: string
  subtitle?: string | null
  /** Shown on a second line below the label. */
  details?: string
  isSelected: boolean
  onClick: () => void
}

export function SearchResultItem({
  icon: Icon,
  label,
  prefix,
  subtitle,
  details,
  isSelected,
  onClick,
}: SearchResultItemProps) {
  const buttonRef = useRef<HTMLButtonElement>(null)

  // Arrow keys can select a row outside the visible part of the list.
  useEffect(() => {
    if (isSelected) buttonRef.current?.scrollIntoView({ block: 'nearest' })
  }, [isSelected])

  return (
    <motion.button
      ref={buttonRef}
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`w-full flex items-center space-x-3 px-3 py-2 rounded-lg text-sm ${
        isSelected
          ? 'bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400'
          : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800'
      }`}
      onClick={onClick}
    >
      <div className="flex gap-x-1 items-center">
        <Icon className="h-4 w-4" />
        {prefix && prefix}
      </div>
      <div className="flex-1 min-w-0 text-left">
        <div className="flex items-center space-x-3">
          {subtitle && (
            <span className="text-xs text-gray-400">{subtitle}</span>
          )}
          <span>{label}</span>
        </div>
        {details && (
          <div className="text-xs text-gray-500 dark:text-gray-400 [overflow-wrap:anywhere]">
            {details}
          </div>
        )}
      </div>
      <ArrowRight className="h-4 w-4 opacity-50" />
    </motion.button>
  )
}
