import { z } from 'zod'

import {
  ApartmentTemperaturesIntervalSchema,
  ApartmentTemperaturesQuerySchema,
  ApartmentTemperaturePointSchema,
  ApartmentTemperatureSeriesSchema,
  ApartmentTemperaturesResponseSchema,
  ComponentActionOutcomeSchema,
  ComponentActionsQuerySchema,
  ComponentActionsSchema,
  ComponentEventSchema,
  ComponentEventSourceTypeSchema,
  ComponentEventsBySourceQuerySchema,
  ComponentEventTypeSchema,
  CostCenterRefSchema,
  CreateComponentEventSchema,
  KvvAreaRefSchema,
  KvvAreaWithCostCenterSchema,
  MarketAreaSchema,
  PropertyKvvAreaLookupSchema,
  ReplaceComponentRequestSchema,
  ReplaceComponentResponseSchema,
  UpdateMalarEnergiFacilityIdRequestSchema,
  UpdateMalarEnergiFacilityIdResponseSchema,
} from './schema'

export type MarketArea = z.infer<typeof MarketAreaSchema>
export type KvvAreaRef = z.infer<typeof KvvAreaRefSchema>
export type CostCenterRef = z.infer<typeof CostCenterRefSchema>
export type PropertyKvvAreaLookup = z.infer<typeof PropertyKvvAreaLookupSchema>
export type KvvAreaWithCostCenter = z.infer<typeof KvvAreaWithCostCenterSchema>

export type UpdateMalarEnergiFacilityIdRequest = z.infer<
  typeof UpdateMalarEnergiFacilityIdRequestSchema
>

export type UpdateMalarEnergiFacilityIdResponse = z.infer<
  typeof UpdateMalarEnergiFacilityIdResponseSchema
>

export type ApartmentTemperaturesInterval = z.infer<
  typeof ApartmentTemperaturesIntervalSchema
>
export type ApartmentTemperaturesQuery = z.infer<
  typeof ApartmentTemperaturesQuerySchema
>
export type ApartmentTemperaturePoint = z.infer<
  typeof ApartmentTemperaturePointSchema
>
export type ApartmentTemperatureSeries = z.infer<
  typeof ApartmentTemperatureSeriesSchema
>
export type ApartmentTemperaturesResponse = z.infer<
  typeof ApartmentTemperaturesResponseSchema
>

export type ComponentEventType = z.infer<typeof ComponentEventTypeSchema>
export type ComponentEventSourceType = z.infer<
  typeof ComponentEventSourceTypeSchema
>
export type ComponentEvent = z.infer<typeof ComponentEventSchema>
export type CreateComponentEvent = z.infer<typeof CreateComponentEventSchema>
export type ComponentEventsBySourceQuery = z.infer<
  typeof ComponentEventsBySourceQuerySchema
>
export type ReplaceComponentRequest = z.infer<
  typeof ReplaceComponentRequestSchema
>
export type ReplaceComponentResponse = z.infer<
  typeof ReplaceComponentResponseSchema
>
export type ComponentActionsQuery = z.infer<typeof ComponentActionsQuerySchema>
export type ComponentActions = z.infer<typeof ComponentActionsSchema>
export type ComponentActionOutcome = z.infer<
  typeof ComponentActionOutcomeSchema
>
