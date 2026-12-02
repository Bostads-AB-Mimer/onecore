import { Checkbox } from '@/shared/ui/Checkbox'
import { Label } from '@/shared/ui/Label'

import type { ActionOption } from '../lib/actionOptions'

interface ActionChecklistProps {
  actionOptions: ActionOption[]
  selectedActions: string[]
  onActionToggle: (action: string) => void
}

export function ActionChecklist({
  actionOptions,
  selectedActions,
  onActionToggle,
}: ActionChecklistProps) {
  return (
    <div className="space-y-3">
      {actionOptions.map((action) => (
        <div key={action.value} className="flex items-center space-x-2">
          <Checkbox
            id={action.value}
            checked={selectedActions.includes(action.value)}
            onCheckedChange={() => onActionToggle(action.value)}
          />
          <Label
            htmlFor={action.value}
            className="text-sm font-normal cursor-pointer"
          >
            {action.label}
          </Label>
        </div>
      ))}
    </div>
  )
}
