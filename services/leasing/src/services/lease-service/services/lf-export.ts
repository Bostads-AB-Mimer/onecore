import { TenfastLease } from '../adapters/tenfast/schemas'
import { schemas } from '@onecore/types'
import { logger } from '@onecore/utilities'
import {
  findInsuredTenant,
  getCurrentHomeInsurance,
  homeInsuranceLfStatus,
} from './home-insurance'

type LfExportRow = schemas.v1.HomeInsuranceExportRow

export const mapLeasesToLfExportRows = (
  leases: TenfastLease[],
  articleId: string,
  today?: string
): LfExportRow[] => {
  return leases
    .filter((lease) => lease.hyresgaster.some((t) => !t.isCompany))
    .flatMap((lease) => {
      const tenant = findInsuredTenant(lease)
      if (!tenant) return []

      const rentalObject = lease.hyresobjekt[0]
      if (!rentalObject) return []

      // The insurance across all its rows, not just the first row of the
      // article (see getCurrentHomeInsurance)
      const insurance = getCurrentHomeInsurance(lease.hyror, articleId, today)
      if (!insurance) return []
      if (!insurance.from) return []

      if (insurance.overlapping) {
        logger.warn(
          { leaseId: lease.externalId },
          'lf-export: more than one home insurance row in force, the lease is billed twice'
        )
      }

      return [
        {
          leaseId: lease.externalId,
          leaseStatus: homeInsuranceLfStatus(insurance, lease),
          leaseFromDate: lease.startDate,
          leaseToDate: lease.endDate ?? null,
          rentalObjectCode: rentalObject.externalId,
          numberOfRooms: rentalObject.roomCount ?? null,
          squareMeters:
            rentalObject.kvm != null ? Math.round(rentalObject.kvm) : null,
          rowFromDate: new Date(insurance.from),
          rowToDate: insurance.to ? new Date(insurance.to) : null,
          annualRent: insurance.row.amount,
          articleText: insurance.row.label ?? '',
          nationalIdNumber: tenant.idbeteckning,
          fullName: `${tenant.name.last} ${tenant.name.first}`,
          address: rentalObject.postadress ?? '',
          postalCode: rentalObject.postnummer ?? '',
          city: rentalObject.stad ?? '',
          phoneNumber: tenant.phone,
          email: tenant.invoiceEmail ?? null,
        },
      ]
    })
}
