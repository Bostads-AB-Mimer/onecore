import { logger } from '@onecore/utilities'
import { property } from '@onecore/types'
import { prisma } from './db'

// ==================== COMPONENT ACTIONS ====================

export const sortActionNames = (names: string[]): string[] =>
  [...names].sort((a, b) => a.localeCompare(b, 'sv'))

export const effectiveActions = (
  subtypeNames: string[],
  typeNames: string[]
): string[] => {
  const names = subtypeNames.length > 0 ? subtypeNames : typeNames
  return sortActionNames(Array.from(new Set(names)))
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
            actions: { select: { name: true } },
            componentType: {
              select: { actions: { select: { name: true } } },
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
          component.subtype.actions.map((action) => action.name),
          component.subtype.componentType.actions.map((action) => action.name)
        ),
      ])
    )

    return uniqueIds.map((componentId) => ({
      componentId,
      actions: actionsById.get(componentId.toLowerCase()) ?? [],
    }))
  } catch (err) {
    logger.error({ err }, 'component-action-adapter.getActionsForComponents')
    throw err
  }
}
