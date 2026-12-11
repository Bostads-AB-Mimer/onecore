import { useMutation } from '@tanstack/react-query'

import { listsService } from '@/services/api/core/listsService'

import { downloadBlob } from '@/shared/lib/fileDownload'

/** Downloads today's Securitas list under the name core gives it. */
export function useDownloadSecuritas() {
  return useMutation({
    mutationFn: async () => {
      const file = await listsService.downloadSecuritas()
      // Core always names the file; the fallback is only for a missing header.
      const filename = file.filename ?? 'securitas.xlsx'
      const { blob, rowCount } = file
      downloadBlob(blob, filename)
      return { filename, rowCount }
    },
  })
}
