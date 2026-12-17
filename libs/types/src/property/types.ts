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
  CityDistrictRefSchema,
  CostCenterRefSchema,
  CreateComponentEventSchema,
  KvvAreaRefSchema,
  KvvAreaWithCostCenterSchema,
  MarketAreaSchema,
  PropertyAreasSchema,
  PropertyKvvAreaLookupSchema,
  ReplaceComponentRequestSchema,
  ReplaceComponentResponseSchema,
  PropertyShareKindSchema,
  ResidenceMediaImageLevelSchema,
  ResidenceMediaSchema,
  ResolveKvvAreaQuerySchema,
  UpdateMalarEnergiFacilityIdRequestSchema,
  UpdateMalarEnergiFacilityIdResponseSchema,
  AnalyzeComponentImageRequestSchema,
  AIComponentAnalysisSchema,
  AnalyzeComponentImageErrorCodeSchema,
} from './schema'

export type MarketArea = z.infer<typeof MarketAreaSchema>
export type KvvAreaRef = z.infer<typeof KvvAreaRefSchema>
export type CostCenterRef = z.infer<typeof CostCenterRefSchema>
export type CityDistrictRef = z.infer<typeof CityDistrictRefSchema>
export type PropertyAreas = z.infer<typeof PropertyAreasSchema>
export type PropertyKvvAreaLookup = z.infer<typeof PropertyKvvAreaLookupSchema>
export type ResolveKvvAreaQuery = z.infer<typeof ResolveKvvAreaQuerySchema>
export type PropertyShareKind = z.infer<typeof PropertyShareKindSchema>
export type KvvAreaWithCostCenter = z.infer<typeof KvvAreaWithCostCenterSchema>

export type ResidenceMediaImageLevel = z.infer<
  typeof ResidenceMediaImageLevelSchema
>
export type ResidenceMedia = z.infer<typeof ResidenceMediaSchema>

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
export type AnalyzeComponentImageRequest = z.infer<
  typeof AnalyzeComponentImageRequestSchema
>
export type AIComponentAnalysis = z.infer<typeof AIComponentAnalysisSchema>
export type AnalyzeComponentImageErrorCode = z.infer<
  typeof AnalyzeComponentImageErrorCodeSchema
>
