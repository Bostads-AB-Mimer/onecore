import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { tenantService } from '@/services/api/core'
import type { ContactSearchResult } from '@/services/api/core/tenantService'

export type TenantSearchResult = ContactSearchResult

// Shared so an empty result keeps the same reference between renders.
const NO_RESULTS: TenantSearchResult[] = []

export const useTenantSearch = () => {
  const [searchQuery, setSearchQuery] = useState('')

  // Fetch contacts search results
  const contactsSearchQuery = useQuery({
    queryKey: ['contacts-search', searchQuery],
    queryFn: async () => {
      return await tenantService.searchContacts(searchQuery)
    },
    enabled: searchQuery.trim().length >= 3,
  })

  const searchResults = contactsSearchQuery.data ?? NO_RESULTS
  const showSearchResults = searchQuery.trim().length >= 3
  const isSearching = contactsSearchQuery.isLoading
  const isSearchError = contactsSearchQuery.isError

  return {
    searchQuery,
    setSearchQuery,
    searchResults,
    showSearchResults,
    isSearching,
    isSearchError,
  }
}
