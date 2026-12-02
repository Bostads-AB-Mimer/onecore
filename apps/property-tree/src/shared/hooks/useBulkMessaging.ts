import { useCallback, useMemo, useRef, useState } from 'react'

import { useToast } from '@/shared/hooks/useToast'
import {
  formatScheduleTimestamp,
  scheduleSendErrorText,
} from '@/shared/lib/schedule'
import { getIdRange } from '@/shared/lib/selectRange'
import { templateErrorText } from '@/shared/lib/templateErrorText'
import type { EmailRecipient } from '@/shared/ui/EmailModal'
import type { SmsRecipient } from '@/shared/ui/SmsModal'

export interface Contact {
  contactCode: string
  name: string
  phone: string | null
  email: string | null
}

type SelectionEntry = Pick<SelectedItem, 'label' | 'contacts'>

export interface UseBulkMessagingOptions<TItem> {
  /** Items currently displayed on the page */
  items: TItem[]
  /** Total count across all pages (for "select all" display) */
  totalCount: number
  /** Extract unique ID from an item */
  getItemId: (item: TItem) => string
  /** Extract contacts from an item */
  getContacts: (item: TItem) => Contact[]
  /** Label shown for a selected item in the selection list (defaults to its id) */
  getItemLabel?: (item: TItem) => string
  /**
   * Identifies the current search/filter. While "all results" is selected the
   * selection is cleared when it changes; a ticked selection is kept.
   */
  resultsKey?: string
  /** Fetch all contacts matching current filters (for "select all results") */
  fetchAllContacts?: () => Promise<Contact[]>
  /** Send bulk SMS - returns the result plus any non-blocking warnings */
  sendBulkSms: (
    recipients: { contactCode: string; phoneNumber: string }[],
    message: string,
    sendAt?: string,
    templateId?: string
  ) => Promise<{
    content: { totalSent: number; totalInvalid: number; scheduledFor?: string }
    warnings?: string[]
  }>
  /** Send bulk email - returns the result plus any non-blocking warnings */
  sendBulkEmail: (
    recipients: { contactCode: string; emailAddress: string }[],
    subject: string,
    body: string,
    sendAt?: string
  ) => Promise<{
    content: { totalSent: number; totalInvalid: number; scheduledFor?: string }
    warnings?: string[]
  }>
}

export interface SelectedItem {
  id: string
  label: string
  contacts: Contact[]
}

export interface UseBulkMessagingReturn {
  // Selection state
  selectedIds: string[]
  /** Selected items in tick order, including those from other pages/searches */
  selectedItems: SelectedItem[]
  allResultsSelected: boolean
  selectedCount: number

  // Selection actions
  toggleSelection: (id: string) => void
  /** Select every item between the last clicked item and `id` (shift-click) */
  selectRange: (id: string) => void
  toggleSelectAll: () => void
  /** Select every result, also when some items are already ticked */
  selectAllResults: () => void
  clearSelection: () => void
  isSelected: (id: string) => boolean
  removeFromSelection: (id: string) => void

  // Modal state
  showSmsModal: boolean
  showEmailModal: boolean
  setShowSmsModal: (open: boolean) => void
  setShowEmailModal: (open: boolean) => void

  // Recipients for modals
  smsRecipients: SmsRecipient[]
  emailRecipients: EmailRecipient[]

  // Handlers
  handleOpenSmsModal: () => Promise<void>
  handleOpenEmailModal: () => Promise<void>
  handleSendSms: (
    message: string,
    recipients: SmsRecipient[],
    sendAt?: string,
    templateId?: string
  ) => Promise<void>
  handleSendEmail: (
    subject: string,
    body: string,
    recipients: EmailRecipient[],
    sendAt?: string
  ) => Promise<void>

  // Loading state
  isLoadingContacts: boolean
}

export function useBulkMessaging<TItem>({
  items,
  totalCount,
  getItemId,
  getContacts,
  getItemLabel,
  resultsKey,
  fetchAllContacts,
  sendBulkSms,
  sendBulkEmail,
}: UseBulkMessagingOptions<TItem>): UseBulkMessagingReturn {
  const { toast } = useToast()

  // Selected item ids, each with the label and contacts it had when it was
  // selected. They are captured at selection time because `items` only holds
  // the current page: a selection made on another page or search keeps them.
  const [selection, setSelection] = useState<
    ReadonlyMap<string, SelectionEntry>
  >(() => new Map())
  const [allResultsSelected, setAllResultsSelected] = useState(false)
  // "All results" only describes one search, so it ends when the search
  // changes. Adjusting state during render avoids a frame with stale rows.
  const [previousResultsKey, setPreviousResultsKey] = useState(resultsKey)
  if (resultsKey !== previousResultsKey) {
    setPreviousResultsKey(resultsKey)
    if (allResultsSelected) {
      setAllResultsSelected(false)
      setSelection(new Map())
    }
  }
  // Anchor for shift-click range selection: the last individually clicked item
  const lastClickedIdRef = useRef<string | null>(null)

  // Modal state
  const [showSmsModal, setShowSmsModal] = useState(false)
  const [showEmailModal, setShowEmailModal] = useState(false)
  const [isLoadingContacts, setIsLoadingContacts] = useState(false)

  // Fetched contacts when "all results" is selected
  const [fetchedSmsRecipients, setFetchedSmsRecipients] = useState<
    SmsRecipient[] | null
  >(null)
  const [fetchedEmailRecipients, setFetchedEmailRecipients] = useState<
    EmailRecipient[] | null
  >(null)

  const selectedIds = useMemo(() => Array.from(selection.keys()), [selection])

  // Computed selection count
  const selectedCount = allResultsSelected ? totalCount : selection.size

  const entryOf = useCallback(
    (item: TItem): SelectionEntry => ({
      label: getItemLabel ? getItemLabel(item) : getItemId(item),
      contacts: getContacts(item),
    }),
    [getItemLabel, getItemId, getContacts]
  )

  const entryOnPage = useCallback(
    (id: string): SelectionEntry => {
      const item = items.find((candidate) => getItemId(candidate) === id)
      return item ? entryOf(item) : { label: id, contacts: [] }
    },
    [items, getItemId, entryOf]
  )

  // The selection to edit: in "all results" mode only the rows on the current
  // page are known, so changes start from those.
  const baseSelection = useCallback(
    (prev: ReadonlyMap<string, SelectionEntry>) =>
      allResultsSelected
        ? new Map(items.map((item) => [getItemId(item), entryOf(item)]))
        : new Map(prev),
    [allResultsSelected, items, getItemId, entryOf]
  )

  // Toggle single item selection
  const toggleSelection = useCallback(
    (id: string) => {
      lastClickedIdRef.current = id
      const entry = entryOnPage(id)
      setAllResultsSelected(false)
      setSelection((prev) => {
        const next = baseSelection(prev)
        if (next.has(id)) next.delete(id)
        else next.set(id, entry)
        return next
      })
    },
    [entryOnPage, baseSelection]
  )

  // Select the range between the last clicked item and `id` on the current
  // page. Always selects (never deselects), like shift-click in Gmail/Finder.
  const selectRange = useCallback(
    (id: string) => {
      const range = getIdRange(
        items.map(getItemId),
        lastClickedIdRef.current,
        id
      )
      lastClickedIdRef.current = id
      setAllResultsSelected(false)
      const added = range.map((rangeId): [string, SelectionEntry] => [
        rangeId,
        entryOnPage(rangeId),
      ])
      setSelection((prev) => {
        const next = baseSelection(prev)
        added.forEach(([rangeId, entry]) => {
          if (!next.has(rangeId)) next.set(rangeId, entry)
        })
        return next
      })
    },
    [items, getItemId, entryOnPage, baseSelection]
  )

  // Remove one item from the selection (from the selection list)
  const removeFromSelection = useCallback(
    (id: string) => {
      if (lastClickedIdRef.current === id) lastClickedIdRef.current = null
      setAllResultsSelected(false)
      setSelection((prev) => {
        const next = baseSelection(prev)
        next.delete(id)
        return next
      })
    },
    [baseSelection]
  )

  // Toggle select all (selects ALL results, not just current page)
  const toggleSelectAll = useCallback(() => {
    lastClickedIdRef.current = null
    if (allResultsSelected || selection.size > 0) {
      setSelection(new Map())
      setAllResultsSelected(false)
    } else {
      setAllResultsSelected(true)
      setSelection(
        new Map(items.map((item) => [getItemId(item), entryOf(item)]))
      )
    }
  }, [allResultsSelected, selection.size, items, getItemId, entryOf])

  const selectAllResults = useCallback(() => {
    lastClickedIdRef.current = null
    setAllResultsSelected(true)
    setSelection(new Map(items.map((item) => [getItemId(item), entryOf(item)])))
  }, [items, getItemId, entryOf])

  // Clear all selection
  const clearSelection = useCallback(() => {
    lastClickedIdRef.current = null
    setSelection(new Map())
    setAllResultsSelected(false)
  }, [])

  const selectedItems = useMemo(
    () =>
      Array.from(selection, ([id, entry]) => ({
        id,
        label: entry.label,
        contacts: entry.contacts,
      })),
    [selection]
  )

  // Check if item is selected
  const isSelected = useCallback(
    (id: string) => allResultsSelected || selection.has(id),
    [allResultsSelected, selection]
  )

  // Derive SMS recipients from the selected items on every page
  const smsRecipientsFromSelection: SmsRecipient[] = useMemo(
    () =>
      uniqueContacts(selection).map((contact) => ({
        id: contact.contactCode,
        name: contact.name,
        phone: contact.phone,
      })),
    [selection]
  )

  // Derive email recipients from the selected items on every page
  const emailRecipientsFromSelection: EmailRecipient[] = useMemo(
    () =>
      uniqueContacts(selection).map((contact) => ({
        id: contact.contactCode,
        name: contact.name,
        email: contact.email,
      })),
    [selection]
  )

  // Use fetched recipients if available, otherwise use selection-derived ones
  const smsRecipients = fetchedSmsRecipients ?? smsRecipientsFromSelection
  const emailRecipients = fetchedEmailRecipients ?? emailRecipientsFromSelection

  // Open SMS modal - fetch all contacts if "all results" selected
  const handleOpenSmsModal = useCallback(async () => {
    if (allResultsSelected && fetchAllContacts) {
      setIsLoadingContacts(true)
      try {
        const contacts = await fetchAllContacts()
        const recipients: SmsRecipient[] = contacts.map((c) => ({
          id: c.contactCode,
          name: c.name,
          phone: c.phone,
        }))
        setFetchedSmsRecipients(recipients)
        setShowSmsModal(true)
      } catch (error) {
        toast({
          title: 'Kunde inte hämta kontakter',
          description:
            error instanceof Error ? error.message : 'Ett fel uppstod',
          variant: 'destructive',
        })
      } finally {
        setIsLoadingContacts(false)
      }
    } else {
      setFetchedSmsRecipients(null)
      setShowSmsModal(true)
    }
  }, [allResultsSelected, fetchAllContacts, toast])

  // Open Email modal - fetch all contacts if "all results" selected
  const handleOpenEmailModal = useCallback(async () => {
    if (allResultsSelected && fetchAllContacts) {
      setIsLoadingContacts(true)
      try {
        const contacts = await fetchAllContacts()
        const recipients: EmailRecipient[] = contacts.map((c) => ({
          id: c.contactCode,
          name: c.name,
          email: c.email,
        }))
        setFetchedEmailRecipients(recipients)
        setShowEmailModal(true)
      } catch (error) {
        toast({
          title: 'Kunde inte hämta kontakter',
          description:
            error instanceof Error ? error.message : 'Ett fel uppstod',
          variant: 'destructive',
        })
      } finally {
        setIsLoadingContacts(false)
      }
    } else {
      setFetchedEmailRecipients(null)
      setShowEmailModal(true)
    }
  }, [allResultsSelected, fetchAllContacts, toast])

  // Handle modal close - clear fetched recipients
  const handleSetShowSmsModal = useCallback((open: boolean) => {
    setShowSmsModal(open)
    if (!open) setFetchedSmsRecipients(null)
  }, [])

  const handleSetShowEmailModal = useCallback((open: boolean) => {
    setShowEmailModal(open)
    if (!open) setFetchedEmailRecipients(null)
  }, [])

  // Send SMS handler
  const handleSendSms = useCallback(
    async (
      message: string,
      validRecipients: SmsRecipient[],
      sendAt?: string,
      templateId?: string
    ) => {
      try {
        const recipients = validRecipients
          .filter(
            (r): r is SmsRecipient & { phone: string } => r.phone !== null
          )
          .map((r) => ({ contactCode: r.id, phoneNumber: r.phone }))

        const result = await sendBulkSms(
          recipients,
          message,
          sendAt,
          templateId
        )

        // Key on the server's outcome, not the request: a sendAt within the
        // grace window is sent immediately (no scheduledFor in the response).
        const scheduledFor = result.content.scheduledFor
        toast({
          title: scheduledFor ? 'SMS schemalagt' : 'SMS skickat',
          description: `${
            scheduledFor
              ? `Skickas ${formatScheduleTimestamp(scheduledFor)} till`
              : 'Skickades till'
          } ${result.content.totalSent} mottagare${
            result.content.totalInvalid > 0
              ? `. ${result.content.totalInvalid} ogiltiga nummer.`
              : ''
          }`,
        })

        // Non-blocking: the SMS was sent, but something like communication-log
        // writing failed. Surface it without blocking the success flow.
        if (result.warnings?.length) {
          toast({
            title: 'SMS:et skickades, men en åtgärd misslyckades',
            description: result.warnings.join(' '),
            variant: 'destructive',
          })
        }

        clearSelection()
        setShowSmsModal(false)
      } catch (error) {
        const errorMessage = extractErrorMessage(error)
        toast({
          title: 'Kunde inte skicka SMS',
          description: errorMessage,
          variant: 'destructive',
        })
      }
    },
    [sendBulkSms, toast, clearSelection]
  )

  // Send Email handler
  const handleSendEmail = useCallback(
    async (
      subject: string,
      body: string,
      validRecipients: EmailRecipient[],
      sendAt?: string
    ) => {
      try {
        const recipients = validRecipients
          .filter(
            (r): r is EmailRecipient & { email: string } => r.email !== null
          )
          .map((r) => ({ contactCode: r.id, emailAddress: r.email }))

        const result = await sendBulkEmail(recipients, subject, body, sendAt)

        // Key on the server's outcome, not the request: a sendAt within the
        // grace window is sent immediately (no scheduledFor in the response).
        const scheduledFor = result.content.scheduledFor
        toast({
          title: scheduledFor ? 'E-post schemalagd' : 'E-post skickat',
          description: `${
            scheduledFor
              ? `Skickas ${formatScheduleTimestamp(scheduledFor)} till`
              : 'Skickade till'
          } ${result.content.totalSent} mottagare${
            result.content.totalInvalid > 0
              ? `. ${result.content.totalInvalid} ogiltiga e-postadresser.`
              : ''
          }`,
        })

        // Non-blocking: the email was sent, but something like communication-log
        // writing failed. Surface it without blocking the success flow.
        if (result.warnings?.length) {
          toast({
            title: 'E-posten skickades, men en åtgärd misslyckades',
            description: result.warnings.join(' '),
            variant: 'destructive',
          })
        }

        clearSelection()
        setShowEmailModal(false)
      } catch (error) {
        const errorMessage = extractErrorMessage(error)
        toast({
          title: 'Kunde inte skicka e-post',
          description: errorMessage,
          variant: 'destructive',
        })
      }
    },
    [sendBulkEmail, toast, clearSelection]
  )

  return {
    // Selection state
    selectedIds,
    selectedItems,
    allResultsSelected,
    selectedCount,

    // Selection actions
    toggleSelection,
    selectRange,
    toggleSelectAll,
    selectAllResults,
    clearSelection,
    isSelected,
    removeFromSelection,

    // Modal state
    showSmsModal,
    showEmailModal,
    setShowSmsModal: handleSetShowSmsModal,
    setShowEmailModal: handleSetShowEmailModal,

    // Recipients
    smsRecipients,
    emailRecipients,

    // Handlers
    handleOpenSmsModal,
    handleOpenEmailModal,
    handleSendSms,
    handleSendEmail,

    // Loading state
    isLoadingContacts,
  }
}

/** The contacts of every selected item, first occurrence per contact code */
function uniqueContacts(
  selection: ReadonlyMap<string, SelectionEntry>
): Contact[] {
  const byCode = new Map<string, Contact>()
  selection.forEach(({ contacts }) => {
    contacts.forEach((contact) => {
      if (!byCode.has(contact.contactCode)) {
        byCode.set(contact.contactCode, contact)
      }
    })
  })
  return Array.from(byCode.values())
}

/** Extract error message from various error shapes */
function extractErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object') {
    const apiError = error as {
      message?: string
      reason?: string
      error?: string
    }
    // Core forwards the communication service's error code in `error`
    // (e.g. SEND_AT_TOO_FAR_AHEAD, TEMPLATE_NOT_FOUND); show its Swedish text.
    const code = apiError.error ?? apiError.reason
    const mapped = scheduleSendErrorText(code) ?? templateErrorText(code)
    if (mapped) return mapped
    if (apiError.message) return apiError.message
    if (apiError.reason) return apiError.reason
  }
  return 'Ett fel uppstod'
}
