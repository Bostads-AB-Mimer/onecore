import { logger } from '@onecore/utilities'
import { property } from '@onecore/types'
import { prisma } from './db'

// ==================== COMPONENT ACTIONS ====================

export const sortActionNames = (names: string[]): string[] =>
  [...names].sort((a, b) => a.localeCompare(b, 'sv'))

type ActionRow = { name: string; outcome: string }

export const effectiveActions = (
  subtypeActions: ActionRow[],
  typeActions: ActionRow[]
): property.ComponentActionOutcome[] => {
  const rows = subtypeActions.length > 0 ? subtypeActions : typeActions
  const byName = new Map<string, property.ComponentActionOutcome>()
  for (const row of rows) {
    if (!byName.has(row.name)) {
      byName.set(row.name, property.ComponentActionOutcomeSchema.parse(row))
    }
  }
  return Array.from(byName.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'sv')
  )
}

export const getActionsForComponents = async (
  componentIds: string[]
): Promise<property.ComponentActions[]> => {
  const uniqueIds = Array.from(new Set(componentIds))

  try {
    const components = await prisma.components.findMany({
      where: { id: { in: uniqueIds } },
      select: {
        id: true,
        subtype: {
          select: {
            actions: { select: { name: true, outcome: true } },
            componentType: {
              select: {
                actions: { select: { name: true, outcome: true } },
              },
            },
          },
        },
      },
    })

    // SQL Server returns uniqueidentifiers upper-case; the caller's casing wins.
    const actionsById = new Map(
      components.map((component) => [
        component.id.toLowerCase(),
        effectiveActions(
          component.subtype.actions,
          component.subtype.componentType.actions
        ),
      ])
    )

    return uniqueIds.map((componentId) => {
      const actionOutcomes = actionsById.get(componentId.toLowerCase()) ?? []
      return {
        componentId,
        actions: actionOutcomes.map((action) => action.name),
        actionOutcomes,
      }
    })
  } catch (err) {
    logger.error({ err }, 'component-action-adapter.getActionsForComponents')
    throw err
  }
}
