import { Navigate, useParams } from 'react-router-dom'

/** An old Poängsatt-page link (bostad/poangsatt/:tab) to the same tab on the
 * Bostad page, where the stages live now. */
export function PoangsattRedirect() {
  const { tab } = useParams<{ tab: string }>()
  return <Navigate to={`../../${tab}`} relative="path" replace />
}
