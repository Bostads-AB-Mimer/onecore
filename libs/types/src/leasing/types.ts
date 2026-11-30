import { z } from 'zod'
import {
  HomeInsuranceRowSchema,
  HomeInsuranceEndActionSchema,
  UpdateHomeInsuranceRowRequestSchema,
  UpdateHomeInsuranceRowResponseSchema,
  HomeInsuranceErrorCodeSchema,
  HomeInsuranceLfStatusSchema,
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
