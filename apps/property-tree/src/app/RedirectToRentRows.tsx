import { Navigate, useLocation } from 'react-router-dom'

import { routes } from '@/shared/routes'

/**
 * Sends an old Avtalsrader address on to the current one. Keeps the query
 * string, so an old link with a search or filter still opens it.
 */
export function RedirectToRentRows() {
  const { search } = useLocation()
  return <Navigate to={{ pathname: routes.rentRows, search }} replace />
}
