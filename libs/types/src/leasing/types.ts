import { z } from 'zod'
import {
  HomeInsuranceRowSchema,
  HomeInsuranceEndActionSchema,
  UpdateHomeInsuranceRowRequestSchema,
  UpdateHomeInsuranceRowResponseSchema,
  HomeInsuranceErrorCodeSchema,
  HomeInsuranceLfStatusSchema,
  ListSettingsSchema,
  ListSettingsLogEntrySchema,
  UpdateListSettingsRequestSchema,
  ListSettingsErrorCodeSchema,
  VacantParkingSpaceListItemSchema,
} from './schema'

export type HomeInsuranceRow = z.infer<typeof HomeInsuranceRowSchema>
export type HomeInsuranceEndAction = z.infer<
  typeof HomeInsuranceEndActionSchema
>
export type UpdateHomeInsuranceRowRequest = z.infer<
  typeof UpdateHomeInsuranceRowRequestSchema
>
export type UpdateHomeInsuranceRowResponse = z.infer<
  typeof UpdateHomeInsuranceRowResponseSchema
>
export type HomeInsuranceErrorCode = z.infer<
  typeof HomeInsuranceErrorCodeSchema
>
export type HomeInsuranceLfStatus = z.infer<typeof HomeInsuranceLfStatusSchema>
export type ListSettings = z.infer<typeof ListSettingsSchema>
export type ListSettingsLogEntry = z.infer<typeof ListSettingsLogEntrySchema>
export type UpdateListSettingsRequest = z.infer<
  typeof UpdateListSettingsRequestSchema
>
export type ListSettingsErrorCode = z.infer<typeof ListSettingsErrorCodeSchema>
export type VacantParkingSpaceListItem = z.infer<
  typeof VacantParkingSpaceListItemSchema
>
