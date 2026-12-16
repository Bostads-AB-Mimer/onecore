import { z } from 'zod'
import {
  HomeInsuranceRowSchema,
  HomeInsuranceEndActionSchema,
  HomeInsuranceLfStatusSchema,
} from './schema'

export type HomeInsuranceRow = z.infer<typeof HomeInsuranceRowSchema>
export type HomeInsuranceEndAction = z.infer<
  typeof HomeInsuranceEndActionSchema
>
export type HomeInsuranceLfStatus = z.infer<typeof HomeInsuranceLfStatusSchema>
