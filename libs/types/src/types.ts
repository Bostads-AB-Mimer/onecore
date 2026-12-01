import { z } from 'zod'
import {
  ApplicantStatus,
  LeaseStatus,
  LeaseType,
  ListingStatus,
  ParkingSpaceApplicationCategory,
  ParkingSpaceType,
  OfferStatus,
  WaitingListType,
} from './enums'
import {
  ApplicationProfileHousingReferenceSchema,
  ApplicationProfileSchema,
  CommentThreadIdSchema,
  CommentTypeSchema,
  CommentSchema,
  CommentThreadSchema,
  InvoiceRowSchema,
  InvoicePaymentEventSchema,
  PaymentSyncEventSchema,
  InvoiceSchema,
  XledgerContactSchema,
  RentInvoiceRowSchema,
  LeaseRentRowSchema,
  MiscellaneousInvoiceSchema,
  MiscellaneousInvoiceBaseItemSchema,
} from './schemas/v1'
import {
  MiscellaneousInvoicePayload,
  MiscellaneousInvoiceArticle,
  MiscellaneousInvoiceRow,
} from './economy'
import { XledgerProjectSchema } from './schemas/v1/project'
import { IdentityCheckContactSchema } from './leasing/v1'

interface Contact {
  contactCode: string //cmctc.cmctckod
  contactKey: string //cmtct.keycmctc
  leaseIds?: string[]
  leases?: Lease[]
  firstName: string
  lastName: string
  fullName: string
  nationalRegistrationNumber: string
  birthDate: Date
  address?: Address
  phoneNumbers: PhoneNumber[] | undefined
  emailAddress?: string
  isTenant: boolean
  parkingSpaceWaitingList?: WaitingList
  housingWaitingList?: WaitingList
  storageWaitingList?: WaitingList
  specialAttention?: boolean
  protectedIdentity: boolean
  deceased: boolean
  emigrated: boolean
  noAdvertising: boolean
  careOf?: string
}

type NonEmptyArray<T> = [T, ...T[]]

// The idea of a tenant is that it definitely has at least one active or upcoming(?) housing contract.
// In that way it's different than a Contact, which, by how the type looks, we
// don't know if it's actually a tenant.
export type Tenant = Omit<Contact, 'leases' | 'isTenant'> & {
  currentHousingContract?: Lease
  upcomingHousingContract?: Lease
  parkingSpaceContracts?: Lease[]
  housingContracts: NonEmptyArray<Lease>
  isAboutToLeave: boolean
}

interface PhoneNumber {
  phoneNumber: string
  type: string
  isMainNumber: boolean
}

interface Lease {
  leaseId: string
  leaseNumber: string
  // Link to the lease in the source leasing system's web UI, when available
  externalUrl?: string
  leaseStartDate: Date
  leaseEndDate: Date | undefined
  status: LeaseStatus
  tenantContactIds: string[] | undefined
  subletContactId?: string
  tenants: (Contact & { leaseContactType?: string })[] | undefined //SHould really be renamed contacts if it should sitll include second hand tenants and incvopice recipients
  rentalPropertyId: string
  rentalObject?: RentalObject
  type: LeaseType
  noticeGivenBy: string | undefined
  noticeDate: Date | undefined
  noticeTimeTenant: string | undefined
  preferredMoveOutDate: Date | undefined
  terminationDate: Date | undefined
  contractDate: Date | undefined
  lastDebitDate: Date | undefined
  approvalDate: Date | undefined
  residentialArea?: ResidentialArea
  rentRows: Array<LeaseRentRow>
}

interface ResidentialArea {
  code: string
  caption: string
}

interface RentalProperty {
  rentalPropertyId: string
  apartmentNumber: number
  size: number
  type: string
  address: Address | undefined
  rentalPropertyType: string
  additionsIncludedInRent: string
  otherInfo: string | undefined
  roomTypes: Array<RoomType> | undefined
  lastUpdated: Date | undefined
}

interface Address {
  street?: string
  street2?: string
  number: string
  postalCode: string
  city: string
}

interface RentInfo {
  currentRent: Rent
  futureRents: Array<Rent> | undefined
}

interface Rent {
  rentId?: string
  leaseId?: string
  currentRent: number
  vat: number
  additionalChargeDescription: string | undefined
  additionalChargeAmount: number | undefined
  rentStartDate: Date | undefined
  rentEndDate: Date | undefined
}

interface RoomType {
  roomTypeId: string
  name: string
  materialOptionGroups?: Array<MaterialOptionGroup>
}

interface MaterialChoice {
  materialChoiceId: string
  materialOptionId: string
  materialOptionGroupId: string
  apartmentId: string
  roomTypeId: string
  materialOption?: MaterialOption | undefined
  materialOptionGroup?: MaterialOptionGroup | undefined
  roomType?: RoomType | undefined
  status: string //TODO enum of Draft/Submitted/Cancelled
  dateOfSubmission?: Date
  dateOfCancellation?: Date
}

interface MaterialOptionGroup {
  materialOptionGroupId: string
  roomTypeId: string
  roomTypeName?: string
  name?: string
  actionName?: string
  materialOptions?: Array<MaterialOption>
  materialChoices?: Array<MaterialChoice>
  type: string //TODO enum of Concept/AddOn/SingleChoice
}

interface MaterialOption {
  materialOptionId: string
  caption: string
  shortDescription?: string
  description?: string
  coverImage?: string
  images?: Array<string>
  roomTypeName?: string
  materialOptionGroupName?: string
}

interface ConsumerReport {
  pnr: string
  template: string
  status: string
  status_text: string
  errorList: Array<ConsumerReportError> | []
  name: string
  address: string
  zip: string
  city: string
}

interface ConsumerReportError {
  Cause_of_Reject: string
  Reject_text: string
  Reject_comment: string
}

interface EmailAttachment {
  filename: string
  content: string // base64 string
  contentType: string // e.g., 'application/pdf'
}

interface Email {
  to: string
  subject: string
  text: string
  attachments?: EmailAttachment[]
}

interface InvoiceNotificationEmail {
  to: string
  firstName: string
  address: string
  invoiceNumber: string
  dueDate: string
  totalAmount: string
  attachments?: EmailAttachment[]
}

interface Sms {
  phoneNumber: string
}

interface Invoices {
  unpaidInvoices?: Invoice[]
  paidInvoices?: Invoice[]
}

interface WaitingList {
  queueTime: Date
  queuePoints: number
  type: WaitingListType
}

interface Listing {
  id: number
  rentalObjectCode: string
  publishedFrom?: Date // Unset while the listing is a Draft
  publishedTo?: Date
  status: ListingStatus
  rentalRule: 'SCORED' | 'NON_SCORED'
  listingCategory: 'PARKING_SPACE' | 'APARTMENT' | 'STORAGE'
  reviewedAt?: Date | null // "Granskad – redo att publicera", set by the reviewer
  reviewedBy?: string | null
  tentativeAvailableFrom?: Date | null // "Eventuellt tillgänglig från"
  applicants?: Applicant[]
  rentalObject: RentalObject
  // Whether listing text content ("annonsinnehåll") exists for the rental
  // object. Only populated by the leasing read queries that join
  // listing_text_content (listings with applicants, listing by id).
  hasListingTextContent?: boolean
}

interface Applicant {
  id: number
  name?: string | undefined
  nationalRegistrationNumber?: string | undefined
  contactCode: string
  applicationDate: Date
  applicationType: 'Replace' | 'Additional'
  status: ApplicantStatus
  listingId: number
}

interface Offer {
  id: number
  sentAt: Date | null
  expiresAt: Date
  answeredAt: Date | null
  status: OfferStatus
  listingId: number
  offeredApplicant: Applicant
  createdAt: Date
}

interface OfferWithOfferApplicants extends Offer {
  selectedApplicants: Array<OfferApplicant>
}

interface OfferApplicant {
  id: number
  listingId: number
  offerId: number
  applicantId: number
  contactCode: string
  nationalRegistrationNumber: string
  status: ApplicantStatus
  applicationType: 'Replace' | 'Additional'
  queuePoints: number
  address: string
  hasParkingSpace: boolean
  housingLeaseStatus: LeaseStatus
  priority: number | null
  sortOrder: number
  createdAt: Date

  applicationDate: Date
  name: string
}

interface ApplicantWithListing {
  applicant: Applicant
  listing: Listing
}

interface RentalPropertyInfo {
  id: string
  type: string
  property: ApartmentInfo | CommercialSpaceInfo | ParkingSpaceInfo
  maintenanceUnits?: MaintenanceUnitInfo[]
  districtCode: string | null
  district: string | null
  marketAreaCode: string | null
  marketArea: string | null
  building: BuildingInfo
  address?: Address
}

interface ApartmentInfo {
  rentalTypeCode: string
  rentalType: string
  address: string
  code: string
  number: string
  type: string
  roomTypeCode: string
  // Whole-room count from Xpand (balgt.roomcount); null when not registered
  roomCount: number | null
  entrance: string
  floor: string
  hasElevator: boolean
  washSpace: string
  area: number
  estateCode: string
  estate: string
  buildingCode: string
  building: string
}

interface CommercialSpaceInfo {
  rentalTypeCode: string
  rentalType: string
  address: string
  code: string
  type: string
  entrance: string
  estateCode: string
  estate: string
  buildingCode: string
  building: string
}

interface ParkingSpaceInfo {
  rentalTypeCode: string
  rentalType: string
  address: string
  code: string
}

interface BuildingInfo {
  buildingCode: string | null
  building: string | null
  constructionYear?: number | null
  renovationYear?: number | null
  assessmentYear?: number | null
  buildingTypeCode: string | null
  buildingTypeCaption: string | null
}

interface ParkingSpace {
  parkingSpaceId: string
  address: Address
  rent: RentInfo
  vacantFrom: Date
  type: ParkingSpaceType
  applicationCategory: ParkingSpaceApplicationCategory
}

interface RentalObject {
  rentalObjectCode: string
  address: string
  rent?: RentalObjectRent
  availabilityInfo?: RentalObjectAvailabilityInfo
  districtCaption?: string
  districtCode?: string
  propertyCaption?: string
  propertyCode?: string
  residentialAreaCaption: string
  residentialAreaCode: string
  objectTypeCaption: string
  objectTypeCode: string
  blockStartDate?: Date //will be moved to a separate type in the future when Blocks has been moved to OneCore
  blockEndDate?: Date //will be moved to a separate type in the future when Blocks has been moved to OneCore
  braArea?: number
  btaArea?: number
  boaArea?: number
  floor?: string // apartments only
  roomCount?: number // apartments only
  isSpecialResidentialArea?: boolean
  isSpecialProperty?: boolean
  // Whether listing text content ("annonsinnehåll") exists for the rental
  // object. Only populated by the leasing vacant parking spaces route, which
  // attaches it from the leasing DB since the objects themselves come from
  // Xpand.
  hasListingTextContent?: boolean
}

interface RentalTag {
  id: string
  name: string
}

// This type is used as the return type of the function that parses the availability info of a rental object.
interface RentalObjectAvailabilityInfo {
  rentalObjectCode: string
  vacantFrom?: Date
  listingHistorySince?: Date | null // closed listings before this belong to an earlier tenancy; null means count all
  rent: RentalObjectRent
  rentalTenureType: RentalTag
  rentalTags?: RentalTag[]
}

interface RentalObjectRent {
  amount: number
  vat: number
  // The day the total (amount and vat) is the rent of. Today, unless the
  // total was recalculated for the day a new tenant would move in.
  asOf?: Date
  rows: Array<RentalObjectRentRow>
}

interface RentalObjectRentRow {
  code?: string
  description: string
  amount: number
  vatPercentage: number
  fromDate?: Date
  toDate?: Date
  // False for a row that is not part of the rent total, such as an optional
  // add-on the tenant chooses when signing. Missing means it is part of it.
  includedInRent?: boolean
}

interface MaintenanceUnitInfo {
  id: string
  rentalPropertyId: string
  code: string
  caption: string
  type: string
  estateCode: string
  estate: string
}

type ApplicationProfile = z.infer<typeof ApplicationProfileSchema>
type ApplicationProfileHousingReference = z.infer<
  typeof ApplicationProfileHousingReferenceSchema
>

type CommentThreadId = z.infer<typeof CommentThreadIdSchema>
type CommentType = z.infer<typeof CommentTypeSchema>
type Comment = z.infer<typeof CommentSchema>
type CommentThread = z.infer<typeof CommentThreadSchema>
type Invoice = z.infer<typeof InvoiceSchema>
type InvoiceRow = z.infer<typeof InvoiceRowSchema>
type MiscellaneousInvoice = z.infer<typeof MiscellaneousInvoiceSchema>
type MiscellaneousInvoiceBaseItem = z.infer<
  typeof MiscellaneousInvoiceBaseItemSchema
>
type InvoicePaymentEvent = z.infer<typeof InvoicePaymentEventSchema>
type PaymentSyncEvent = z.infer<typeof PaymentSyncEventSchema>
type RentInvoiceRow = z.infer<typeof RentInvoiceRowSchema>
type XledgerContact = z.infer<typeof XledgerContactSchema>
type XledgerProject = z.infer<typeof XledgerProjectSchema>
type LeaseRentRow = z.infer<typeof LeaseRentRowSchema>

type IdentityCheckContact = z.infer<typeof IdentityCheckContactSchema>

export type {
  Contact,
  Lease,
  RentalProperty,
  Address,
  Rent,
  RentInfo,
  RoomType,
  MaterialOption,
  MaterialOptionGroup,
  MaterialChoice,
  ConsumerReport,
  ConsumerReportError,
  Invoices,
  Invoice,
  InvoiceRow,
  MiscellaneousInvoice,
  MiscellaneousInvoiceBaseItem,
  InvoicePaymentEvent,
  PaymentSyncEvent,
  RentInvoiceRow,
  XledgerContact,
  XledgerProject,
  RentalObject,
  RentalTag,
  RentalObjectAvailabilityInfo,
  RentalObjectRent,
  RentalObjectRentRow as RentRow,
  ParkingSpace,
  Email,
  EmailAttachment,
  Sms,
  WaitingList,
  Listing,
  Applicant,
  ApplicantWithListing,
  Offer,
  OfferApplicant,
  OfferWithOfferApplicants,
  RentalPropertyInfo,
  ApartmentInfo,
  CommercialSpaceInfo,
  ParkingSpaceInfo,
  MaintenanceUnitInfo,
  ResidentialArea,
  ApplicationProfile,
  ApplicationProfileHousingReference,
  CommentThreadId,
  CommentThread,
  CommentType,
  Comment,
  LeaseRentRow,
  IdentityCheckContact,
  MiscellaneousInvoicePayload,
  MiscellaneousInvoiceArticle,
  MiscellaneousInvoiceRow,
  InvoiceNotificationEmail,
}
