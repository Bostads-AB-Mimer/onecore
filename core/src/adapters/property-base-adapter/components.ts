import { property, ReplaceComponentErrorCodes } from '@onecore/types'
import { logger, loggedAxios as axios } from '@onecore/utilities'
import createClient from 'openapi-fetch'
import { z } from 'zod'

import { AdapterResult } from '../types'
import { components, paths } from './generated/api-types'
import * as fileStorageAdapter from '../file-storage-adapter'
import config from '../../common/config'

const client = () =>
  createClient<paths>({
    baseUrl: config.propertyBaseService.url,
    headers: {
      'Content-Type': 'application/json',
    },
  })

type DocumentWithUrl = components['schemas']['DocumentWithUrl']

const upstreamErrorMessage = (body: unknown): string | undefined =>
  body &&
  typeof body === 'object' &&
  'error' in body &&
  typeof body.error === 'string'
    ? body.error
    : undefined

// ==================== COMPONENT CATEGORIES ====================

type GetComponentCategoriesResponse =
  components['schemas']['ComponentCategory'][]

async function getComponentCategories(
  page?: number,
  limit?: number
): Promise<AdapterResult<GetComponentCategoriesResponse, 'upstream_error'>> {
  try {
    const response = await client().GET('/component-categories', {
      params: { query: { page, limit } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentCategories')
    return { ok: false, err: 'upstream_error' }
  }
}

type GetComponentCategoryResponse = components['schemas']['ComponentCategory']

async function getComponentCategoryById(
  id: string
): Promise<
  AdapterResult<GetComponentCategoryResponse, 'upstream_error' | 'not_found'>
> {
  try {
    const response = await client().GET('/component-categories/{id}', {
      params: { path: { id } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentCategoryById')
    return { ok: false, err: 'upstream_error' }
  }
}

async function createComponentCategory(
  data: components['schemas']['CreateComponentCategoryRequest']
): Promise<AdapterResult<GetComponentCategoryResponse, 'upstream_error'>> {
  try {
    const response = await client().POST('/component-categories', {
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.createComponentCategory')
    return { ok: false, err: 'upstream_error' }
  }
}

async function updateComponentCategory(
  id: string,
  data: components['schemas']['UpdateComponentCategoryRequest']
): Promise<
  AdapterResult<
    GetComponentCategoryResponse,
    'upstream_error' | 'not_found' | 'conflict'
  >
> {
  try {
    const response = await client().PUT('/component-categories/{id}', {
      params: { path: { id } },
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 409) {
      return {
        ok: false,
        err: 'conflict',
        message: upstreamErrorMessage(response.error),
      }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.updateComponentCategory')
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponentCategory(
  id: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    const response = await client().DELETE('/component-categories/{id}', {
      params: { path: { id } },
    })

    if (response.response.status === 204) {
      return { ok: true, data: undefined }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.deleteComponentCategory')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT TYPES ====================

type GetComponentTypesResponse = components['schemas']['ComponentType'][]

async function getComponentTypes(
  categoryId?: string,
  page?: number,
  limit?: number
): Promise<AdapterResult<GetComponentTypesResponse, 'upstream_error'>> {
  try {
    const response = await client().GET('/component-types', {
      params: { query: { categoryId, page, limit } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentTypes')
    return { ok: false, err: 'upstream_error' }
  }
}

type GetComponentTypeResponse = components['schemas']['ComponentType']

async function getComponentTypeById(
  id: string
): Promise<
  AdapterResult<GetComponentTypeResponse, 'upstream_error' | 'not_found'>
> {
  try {
    const response = await client().GET('/component-types/{id}', {
      params: { path: { id } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentTypeById')
    return { ok: false, err: 'upstream_error' }
  }
}

async function createComponentType(
  data: components['schemas']['CreateComponentTypeRequest']
): Promise<
  AdapterResult<
    GetComponentTypeResponse,
    'upstream_error' | 'bad_request' | 'conflict'
  >
> {
  try {
    const response = await client().POST('/component-types', {
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 400) {
      return { ok: false, err: 'bad_request' }
    }

    if (response.response.status === 409) {
      return { ok: false, err: 'conflict' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.createComponentType')
    return { ok: false, err: 'upstream_error' }
  }
}

async function updateComponentType(
  id: string,
  data: components['schemas']['UpdateComponentTypeRequest']
): Promise<
  AdapterResult<
    GetComponentTypeResponse,
    'upstream_error' | 'not_found' | 'bad_request' | 'conflict'
  >
> {
  try {
    const response = await client().PUT('/component-types/{id}', {
      params: { path: { id } },
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 400) {
      return {
        ok: false,
        err: 'bad_request',
        message: upstreamErrorMessage(response.error),
      }
    }

    if (response.response.status === 409) {
      return {
        ok: false,
        err: 'conflict',
        message: upstreamErrorMessage(response.error),
      }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.updateComponentType')
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponentType(
  id: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    const response = await client().DELETE('/component-types/{id}', {
      params: { path: { id } },
    })

    if (response.response.status === 204) {
      return { ok: true, data: undefined }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.deleteComponentType')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT SUBTYPES ====================

type ComponentSubtypesPage =
  paths['/component-subtypes']['get']['responses'][200]['content']['application/json']

type GetComponentSubtypesResponse = {
  content: components['schemas']['ComponentSubtype'][]
  pagination?: ComponentSubtypesPage['pagination']
}

async function getComponentSubtypes(
  typeId?: string,
  page?: number,
  limit?: number,
  subtypeName?: string,
  categoryType?: property.ComponentCategoryType
): Promise<AdapterResult<GetComponentSubtypesResponse, 'upstream_error'>> {
  try {
    const response = await client().GET('/component-subtypes', {
      params: { query: { typeId, page, limit, subtypeName, categoryType } },
    })

    if (response.data?.content) {
      return {
        ok: true,
        data: {
          content: response.data.content,
          pagination: response.data.pagination,
        },
      }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentSubtypes')
    return { ok: false, err: 'upstream_error' }
  }
}

type GetComponentSubtypeResponse = components['schemas']['ComponentSubtype']

async function getComponentSubtypeById(
  id: string
): Promise<
  AdapterResult<GetComponentSubtypeResponse, 'upstream_error' | 'not_found'>
> {
  try {
    const response = await client().GET('/component-subtypes/{id}', {
      params: { path: { id } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentSubtypeById')
    return { ok: false, err: 'upstream_error' }
  }
}

async function createComponentSubtype(
  data: components['schemas']['CreateComponentSubtypeRequest']
): Promise<AdapterResult<GetComponentSubtypeResponse, 'upstream_error'>> {
  try {
    const response = await client().POST('/component-subtypes', {
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.createComponentSubtype')
    return { ok: false, err: 'upstream_error' }
  }
}

async function updateComponentSubtype(
  id: string,
  data: components['schemas']['UpdateComponentSubtypeRequest']
): Promise<
  AdapterResult<
    GetComponentSubtypeResponse,
    'upstream_error' | 'not_found' | 'bad_request' | 'conflict'
  >
> {
  try {
    const response = await client().PUT('/component-subtypes/{id}', {
      params: { path: { id } },
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 400) {
      return {
        ok: false,
        err: 'bad_request',
        message: upstreamErrorMessage(response.error),
      }
    }

    if (response.response.status === 409) {
      return {
        ok: false,
        err: 'conflict',
        message: upstreamErrorMessage(response.error),
      }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.updateComponentSubtype')
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponentSubtype(
  id: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    const response = await client().DELETE('/component-subtypes/{id}', {
      params: { path: { id } },
    })

    if (response.response.status === 204) {
      return { ok: true, data: undefined }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.deleteComponentSubtype')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT MODELS ====================

type GetComponentModelsResponse = components['schemas']['ComponentModel'][]

async function getComponentModels(
  componentTypeId?: string,
  subtypeId?: string,
  manufacturer?: string,
  page?: number,
  limit?: number,
  modelName?: string
): Promise<AdapterResult<GetComponentModelsResponse, 'upstream_error'>> {
  try {
    const response = await client().GET('/component-models', {
      params: {
        query: {
          componentTypeId,
          subtypeId,
          manufacturer,
          page,
          limit,
          modelName,
        },
      },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentModels')
    return { ok: false, err: 'upstream_error' }
  }
}

type GetComponentModelResponse = components['schemas']['ComponentModel']

async function getComponentModelById(
  id: string
): Promise<
  AdapterResult<GetComponentModelResponse, 'upstream_error' | 'not_found'>
> {
  try {
    const response = await client().GET('/component-models/{id}', {
      params: { path: { id } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentModelById')
    return { ok: false, err: 'upstream_error' }
  }
}

/**
 * Find a component model by exact model name match.
 * Used by the add-component process to check if a model already exists.
 */
async function findModelByExactName(
  modelName: string,
  subtypeId?: string
): Promise<
  AdapterResult<GetComponentModelResponse, 'upstream_error' | 'not_found'>
> {
  try {
    const response = await client().GET(
      '/component-models/by-name/{modelName}',
      {
        params: { path: { modelName }, query: { subtypeId } },
      }
    )

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.findModelByExactName')
    return { ok: false, err: 'upstream_error' }
  }
}

async function createComponentModel(
  data: components['schemas']['CreateComponentModelRequest']
): Promise<
  AdapterResult<GetComponentModelResponse, 'upstream_error' | 'bad_request'>
> {
  try {
    const response = await client().POST('/component-models', {
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 400) {
      return { ok: false, err: 'bad_request' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.createComponentModel')
    return { ok: false, err: 'upstream_error' }
  }
}

async function updateComponentModel(
  id: string,
  data: components['schemas']['UpdateComponentModelRequest']
): Promise<
  AdapterResult<
    GetComponentModelResponse,
    'upstream_error' | 'not_found' | 'bad_request'
  >
> {
  try {
    const response = await client().PUT('/component-models/{id}', {
      params: { path: { id } },
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 400) {
      return { ok: false, err: 'bad_request' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.updateComponentModel')
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponentModel(
  id: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    const response = await client().DELETE('/component-models/{id}', {
      params: { path: { id } },
    })

    if (response.response.status === 204) {
      return { ok: true, data: undefined }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.deleteComponentModel')
    return { ok: false, err: 'upstream_error' }
  }
}

async function getSurfaceModels(): Promise<
  AdapterResult<GetComponentModelsResponse, 'upstream_error' | 'empty_data'>
> {
  try {
    const response = await client().GET('/component-models/surface', {})

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status >= 400) {
      return { ok: false, err: 'upstream_error' }
    }

    return { ok: false, err: 'empty_data' }
  } catch (err) {
    logger.error({ err }, 'componentsAdapter.getSurfaceModels')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENTS ====================

type ComponentsPage =
  paths['/components']['get']['responses'][200]['content']['application/json']

type GetComponentsResponse = {
  content: components['schemas']['Component'][]
  pagination?: ComponentsPage['pagination']
}

type GetComponentsQuery = NonNullable<
  paths['/components']['get']['parameters']['query']
>

async function getComponents(
  query: GetComponentsQuery
): Promise<AdapterResult<GetComponentsResponse, 'upstream_error'>> {
  try {
    const response = await client().GET('/components', {
      params: { query },
    })

    if (response.data?.content) {
      return {
        ok: true,
        data: {
          content: response.data.content,
          pagination: response.data.pagination,
        },
      }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponents')
    return { ok: false, err: 'upstream_error' }
  }
}

type GetComponentResponse = components['schemas']['Component']

async function getComponentById(
  id: string
): Promise<
  AdapterResult<GetComponentResponse, 'upstream_error' | 'not_found'>
> {
  try {
    const response = await client().GET('/components/{id}', {
      params: { path: { id } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentById')
    return { ok: false, err: 'upstream_error' }
  }
}

async function createComponent(
  data: components['schemas']['CreateComponentRequest']
): Promise<
  AdapterResult<GetComponentResponse, 'upstream_error' | 'bad_request'>
> {
  try {
    const response = await client().POST('/components', {
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 400) {
      return { ok: false, err: 'bad_request' }
    }

    // Log error details from microservice response
    logger.error(
      {
        status: response.response?.status,
        error: response.error,
        requestData: data,
      },
      'property-base-adapter.createComponent failed'
    )

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error(
      { err, requestData: data },
      'property-base-adapter.createComponent exception'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

async function updateComponent(
  id: string,
  data: components['schemas']['UpdateComponentRequest']
): Promise<
  AdapterResult<
    GetComponentResponse,
    'upstream_error' | 'not_found' | 'bad_request'
  >
> {
  try {
    const response = await client().PUT('/components/{id}', {
      params: { path: { id } },
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 400) {
      return { ok: false, err: 'bad_request' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.updateComponent')
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponent(
  id: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    const response = await client().DELETE('/components/{id}', {
      params: { path: { id } },
    })

    if (response.response.status === 204) {
      return { ok: true, data: undefined }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.deleteComponent')
    return { ok: false, err: 'upstream_error' }
  }
}

async function updateComponentInspectionState(
  componentId: string,
  data: { condition: 'GOOD' | 'FAIR' | 'DAMAGED'; lastInspectionDate: string }
): Promise<
  AdapterResult<GetComponentResponse, 'upstream_error' | 'not_found'>
> {
  try {
    const response = await client().PUT('/components/{id}/inspection-state', {
      params: { path: { id: componentId } },
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error(
      { err },
      'property-base-adapter.updateComponentInspectionState'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT EVENTS ====================

type ComponentEventResponse = components['schemas']['ComponentEvent']

// statusCode tells a new event (201) from one that already existed (200)
async function createComponentEvent(
  componentId: string,
  data: components['schemas']['CreateComponentEventRequest']
): Promise<
  AdapterResult<
    ComponentEventResponse,
    'upstream_error' | 'not_found' | 'bad_request'
  >
> {
  try {
    const response = await client().POST('/components/{id}/events', {
      params: { path: { id: componentId } },
      body: data,
    })

    if (response.data?.content) {
      return {
        ok: true,
        data: response.data.content,
        statusCode: response.response.status,
      }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 400) {
      return {
        ok: false,
        err: 'bad_request',
        message: upstreamErrorMessage(response.error),
      }
    }

    logger.error(
      {
        status: response.response?.status,
        error: response.error,
        componentId,
      },
      'property-base-adapter.createComponentEvent failed'
    )

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.createComponentEvent')
    return { ok: false, err: 'upstream_error' }
  }
}

type RenewComponentResponse = property.RenewComponentResponse

// statusCode tells a new renewal (201) from one that already existed (200)
async function renewComponent(
  componentId: string,
  data: property.RenewComponentRequest
): Promise<
  AdapterResult<
    RenewComponentResponse,
    'upstream_error' | 'not_found' | 'bad_request' | 'conflict'
  >
> {
  try {
    const response = await client().POST('/components/{id}/renewals', {
      params: { path: { id: componentId } },
      body: data,
    })

    if (response.data?.content) {
      return {
        ok: true,
        data: response.data.content,
        statusCode: response.response.status,
      }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 400) {
      return {
        ok: false,
        err: 'bad_request',
        message: upstreamErrorMessage(response.error),
      }
    }

    if (response.response.status === 409) {
      return {
        ok: false,
        err: 'conflict',
        message: upstreamErrorMessage(response.error),
      }
    }

    logger.error(
      {
        status: response.response?.status,
        error: response.error,
        componentId,
      },
      'property-base-adapter.renewComponent failed'
    )

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.renewComponent')
    return { ok: false, err: 'upstream_error' }
  }
}

const ReplaceComponentErrorBodySchema = z.object({
  error: z.nativeEnum(ReplaceComponentErrorCodes),
  reason: z.string().optional(),
})

// statusCode tells a new replacement (201) from one that already existed (200)
async function replaceComponent(
  componentId: string,
  data: property.ReplaceComponentRequest
): Promise<
  AdapterResult<property.ReplaceComponentResponse, ReplaceComponentErrorCodes>
> {
  try {
    const response = await client().POST('/components/{id}/replacements', {
      params: { path: { id: componentId } },
      body: data,
    })
    const status = response.response.status

    if (response.data?.content) {
      return { ok: true, data: response.data.content, statusCode: status }
    }

    if (status === 400 || status === 404 || status === 409) {
      const coded = ReplaceComponentErrorBodySchema.safeParse(response.error)
      if (coded.success) {
        return {
          ok: false,
          err: coded.data.error,
          statusCode: status,
          message: coded.data.reason,
        }
      }

      // parseRequest in property answers a rejected body with a 400 without a code
      if (status === 400) {
        return {
          ok: false,
          err: ReplaceComponentErrorCodes.ValidationError,
          statusCode: status,
        }
      }
    }

    logger.error(
      { status, error: response.error, componentId },
      'property-base-adapter.replaceComponent failed'
    )

    return {
      ok: false,
      err: ReplaceComponentErrorCodes.InternalError,
      statusCode: status,
    }
  } catch (err: unknown) {
    logger.error({ err }, 'property-base-adapter.replaceComponent')
    return { ok: false, err: ReplaceComponentErrorCodes.InternalError }
  }
}

async function getComponentEvents(
  componentId: string
): Promise<
  AdapterResult<
    ComponentEventResponse[],
    'upstream_error' | 'not_found' | 'bad_request'
  >
> {
  try {
    const response = await client().GET('/components/{id}/events', {
      params: { path: { id: componentId } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 400) {
      return {
        ok: false,
        err: 'bad_request',
        message: upstreamErrorMessage(response.error),
      }
    }

    logger.error(
      {
        status: response.response?.status,
        error: response.error,
        componentId,
      },
      'property-base-adapter.getComponentEvents failed'
    )

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentEvents')
    return { ok: false, err: 'upstream_error' }
  }
}

async function getComponentEventsBySource(
  sourceType: property.ComponentEventSourceType,
  sourceId: string
): Promise<
  AdapterResult<ComponentEventResponse[], 'upstream_error' | 'bad_request'>
> {
  try {
    const response = await client().GET('/component-events', {
      params: { query: { sourceType, sourceId } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 400) {
      return {
        ok: false,
        err: 'bad_request',
        message: upstreamErrorMessage(response.error),
      }
    }

    logger.error(
      {
        status: response.response?.status,
        error: response.error,
        sourceType,
        sourceId,
      },
      'property-base-adapter.getComponentEventsBySource failed'
    )

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentEventsBySource')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT ACTIONS ====================

async function getComponentActions(
  componentIds: string[]
): Promise<
  AdapterResult<property.ComponentActions[], 'bad_request' | 'upstream_error'>
> {
  try {
    const response = await client().GET('/component-actions', {
      params: { query: { componentIds: componentIds.join(',') } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 400) {
      return {
        ok: false,
        err: 'bad_request',
        message: upstreamErrorMessage(response.error),
      }
    }

    logger.error(
      {
        status: response.response?.status,
        error: response.error,
        componentIds,
      },
      'property-base-adapter.getComponentActions failed'
    )

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentActions')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT INSTALLATIONS ====================

type GetComponentInstallationsResponse =
  components['schemas']['ComponentInstallation'][]

async function getComponentInstallations(
  componentId?: string,
  spaceId?: string,
  buildingPartId?: string,
  page?: number,
  limit?: number
): Promise<AdapterResult<GetComponentInstallationsResponse, 'upstream_error'>> {
  try {
    const response = await client().GET('/component-installations', {
      params: { query: { componentId, spaceId, buildingPartId, page, limit } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentInstallations')
    return { ok: false, err: 'upstream_error' }
  }
}

type GetComponentInstallationResponse =
  components['schemas']['ComponentInstallation']

async function getComponentInstallationById(
  id: string
): Promise<
  AdapterResult<
    GetComponentInstallationResponse,
    'upstream_error' | 'not_found'
  >
> {
  try {
    const response = await client().GET('/component-installations/{id}', {
      params: { path: { id } },
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentInstallationById')
    return { ok: false, err: 'upstream_error' }
  }
}

async function createComponentInstallation(
  data: components['schemas']['CreateComponentInstallationRequest']
): Promise<
  AdapterResult<GetComponentInstallationResponse, 'upstream_error' | 'conflict'>
> {
  try {
    const response = await client().POST('/component-installations', {
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 409) {
      return { ok: false, err: 'conflict' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.createComponentInstallation')
    return { ok: false, err: 'upstream_error' }
  }
}

async function updateComponentInstallation(
  id: string,
  data: components['schemas']['UpdateComponentInstallationRequest']
): Promise<
  AdapterResult<
    GetComponentInstallationResponse,
    'upstream_error' | 'not_found' | 'conflict'
  >
> {
  try {
    const response = await client().PUT('/component-installations/{id}', {
      params: { path: { id } },
      body: data,
    })

    if (response.data?.content) {
      return { ok: true, data: response.data.content }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    if (response.response.status === 409) {
      return { ok: false, err: 'conflict' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.updateComponentInstallation')
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponentInstallation(
  id: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    const response = await client().DELETE('/component-installations/{id}', {
      params: { path: { id } },
    })

    if (response.response.status === 204) {
      return { ok: true, data: undefined }
    }

    if (response.response.status === 404) {
      return { ok: false, err: 'not_found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.deleteComponentInstallation')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENTS BY ROOM ====================

type GetComponentsByRoomIdResponse = components['schemas']['Component'][]

async function getComponentsByRoomId(
  roomId: string
): Promise<
  AdapterResult<GetComponentsByRoomIdResponse, 'not-found' | 'upstream_error'>
> {
  try {
    const fetchResponse = await client().GET('/components/by-room/{roomId}', {
      params: { path: { roomId } },
    })

    if (fetchResponse.data?.content) {
      return { ok: true, data: fetchResponse.data.content }
    }

    if (fetchResponse.response.status === 404) {
      return { ok: false, err: 'not-found' }
    }

    return { ok: false, err: 'upstream_error' }
  } catch (err) {
    logger.error({ err }, 'property-base-adapter.getComponentsByRoomId')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT FILE UPLOADS ====================

async function uploadComponentFile(
  componentId: string,
  fileBuffer: Buffer,
  fileName: string,
  mimeType: string,
  _caption?: string
): Promise<
  AdapterResult<DocumentWithUrl, 'upstream_error' | 'bad_request' | 'forbidden'>
> {
  try {
    // Step 1: Upload file to file-storage service
    // Use folder structure: component-instance/{componentId}/{fileName}
    // This matches the frontend ContextType.ComponentInstance = 'component-instance'
    const storageFileName = `component-instance/${componentId}/${fileName}`

    const uploadResult = await fileStorageAdapter.uploadFile(
      storageFileName,
      fileBuffer,
      mimeType
    )

    if (!uploadResult.ok) {
      return {
        ok: false,
        err:
          uploadResult.err === 'bad_request' ? 'bad_request' : 'upstream_error',
      }
    }

    const fileId = uploadResult.data.fileName

    // Step 2: Create document metadata in property service
    const documentResponse = await axios.post(
      `${config.propertyBaseService.url}/documents`,
      {
        fileId,
        componentInstanceId: componentId,
      },
      {
        headers: { 'Content-Type': 'application/json' },
      }
    )

    if (!documentResponse.data) {
      return { ok: false, err: 'upstream_error' }
    }

    // Step 3: Get presigned URL for the file
    const urlResult = await fileStorageAdapter.getFileUrl(fileId, 86400)

    // Return combined result
    const result: DocumentWithUrl = {
      id: documentResponse.data.id,
      fileId: documentResponse.data.fileId,
      originalName: fileName,
      mimeType: mimeType,
      size: fileBuffer.length,
      createdAt: documentResponse.data.createdAt,
      url: urlResult.ok ? urlResult.data.url : '',
    }

    return { ok: true, data: result }
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number } }
    if (axiosErr.response?.status === 400) {
      return { ok: false, err: 'bad_request' }
    }
    if (axiosErr.response?.status === 403) {
      return { ok: false, err: 'forbidden' }
    }
    logger.error(
      { err, componentId },
      'property-base-adapter.uploadComponentFile'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

async function getComponentFiles(
  componentId: string
): Promise<AdapterResult<DocumentWithUrl[], 'upstream_error' | 'not_found'>> {
  try {
    // Get document metadata from property service
    const response = await client().GET('/documents/component-instances/{id}', {
      params: {
        path: { id: componentId },
      },
    })

    if (!response.data) {
      return { ok: false, err: 'not_found' }
    }

    const documents = response.data as Array<{
      id: string
      fileId: string
      createdAt: string
    }>

    // Fetch presigned URLs and metadata for each document from file-storage
    const documentsWithUrls = await Promise.all(
      documents.map(async (doc) => {
        try {
          const [urlResult, metadataResult] = await Promise.all([
            fileStorageAdapter.getFileUrl(doc.fileId, 86400),
            fileStorageAdapter.getFileMetadata(doc.fileId),
          ])

          return {
            id: doc.id,
            fileId: doc.fileId,
            originalName:
              (metadataResult.ok &&
                metadataResult.data?.metaData?.['x-amz-meta-original-name']) ||
              doc.fileId,
            mimeType:
              (metadataResult.ok &&
                metadataResult.data?.metaData?.['content-type']) ||
              'application/octet-stream',
            size: (metadataResult.ok && metadataResult.data?.size) || 0,
            createdAt: doc.createdAt,
            url: urlResult.ok ? urlResult.data.url : '',
          } as DocumentWithUrl
        } catch {
          return {
            id: doc.id,
            fileId: doc.fileId,
            originalName: doc.fileId,
            mimeType: 'application/octet-stream',
            size: 0,
            createdAt: doc.createdAt,
            url: '',
          } as DocumentWithUrl
        }
      })
    )

    return { ok: true, data: documentsWithUrls }
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number } }
    if (axiosErr.response?.status === 404) {
      return { ok: false, err: 'not_found' }
    }
    logger.error(
      { err, componentId },
      'property-base-adapter.getComponentFiles'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponentFile(
  documentId: string,
  fileId?: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    // Delete document metadata from property service
    await client().DELETE('/documents/{id}', {
      params: {
        path: { id: documentId },
      },
    })

    // Also delete file from file-storage if fileId provided
    if (fileId) {
      await fileStorageAdapter.deleteFile(fileId)
    }

    return { ok: true, data: undefined }
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number } }
    if (axiosErr.response?.status === 404) {
      return { ok: false, err: 'not_found' }
    }
    logger.error(
      { err, documentId },
      'property-base-adapter.deleteComponentFile'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== COMPONENT MODEL DOCUMENTS ====================

async function uploadComponentModelDocument(
  modelId: string,
  fileBuffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<
  AdapterResult<DocumentWithUrl, 'upstream_error' | 'bad_request' | 'forbidden'>
> {
  try {
    // Step 1: Upload file to file-storage service
    // Use folder structure: component-model/{modelId}/{fileName}
    // This matches the frontend ContextType.ComponentModel = 'component-model'
    const storageFileName = `component-model/${modelId}/${fileName}`

    const uploadResult = await fileStorageAdapter.uploadFile(
      storageFileName,
      fileBuffer,
      mimeType
    )

    if (!uploadResult.ok) {
      return {
        ok: false,
        err:
          uploadResult.err === 'bad_request' ? 'bad_request' : 'upstream_error',
      }
    }

    const fileId = uploadResult.data.fileName

    // Step 2: Create document metadata in property service
    const documentResponse = await axios.post(
      `${config.propertyBaseService.url}/documents`,
      {
        fileId,
        componentModelId: modelId,
      },
      {
        headers: { 'Content-Type': 'application/json' },
      }
    )

    if (!documentResponse.data) {
      return { ok: false, err: 'upstream_error' }
    }

    // Step 3: Get presigned URL for the file
    const urlResult = await fileStorageAdapter.getFileUrl(fileId, 86400)

    // Return combined result
    const result: DocumentWithUrl = {
      id: documentResponse.data.id,
      fileId: documentResponse.data.fileId,
      originalName: fileName,
      mimeType: mimeType,
      size: fileBuffer.length,
      createdAt: documentResponse.data.createdAt,
      url: urlResult.ok ? urlResult.data.url : '',
    }

    return { ok: true, data: result }
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number } }
    if (axiosErr.response?.status === 400) {
      return { ok: false, err: 'bad_request' }
    }
    if (axiosErr.response?.status === 403) {
      return { ok: false, err: 'forbidden' }
    }
    logger.error(
      { err, modelId },
      'property-base-adapter.uploadComponentModelDocument'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

async function getComponentModelDocuments(
  modelId: string
): Promise<AdapterResult<DocumentWithUrl[], 'upstream_error' | 'not_found'>> {
  try {
    // Get document metadata from property service
    const response = await client().GET('/documents/component-models/{id}', {
      params: {
        path: { id: modelId },
      },
    })

    if (!response.data) {
      return { ok: false, err: 'not_found' }
    }

    const documents = response.data as Array<{
      id: string
      fileId: string
      createdAt: string
    }>

    // Fetch presigned URLs and metadata for each document from file-storage
    const documentsWithUrls = await Promise.all(
      documents.map(async (doc) => {
        try {
          const [urlResult, metadataResult] = await Promise.all([
            fileStorageAdapter.getFileUrl(doc.fileId, 86400),
            fileStorageAdapter.getFileMetadata(doc.fileId),
          ])

          return {
            id: doc.id,
            fileId: doc.fileId,
            originalName:
              (metadataResult.ok &&
                metadataResult.data?.metaData?.['x-amz-meta-original-name']) ||
              doc.fileId,
            mimeType:
              (metadataResult.ok &&
                metadataResult.data?.metaData?.['content-type']) ||
              'application/octet-stream',
            size: (metadataResult.ok && metadataResult.data?.size) || 0,
            createdAt: doc.createdAt,
            url: urlResult.ok ? urlResult.data.url : '',
          } as DocumentWithUrl
        } catch {
          return {
            id: doc.id,
            fileId: doc.fileId,
            originalName: doc.fileId,
            mimeType: 'application/octet-stream',
            size: 0,
            createdAt: doc.createdAt,
            url: '',
          } as DocumentWithUrl
        }
      })
    )

    return { ok: true, data: documentsWithUrls }
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number } }
    if (axiosErr.response?.status === 404) {
      return { ok: false, err: 'not_found' }
    }
    logger.error(
      { err, modelId },
      'property-base-adapter.getComponentModelDocuments'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

async function deleteComponentModelDocument(
  documentId: string,
  fileId?: string
): Promise<AdapterResult<void, 'upstream_error' | 'not_found'>> {
  try {
    // Delete document metadata from property service
    await client().DELETE('/documents/{id}', {
      params: {
        path: { id: documentId },
      },
    })

    // Also delete file from file-storage if fileId provided
    if (fileId) {
      await fileStorageAdapter.deleteFile(fileId)
    }

    return { ok: true, data: undefined }
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number } }
    if (axiosErr.response?.status === 404) {
      return { ok: false, err: 'not_found' }
    }
    logger.error(
      { err, documentId },
      'property-base-adapter.deleteComponentModelDocument'
    )
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== DOCUMENT METADATA ====================

async function createDocument(data: {
  fileId: string
  componentInstanceId?: string
  componentModelId?: string
}): Promise<
  AdapterResult<
    { id: string; fileId: string; createdAt: string },
    'bad_request' | 'upstream_error'
  >
> {
  try {
    const response = await axios.post(
      `${config.propertyBaseService.url}/documents`,
      data
    )
    return { ok: true, data: response.data }
  } catch (err: unknown) {
    const axiosErr = err as { response?: { status?: number } }
    if (axiosErr.response?.status === 400) {
      return { ok: false, err: 'bad_request' }
    }
    logger.error({ err, data }, 'property-base-adapter.createDocument')
    return { ok: false, err: 'upstream_error' }
  }
}

// ==================== AI COMPONENT ANALYSIS ====================

export type AnalyzeComponentImageError =
  property.AnalyzeComponentImageErrorCode | 'invalid_request'

const AnalyzeComponentImageErrorBodySchema = z.object({
  reason: property.AnalyzeComponentImageErrorCodeSchema,
})

async function analyzeComponentImage(
  data: components['schemas']['AnalyzeComponentImageRequest']
): Promise<
  AdapterResult<property.AIComponentAnalysis, AnalyzeComponentImageError>
> {
  try {
    const {
      data: body,
      error,
      response,
    } = await client().POST('/components/analyze-image', { body: data })

    // openapi-fetch returns errors in `error`, not as exceptions
    if (!response.ok) {
      if (response.status === 400) {
        return { ok: false, err: 'invalid_request' }
      }

      // The service states why it failed in `reason`; a body without a known
      // reason is treated as a general failure.
      const parsed = AnalyzeComponentImageErrorBodySchema.safeParse(error)
      return {
        ok: false,
        err: parsed.success ? parsed.data.reason : 'analysis_failed',
      }
    }

    // Throws on a body that is not an analysis; caught and logged below.
    return {
      ok: true,
      data: property.AIComponentAnalysisSchema.parse(body?.content),
    }
  } catch (err: unknown) {
    logger.error({ err }, 'property-base-adapter.analyzeComponentImage')
    return { ok: false, err: 'analysis_failed' }
  }
}

export {
  // Component Categories
  getComponentCategories,
  getComponentCategoryById,
  createComponentCategory,
  updateComponentCategory,
  deleteComponentCategory,
  // Component Types
  getComponentTypes,
  getComponentTypeById,
  createComponentType,
  updateComponentType,
  deleteComponentType,
  // Component Subtypes
  getComponentSubtypes,
  getComponentSubtypeById,
  createComponentSubtype,
  updateComponentSubtype,
  deleteComponentSubtype,
  // Component Models
  getComponentModels,
  getComponentModelById,
  findModelByExactName,
  createComponentModel,
  updateComponentModel,
  deleteComponentModel,
  getSurfaceModels,
  // Components
  getComponents,
  getComponentById,
  createComponent,
  updateComponent,
  deleteComponent,
  updateComponentInspectionState,
  // Component Events
  createComponentEvent,
  renewComponent,
  replaceComponent,
  getComponentEvents,
  getComponentEventsBySource,
  // Component Actions
  getComponentActions,
  // Component Installations
  getComponentInstallations,
  getComponentInstallationById,
  createComponentInstallation,
  updateComponentInstallation,
  deleteComponentInstallation,
  // Components by Room
  getComponentsByRoomId,
  // Component File Uploads
  uploadComponentFile,
  getComponentFiles,
  deleteComponentFile,
  // Component Model Documents
  uploadComponentModelDocument,
  getComponentModelDocuments,
  deleteComponentModelDocument,
  // Document Metadata
  createDocument,
  // AI Analysis
  analyzeComponentImage,
}
