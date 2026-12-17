import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, Info } from 'lucide-react'

import { useComponentEntity } from '@/entities/component'

import type { ComponentCategory, EntityType } from '@/services/types'

import { Alert, AlertDescription } from '@/shared/ui/Alert'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/ui/Collapsible'
import { Label } from '@/shared/ui/Label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/Select'

import { formatSek, formatWithUnit } from '../lib/componentRows'

export interface HierarchyData {
  categoryId?: string
  typeId?: string
  subtypeId?: string
}

export type ParentEntityType = 'category' | 'type' | 'subtype'

interface ParentHierarchySelectorProps {
  entityType: Exclude<EntityType, 'category'>
  initialHierarchy: HierarchyData
  /** The model an instance loses when it moves to another subtype. */
  currentModelName?: string
  onParentChange: (
    parentId: string | undefined,
    subtypeId: string | undefined,
    categoryType: ComponentCategory['type'] | undefined
  ) => void
}

// Map entity type to the parent ID field name used in the API
const parentIdFieldMap: Record<Exclude<EntityType, 'category'>, string> = {
  type: 'categoryId',
  subtype: 'typeId',
  model: 'componentSubtypeId',
  instance: 'subtypeId',
}

// Define which parent levels to show for each entity type
const parentLevelsMap: Record<
  Exclude<EntityType, 'category'>,
  ParentEntityType[]
> = {
  type: ['category'],
  subtype: ['category', 'type'],
  model: ['category', 'type', 'subtype'],
  instance: ['category', 'type', 'subtype'],
}

export function ParentHierarchySelector({
  entityType,
  initialHierarchy,
  currentModelName,
  onParentChange,
}: ParentHierarchySelectorProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [selectedCategoryId, setSelectedCategoryId] = useState<
    string | undefined
  >(initialHierarchy.categoryId)
  const [selectedTypeId, setSelectedTypeId] = useState<string | undefined>(
    initialHierarchy.typeId
  )
  const [selectedSubtypeId, setSelectedSubtypeId] = useState<
    string | undefined
  >(initialHierarchy.subtypeId)

  const parentLevels = parentLevelsMap[entityType]

  // Fetch categories (always needed)
  const { data: categories, isLoading: categoriesLoading } =
    useComponentEntity('category')

  const typesParentId = parentLevels.includes('type')
    ? selectedCategoryId
    : undefined
  const { data: types, isLoading: typesLoading } = useComponentEntity(
    'type',
    typesParentId,
    undefined,
    { enabled: Boolean(typesParentId) }
  )

  const subtypesParentId = parentLevels.includes('subtype')
    ? selectedTypeId
    : undefined
  const { data: subtypes, isLoading: subtypesLoading } = useComponentEntity(
    'subtype',
    subtypesParentId,
    undefined,
    { enabled: Boolean(subtypesParentId) }
  )

  // Get current selected entities for displaying info
  const selectedCategory = categories?.find((c) => c.id === selectedCategoryId)
  const selectedType = types?.find((t) => t.id === selectedTypeId)
  const selectedSubtype = subtypes?.find((s) => s.id === selectedSubtypeId)

  // Notify parent component when the direct parent changes
  useEffect(() => {
    // Get the direct parent ID based on entity type
    const getDirectParentId = (): string | undefined => {
      switch (entityType) {
        case 'type':
          return selectedCategoryId
        case 'subtype':
          return selectedTypeId
        case 'model':
          return selectedSubtypeId
        case 'instance':
          return selectedSubtypeId
        default:
          return undefined
      }
    }
    const directParentId = getDirectParentId()
    onParentChange(
      directParentId,
      selectedSubtypeId,
      categories?.find((c) => c.id === selectedCategoryId)?.type
    )
  }, [
    selectedCategoryId,
    selectedTypeId,
    selectedSubtypeId,
    categories,
    entityType,
  ])

  // Handle category change - reset all child selections
  const handleCategoryChange = (categoryId: string) => {
    setSelectedCategoryId(categoryId)
    setSelectedTypeId(undefined)
    setSelectedSubtypeId(undefined)
  }

  // Handle type change - reset subtype
  const handleTypeChange = (typeId: string) => {
    setSelectedTypeId(typeId)
    setSelectedSubtypeId(undefined)
  }

  const handleSubtypeChange = (subtypeId: string) => {
    setSelectedSubtypeId(subtypeId)
  }

  // Check if parent has changed from initial
  const hasParentChanged = (): boolean => {
    switch (entityType) {
      case 'type':
        return selectedCategoryId !== initialHierarchy.categoryId
      case 'subtype':
        return selectedTypeId !== initialHierarchy.typeId
      case 'model':
        return selectedSubtypeId !== initialHierarchy.subtypeId
      case 'instance':
        return selectedSubtypeId !== initialHierarchy.subtypeId
      default:
        return false
    }
  }

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen} className="mb-4">
      <CollapsibleTrigger className="flex items-center gap-2 w-full p-3 text-sm font-medium text-left border rounded-md hover:bg-accent transition-colors">
        {isOpen ? (
          <ChevronDown className="h-4 w-4" />
        ) : (
          <ChevronRight className="h-4 w-4" />
        )}
        Ändra tillhörighet
      </CollapsibleTrigger>

      <CollapsibleContent className="mt-2 p-4 border rounded-md space-y-4 bg-muted/30">
        {/* Category selector */}
        {parentLevels.includes('category') && (
          <div className="space-y-2">
            <Label htmlFor="category-select">Kategori</Label>
            <Select
              value={selectedCategoryId || ''}
              onValueChange={handleCategoryChange}
              disabled={categoriesLoading}
            >
              <SelectTrigger id="category-select">
                <SelectValue
                  placeholder={
                    categoriesLoading ? 'Laddar...' : 'Välj kategori'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {categories?.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.categoryName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedCategory && (
              <p className="text-xs text-muted-foreground">
                {selectedCategory.description}
              </p>
            )}
          </div>
        )}

        {/* Type selector */}
        {parentLevels.includes('type') && (
          <div className="space-y-2">
            <Label htmlFor="type-select">Typ</Label>
            <Select
              value={selectedTypeId || ''}
              onValueChange={handleTypeChange}
              disabled={!selectedCategoryId || typesLoading}
            >
              <SelectTrigger id="type-select">
                <SelectValue
                  placeholder={
                    !selectedCategoryId
                      ? 'Välj kategori först'
                      : typesLoading
                        ? 'Laddar...'
                        : 'Välj typ'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {types?.map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    {type.typeName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedType?.description && (
              <p className="text-xs text-muted-foreground">
                {selectedType.description}
              </p>
            )}
          </div>
        )}

        {/* Subtype selector */}
        {parentLevels.includes('subtype') && (
          <div className="space-y-2">
            <Label htmlFor="subtype-select">Undertyp</Label>
            <Select
              value={selectedSubtypeId || ''}
              onValueChange={handleSubtypeChange}
              disabled={!selectedTypeId || subtypesLoading}
            >
              <SelectTrigger id="subtype-select">
                <SelectValue
                  placeholder={
                    !selectedTypeId
                      ? 'Välj typ först'
                      : subtypesLoading
                        ? 'Laddar...'
                        : 'Välj undertyp'
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {subtypes?.map((subtype) => (
                  <SelectItem key={subtype.id} value={subtype.id}>
                    {subtype.subTypeName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selectedSubtype &&
              (selectedSubtype.technicalLifespan > 0 ||
                selectedSubtype.depreciationPrice > 0) && (
                <p className="text-xs text-muted-foreground">
                  Livslängd:{' '}
                  {formatWithUnit(selectedSubtype.technicalLifespan, 'år')} ·
                  Avskrivning: {formatSek(selectedSubtype.depreciationPrice)}
                </p>
              )}
          </div>
        )}

        {/* Warning message when parent has changed */}
        {hasParentChanged() && (
          <Alert>
            <Info className="h-4 w-4" />
            <AlertDescription>
              {entityType !== 'instance'
                ? 'Allt som ligger under flyttas med.'
                : currentModelName
                  ? `Modellen ${currentModelName} hör till den tidigare undertypen och tas bort. Välj en modell för den nya undertypen nedan om den är känd.`
                  : 'Komponenten flyttas till den valda undertypen.'}
            </AlertDescription>
          </Alert>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

export { parentIdFieldMap }
