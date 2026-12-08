import { ComponentEvents, Components, Prisma } from '@prisma/client'
import { logger } from '@onecore/utilities'
import { property, ReplaceComponentErrorCodes } from '@onecore/types'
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
  | 'no-active-installation'
  | 'subtype-other-type'
  | 'date-before-installation'
  | ReplaceComponentErrorCodes.ConflictingEvent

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

// A REPLACED event for this work order either belongs to an earlier run of the
// same renewal (relatedComponentId null) or to a replacement (set), which
// takes the same idempotency key and so cannot coexist with a renewal.
const findStoredRenewal = async (
  tx: Tx,
  componentId: string,
  data: property.RenewComponentRequest
): Promise<RenewComponentResult | null> => {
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
  if (event.relatedComponentId) {
    return { error: ReplaceComponentErrorCodes.ConflictingEvent }
  }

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

// ==================== COMPONENT REPLACEMENTS ====================

export type ReplaceComponentResult =
  | {
      alreadyApplied: boolean
      component: Components
      installationId: string
      replaced: ComponentEvents
      installed: ComponentEvents
    }
  | { error: ReplaceComponentErrorCodes }

class ReplacementRefused extends Error {
  constructor(readonly reason: ReplaceComponentErrorCodes) {
    super(reason)
  }
}

// A REPLACED event for this work order either belongs to an earlier run of the
// same replacement (relatedComponentId set) or to a renewal (null), which
// takes the same idempotency key and so cannot coexist with a replacement.
const findStoredReplacement = async (
  tx: Tx,
  componentId: string,
  data: property.ReplaceComponentRequest
): Promise<ReplaceComponentResult | null> => {
  const replaced = await tx.componentEvents.findFirst({
    where: {
      componentId,
      eventType: 'REPLACED',
      sourceType: data.sourceType,
      sourceId: data.sourceId,
    },
  })
  if (!replaced) return null
  if (!replaced.relatedComponentId) {
    return { error: ReplaceComponentErrorCodes.ConflictingEvent }
  }

  const newComponentId = replaced.relatedComponentId
  const [component, installed, installation] = await Promise.all([
    tx.components.findUnique({ where: { id: newComponentId } }),
    tx.componentEvents.findFirst({
      where: {
        componentId: newComponentId,
        eventType: 'INSTALLED',
        sourceType: data.sourceType,
        sourceId: data.sourceId,
      },
    }),
    tx.componentInstallations.findFirst({
      where: { componentId: newComponentId, orderNumber: data.sourceId },
      orderBy: { installationDate: 'desc' },
    }),
  ])
  if (!component || !installed || !installation) {
    throw new Error(
      `Component ${componentId} has a stored replacement without its new component, INSTALLED event or installation`
    )
  }

  return {
    alreadyApplied: true,
    component,
    installationId: installation.id,
    replaced,
    installed,
  }
}

// Repeat-safe on (sourceType, sourceId, componentId); a refusal throws inside
// the transaction so nothing is written.
export const replaceComponent = async (
  componentId: string,
  data: property.ReplaceComponentRequest
): Promise<ReplaceComponentResult> => {
  const date = new Date(data.installationDate)

  try {
    return await prisma.$transaction(async (tx) => {
      const stored = await findStoredReplacement(tx, componentId, data)
      if (stored) return stored

      const old = await tx.components.findUniqueOrThrow({
        where: { id: componentId },
      })

      const model = await tx.componentModels.findUnique({
        where: { id: data.modelId },
        include: { subtype: true },
      })
      if (!model) {
        throw new ReplacementRefused(ReplaceComponentErrorCodes.ModelNotFound)
      }
      if (!sameId(model.componentSubtypeId, old.subtypeId)) {
        throw new ReplacementRefused(
          ReplaceComponentErrorCodes.ModelSubtypeMismatch
        )
      }

      const active = await findActiveInstallation(tx, componentId)
      if (!active) {
        throw new ReplacementRefused(
          ReplaceComponentErrorCodes.NoActiveInstallation
        )
      }
      if (active.installationDate && date < active.installationDate) {
        throw new ReplacementRefused(
          ReplaceComponentErrorCodes.DateBeforeInstallation
        )
      }

      // Filtered on deinstallationDate so a concurrent close leaves nothing to
      // update instead of being overwritten.
      const closed = await tx.componentInstallations.updateMany({
        where: { id: active.id, deinstallationDate: null },
        data: { deinstallationDate: date },
      })
      if (closed.count === 0) {
        throw new ReplacementRefused(
          ReplaceComponentErrorCodes.NoActiveInstallation
        )
      }

      const component = await tx.components.create({
        data: {
          subtypeId: old.subtypeId,
          modelId: model.id,
          serialNumber: data.serialNumber ?? null,
          status: 'ACTIVE',
          quantity: 1,
          condition: null,
          ncsCode: null,
          warrantyMonths: model.warrantyMonths,
          warrantyStartDate: date,
          priceAtPurchase: model.currentPrice,
          economicLifespan: model.subtype.economicLifespan,
          depreciationPriceAtPurchase: model.subtype.depreciationPrice,
        },
      })

      const installation = await tx.componentInstallations.create({
        data: {
          componentId: component.id,
          spaceId: active.spaceId,
          spaceType: active.spaceType,
          installationDate: date,
          orderNumber: data.sourceId,
          cost: model.currentInstallPrice,
        },
      })

      const event = {
        occurredAt: date,
        sourceType: data.sourceType,
        sourceId: data.sourceId,
        actor: data.actor,
        note: null,
      }
      const replaced = await tx.componentEvents.create({
        data: {
          ...event,
          componentId,
          eventType: 'REPLACED',
          relatedComponentId: component.id,
        },
      })
      const installed = await tx.componentEvents.create({
        data: {
          ...event,
          componentId: component.id,
          eventType: 'INSTALLED',
          relatedComponentId: componentId,
        },
      })

      return {
        alreadyApplied: false,
        component,
        installationId: installation.id,
        replaced,
        installed,
      }
    })
  } catch (err: unknown) {
    // An identical request running at the same time shows up either as the
    // unique index or, since it holds the installation's row lock until it
    // commits, as no active installation left to close. Look again before
    // answering, so an applied replacement is never reported as refused.
    const mayHaveLostRace =
      prismaErrorCode(err) === 'P2002' ||
      (err instanceof ReplacementRefused &&
        err.reason === ReplaceComponentErrorCodes.NoActiveInstallation)
    if (mayHaveLostRace) {
      const stored = await findStoredReplacement(prisma, componentId, data)
      if (stored) return stored
    }
    if (err instanceof ReplacementRefused) return { error: err.reason }
    logger.error({ err }, 'component-event-adapter.replaceComponent')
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
