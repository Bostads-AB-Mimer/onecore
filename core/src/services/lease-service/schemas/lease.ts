import {
  LeaseStatus,
  leasing,
  Lease as OnecoreTypesLease,
} from '@onecore/types'
import { z } from 'zod'

/**
 * This is a partial zod representation of the current Lease type from onecore-types
 * I believe the original type has issues with circular references and decided to leave those out
 * as I believe the original Lease type will need some refactoring.
 *
 * Lease.tenants has a list of contacts, which in turn has a list of leases
 * Lease.roomtype has a list of material choices, which also has circular references.
 */

/**
 * GET /contacts/{contactCode} schema. KEEP IN SYNC WITH Lease.tenants below: all
 * tenants are contacts, so a tenant carries every Contact field (may add or narrow,
 * never drop/loosen). Inline copy avoids a shared $ref. See contact-tenant-sync.test.ts.
 */
export const Contact = z.object({
  contactCode: z.string(),
  contactKey: z.string(),
  leaseIds: z.array(z.string()).optional(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  fullName: z.string().nullable(),
  nationalRegistrationNumber: z.string(),
  birthDate: z.coerce.date().nullable(),
  address: z
    .object({
      street: z.string().optional(),
      number: z.string(),
      postalCode: z.string(),
      city: z.string(),
    })
    .nullable()
    .optional(),
  phoneNumbers: z
    .array(
      z.object({
        phoneNumber: z.string(),
        type: z.string(),
        isMainNumber: z.boolean(),
      })
    )
    .optional(),
  emailAddress: z.string().nullable().optional(),
  isTenant: z.boolean(),
  specialAttention: z.boolean().optional(),
  protectedIdentity: z.boolean(),
  // Only set for a protected identity, and only by the routes that fill in its
  // details from the contacts service (see withProtectedIdentityDetails).
  protectedIdentityDetails: z
    .enum(['shown', 'withheld', 'unavailable'])
    .optional(),
})

export const RentalObjectRentSchema = z.object({
  amount: z.number(),
  vat: z.number(),
  rows: z.array(
    z.object({
      code: z.string().optional(),
      description: z.string(),
      amount: z.number(),
      vatPercentage: z.number(),
      fromDate: z.coerce.date().optional(),
      toDate: z.coerce.date().optional(),
      // False for a row that is not part of the rent total, such as an
      // optional add-on the tenant chooses when signing.
      includedInRent: z.boolean().optional(),
    })
  ),
})

/** GET /rental-objects/by-code/{code}/rent response content */
export const RentalObjectRentInfo = z.object({
  rentalObjectCode: z.string(),
  rent: RentalObjectRentSchema,
})

export const Lease = z.object({
  leaseId: z.string(),
  leaseNumber: z.string(),
  // Link to the lease in the source leasing system's web UI, when available
  externalUrl: z.string().url().optional(),
  leaseStartDate: z.coerce.date(),
  leaseEndDate: z.coerce.date().optional(),
  status: z.enum([
    'Current',
    'Upcoming',
    'AboutToEnd',
    'Ended',
    'PreliminaryTerminated',
    'PendingSignature',
    'NotSent',
  ]),
  tenantContactIds: z.array(z.string()).optional(),
  subletContactId: z.string().optional(),
  rentalPropertyId: z.string(),
  rentalObject: z
    .object({
      rentalObjectCode: z.string(),
      address: z.string(),
      availabilityInfo: z
        .object({
          rentalObjectCode: z.string(),
          vacantFrom: z.coerce.date().optional(),
          rent: RentalObjectRentSchema,
          rentalTenureType: z.object({
            id: z.string(),
            name: z.string(),
          }),
          rentalTags: z
            .array(z.object({ id: z.string(), name: z.string() }))
            .optional(),
        })
        .optional(),
      residentialAreaCaption: z.string(),
      residentialAreaCode: z.string(),
      objectTypeCaption: z.string(),
      objectTypeCode: z.string(),
      boaArea: z.number().optional(),
      braArea: z.number().optional(),
    })
    .optional(),
  rentalProperty: z
    .object({
      rentalPropertyId: z.string(),
      apartmentNumber: z.number(),
      size: z.number(),
      type: z.string(),
      address: z
        .object({
          street: z.string().optional(),
          number: z.string(),
          postalCode: z.string(),
          city: z.string(),
        })
        .optional(),
      rentalPropertyType: z.string(),
      additionsIncludedInRent: z.string(),
      otherInfo: z.string().optional(),
      roomTypes: z
        .array(
          z.object({
            roomTypeId: z.string(),
            name: z.string(),
          })
        )
        .optional(),
      lastUpdated: z.coerce.date().optional(),
    })
    .optional(),
  type: z.string(),
  rentInfo: z
    .object({
      currentRent: z.object({
        rentId: z.string().optional(),
        leaseId: z.string().optional(),
        currentRent: z.number(),
        vat: z.number(),
        additionalChargeDescription: z.string().optional(),
        additionalChargeAmount: z.number().optional(),
        rentStartDate: z.coerce.date().optional(),
        rentEndDate: z.coerce.date().optional(),
      }),
    })
    .optional(),
  address: z
    .object({
      street: z.string().optional(),
      number: z.string(),
      postalCode: z.string(),
      city: z.string(),
    })
    .optional(),
  noticeGivenBy: z.string().optional(),
  noticeDate: z.coerce.date().optional(),
  noticeTimeTenant: z.union([z.string(), z.number()]).optional(),
  preferredMoveOutDate: z.coerce.date().optional(),
  terminationDate: z.coerce.date().optional(),
  contractDate: z.coerce.date().optional(),
  lastDebitDate: z.coerce.date().optional(),
  approvalDate: z.coerce.date().optional(),
  residentialArea: z
    .object({
      code: z.string(),
      caption: z.string(),
    })
    .optional(),
  rentRows: z
    .array(
      z.object({
        id: z.string(),
        amount: z.number(),
        articleId: z.string(),
        label: z.string(),
        vat: z.number(),
        from: z.string().optional(),
        to: z.string().optional(),
      })
    )
    .optional(),
  // KEEP IN SYNC WITH `Contact` above (all tenants are contacts): carry every Contact
  // field, here adding parkingSpaceWaitingList + leaseContactType. Inline copy avoids
  // a shared $ref. Enforced by tests/contact-tenant-sync.test.ts.
  tenants: z
    .array(
      z.object({
        contactCode: z.string(),
        contactKey: z.string(),
        leaseIds: z.array(z.string()).optional(),
        firstName: z.string().nullable(),
        lastName: z.string().nullable(),
        fullName: z.string().nullable(),
        nationalRegistrationNumber: z.string(),
        birthDate: z.coerce.date().nullable(),
        address: z
          .object({
            street: z.string().optional(),
            number: z.string(),
            postalCode: z.string(),
            city: z.string(),
          })
          .nullable()
          .optional(),
        phoneNumbers: z
          .array(
            z.object({
              phoneNumber: z.string(),
              type: z.string(),
              isMainNumber: z.boolean(),
            })
          )
          .optional(),
        emailAddress: z.string().nullable().optional(),
        isTenant: z.boolean(),
        specialAttention: z.boolean().optional(),
        protectedIdentity: z.boolean(),
        protectedIdentityDetails: z
          .enum(['shown', 'withheld', 'unavailable'])
          .optional(),
        // --- tenant-only additions (not part of Contact) ---
        parkingSpaceWaitingList: z
          .object({
            queueTime: z.coerce.date(),
            queuePoints: z.number(),
            type: z.number(),
          })
          .optional(),
        leaseContactType: z.string().optional(),
      })
    )
    .optional(),
})

function mapLeaseStatus(status: LeaseStatus): z.infer<typeof Lease>['status'] {
  switch (status) {
    case LeaseStatus.Current:
      return 'Current'
    case LeaseStatus.Upcoming:
      return 'Upcoming'
    case LeaseStatus.AboutToEnd:
      return 'AboutToEnd'
    case LeaseStatus.Ended:
      return 'Ended'
    case LeaseStatus.PreliminaryTerminated:
      return 'PreliminaryTerminated'
    case LeaseStatus.PendingSignature:
      return 'PendingSignature'
    case LeaseStatus.NotSent:
      return 'NotSent'
  }
}

export const LeaseBatchRequestBody = z.object({
  leaseIds: z.array(z.string()).min(1),
})

export function mapLease(lease: OnecoreTypesLease): z.infer<typeof Lease> {
  return {
    leaseId: lease.leaseId,
    leaseNumber: lease.leaseNumber,
    externalUrl: lease.externalUrl,
    leaseStartDate: lease.leaseStartDate,
    leaseEndDate: lease.leaseEndDate,
    status: mapLeaseStatus(lease.status),
    tenantContactIds: lease.tenantContactIds,
    subletContactId: lease.subletContactId,
    rentalPropertyId: lease.rentalPropertyId,
    rentalObject: lease.rentalObject,
    type: lease.type,
    noticeGivenBy: lease.noticeGivenBy,
    noticeDate: lease.noticeDate,
    noticeTimeTenant: lease.noticeTimeTenant,
    preferredMoveOutDate: lease.preferredMoveOutDate,
    terminationDate: lease.terminationDate,
    contractDate: lease.contractDate,
    lastDebitDate: lease.lastDebitDate,
    approvalDate: lease.approvalDate,
    residentialArea: lease.residentialArea,
    rentRows: lease.rentRows,
    tenants: lease.tenants,
  }
}

const IncludeContactsQueryParamSchema = z.object({
  includeContacts: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
})

const IncludeNonTenantContactsQueryParamSchema = z.object({
  includeNonTenantContacts: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
})

export const GetLeasesOptionsSchema = leasing.v1.GetLeasesOptionsSchema.merge(
  IncludeContactsQueryParamSchema
).merge(IncludeNonTenantContactsQueryParamSchema)

export const GetLeasesByContactCodeOptionsSchema =
  leasing.v1.GetLeasesByContactCodeOptionsSchema.merge(
    IncludeContactsQueryParamSchema
  ).merge(IncludeNonTenantContactsQueryParamSchema)

export const GetLeaseOptionsSchema = IncludeContactsQueryParamSchema

/**
 * A lease search result whose contacts are cut down to ids: what
 * /leases/search answers to a staff token that sends contactDetails=none.
 * A Swagger shape of core's own, so it lives here.
 */
export const LeaseSearchResultContactIdsSchema =
  leasing.v1.LeaseSearchResultSchema.extend({
    contacts: z.array(leasing.v1.LeaseContactIdSchema),
  })

export type LeaseSearchResultContactIds = z.infer<
  typeof LeaseSearchResultContactIdsSchema
>

/**
 * What /leases/search answers to a token without api-access (integrations).
 * An allow-list: a field added to the lease search later reaches
 * integrations only once it is added here.
 */
export const LeaseSearchResultForIntegrationSchema =
  leasing.v1.LeaseSearchResultSchema.pick({
    leaseId: true,
    status: true,
    leaseType: true,
    objectTypeCode: true,
    startDate: true,
    endDate: true,
    lastDebitDate: true,
    signedAt: true,
    createdAt: true,
    noticeDate: true,
    rentalObjectCode: true,
    address: true,
    postalCode: true,
    city: true,
  }).extend({
    contacts: z.array(leasing.v1.LeaseContactIdSchema),
  })

export type LeaseSearchResultForIntegration = z.infer<
  typeof LeaseSearchResultForIntegrationSchema
>
