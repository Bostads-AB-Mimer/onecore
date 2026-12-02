import { ComponentEvents, Prisma } from '@prisma/client'
import { logger } from '@onecore/utilities'
import { property } from '@onecore/types'
import { prismaErrorCode } from '@src/utils/prisma-errors'
import { prisma } from './db'

// ==================== COMPONENT EVENTS ====================

const newestFirst: Prisma.ComponentEventsOrderByWithRelationInput[] = [
  { occurredAt: 'desc' },
  { createdAt: 'desc' },
]

const sameId = (a?: string | null, b?: string | null) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

export const componentExists = async (id: string) => {
  try {
    return (await prisma.components.count({ where: { id } })) > 0
  } catch (err) {
    logger.error({ err }, 'component-event-adapter.componentExists')
    throw err
  }
}

// The idempotency key is the filtered unique index
// UX_component_events_source_component_event. Prisma cannot model it, so no
// upsert: callers look for a repeat first, and create looks again if a
// concurrent insert wins.
export const findRepeatedComponentEvent = async (
  componentId: string,
  data: property.CreateComponentEvent
): Promise<ComponentEvents | null> => {
  if (!data.sourceId) return null

  try {
    const existing = await prisma.componentEvents.findFirst({
      where: {
        componentId,
        eventType: data.eventType,
        sourceType: data.sourceType,
        sourceId: data.sourceId,
      },
    })

    if (
      existing &&
      (existing.occurredAt.toISOString().slice(0, 10) !== data.occurredAt ||
        existing.actor !== data.actor ||
        (existing.note ?? null) !== (data.note ?? null) ||
        !sameId(existing.relatedComponentId, data.relatedComponentId))
    ) {
      logger.warn(
        { eventId: existing.id, sourceId: data.sourceId },
        'component-event-adapter.findRepeatedComponentEvent: repeated event differs from the stored one, keeping the stored one'
      )
    }

    return existing
  } catch (err) {
    logger.error({ err }, 'component-event-adapter.findRepeatedComponentEvent')
    throw err
  }
}

export const createComponentEvent = async (
  componentId: string,
  data: property.CreateComponentEvent
): Promise<{ created: boolean; event: ComponentEvents }> => {
  try {
    const event = await prisma.componentEvents.create({
      data: {
        componentId,
        eventType: data.eventType,
        occurredAt: new Date(data.occurredAt),
        sourceType: data.sourceType,
        sourceId: data.sourceId ?? null,
        relatedComponentId: data.relatedComponentId ?? null,
        actor: data.actor,
        note: data.note ?? null,
      },
    })
    return { created: true, event }
  } catch (err) {
    if (prismaErrorCode(err) === 'P2002') {
      const existing = await findRepeatedComponentEvent(componentId, data)
      if (existing) return { created: false, event: existing }
    }
    logger.error({ err }, 'component-event-adapter.createComponentEvent')
    throw err
  }
}

// ==================== COMPONENT RENEWALS ====================

export type RenewComponentError =
  'no-active-installation' | 'subtype-other-type' | 'date-before-installation'

export type RenewComponentResult =
  | { created: boolean; event: ComponentEvents; installationId: string }
  | { error: RenewComponentError }

class RenewalRefused extends Error {
  constructor(readonly reason: RenewComponentError) {
    super(reason)
  }
}

type Tx = Prisma.TransactionClient

const findActiveInstallation = (tx: Tx, componentId: string) =>
  tx.componentInstallations.findFirst({
    where: { componentId, deinstallationDate: null },
    orderBy: { installationDate: 'desc' },
  })

const findStoredRenewal = async (
  tx: Tx,
  componentId: string,
  data: property.RenewComponentRequest
) => {
  if (!data.sourceId) return null

  const event = await tx.componentEvents.findFirst({
    where: {
      componentId,
      eventType: 'REPLACED',
      sourceType: data.sourceType,
      sourceId: data.sourceId,
    },
  })
  if (!event) return null

  const installation = await findActiveInstallation(tx, componentId)
  if (!installation) {
    throw new Error(
      `Component ${componentId} has a stored renewal but no active installation`
    )
  }
  return { created: false, event, installationId: installation.id }
}

const applyRenewalToComponent = async (
  tx: Tx,
  componentId: string,
  data: property.RenewComponentRequest
) => {
  const component = await tx.components.findUniqueOrThrow({
    where: { id: componentId },
    include: { subtype: true, model: true },
  })

  const update: Prisma.ComponentsUncheckedUpdateInput = {}
  if (data.ncsCode) update.ncsCode = data.ncsCode

  if (data.subtypeId && !sameId(data.subtypeId, component.subtypeId)) {
    const subtype = await tx.componentSubtypes.findUnique({
      where: { id: data.subtypeId },
    })
    if (!subtype || !sameId(subtype.typeId, component.subtype.typeId)) {
      throw new RenewalRefused('subtype-other-type')
    }
    update.subtypeId = subtype.id
    if (
      component.model &&
      !sameId(component.model.componentSubtypeId, subtype.id)
    ) {
      update.modelId = null
    }
  }

  if (Object.keys(update).length > 0) {
    await tx.components.update({ where: { id: componentId }, data: update })
  }
}

// Repeat-safe on (sourceType, sourceId, componentId) like createComponentEvent;
// a refusal throws inside the transaction so nothing is written.
export const renewComponent = async (
  componentId: string,
  data: property.RenewComponentRequest
): Promise<RenewComponentResult> => {
  const occurredAt = new Date(data.occurredAt)

  try {
    return await prisma.$transaction(async (tx) => {
      const stored = await findStoredRenewal(tx, componentId, data)
      if (stored) return stored

      const event = await tx.componentEvents.create({
        data: {
          componentId,
          eventType: 'REPLACED',
          occurredAt,
          sourceType: data.sourceType,
          sourceId: data.sourceId ?? null,
          relatedComponentId: null,
          actor: data.actor,
          note: data.note ?? null,
        },
      })

      const active = await findActiveInstallation(tx, componentId)
      if (!active) throw new RenewalRefused('no-active-installation')
      if (active.installationDate && occurredAt < active.installationDate) {
        throw new RenewalRefused('date-before-installation')
      }

      await tx.componentInstallations.update({
        where: { id: active.id },
        data: { deinstallationDate: occurredAt },
      })
      const installation = await tx.componentInstallations.create({
        data: {
          componentId,
          spaceId: active.spaceId,
          spaceType: active.spaceType,
          installationDate: occurredAt,
          orderNumber: data.sourceId ?? null,
          cost: 0,
        },
      })

      await applyRenewalToComponent(tx, componentId, data)

      return { created: true, event, installationId: installation.id }
    })
  } catch (err) {
    if (err instanceof RenewalRefused) return { error: err.reason }
    if (prismaErrorCode(err) === 'P2002') {
      const stored = await findStoredRenewal(prisma, componentId, data)
      if (stored) return stored
    }
    logger.error({ err }, 'component-event-adapter.renewComponent')
    throw err
  }
}

export const getComponentEvents = async (componentId: string) => {
  try {
    return await prisma.componentEvents.findMany({
      where: { componentId },
      orderBy: newestFirst,
    })
  } catch (err) {
    logger.error({ err }, 'component-event-adapter.getComponentEvents')
    throw err
  }
}

export const getComponentEventsBySource = async (
  sourceType: property.ComponentEventSourceType,
  sourceId: string
) => {
  try {
    return await prisma.componentEvents.findMany({
      where: { sourceType, sourceId },
      orderBy: newestFirst,
    })
  } catch (err) {
    logger.error({ err }, 'component-event-adapter.getComponentEventsBySource')
    throw err
  }
}
