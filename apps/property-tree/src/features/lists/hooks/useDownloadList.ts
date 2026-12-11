import { useMutation } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

import { downloadBlob } from '@/shared/lib/fileDownload'

import type { ListCardDefinition } from '../lib/listDefinitions'

/** Downloads today's list under the name core gives it. */
export function useDownloadList(list: ListCardDefinition) {
  return useMutation({
    mutationFn: async () => {
      const file = await listsService.download(list.id)
      // Core always names the file; the fallback is only for a missing header.
      const filename = file.filename ?? `${list.fileStem}.xlsx`
      const { blob, rowCount } = file
      downloadBlob(blob, filename)
      return { filename, rowCount }
    },
  })
}
