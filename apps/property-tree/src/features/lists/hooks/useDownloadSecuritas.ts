import { useMutation } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

import { downloadBlob } from '@/shared/lib/fileDownload'

import { swedishToday } from '../lib/listMessages'

/** Downloads today's Securitas list and saves it as securitas-yyyy-mm-dd.xlsx. */
export function useDownloadSecuritas() {
  return useMutation({
    mutationFn: async () => {
      const { blob, rowCount } = await listsService.downloadSecuritas()
      const filename = `securitas-${swedishToday()}.xlsx`
      downloadBlob(blob, filename)
      return { filename, rowCount }
    },
  })
}
