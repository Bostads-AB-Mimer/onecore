import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Filter,
  Inbox,
  Search,
} from 'lucide-react'

import {
  ChannelBadge,
  channelLabel,
  recipientStatusLabel,
  RecipientStatusBadge,
  useScheduleConfig,
} from '@/entities/dispatch'
import { useTenantCommunication } from '@/entities/tenant'

import type { CustomerMessage } from '@/services/api/core/communicationService'

import { useToast } from '@/shared/hooks/useToast'
import { formatTimestamp } from '@/shared/lib/formatters'
import { linkToWorkOrderInOdoo } from '@/shared/lib/odooUtils'
import {
  formatScheduleTimestamp,
  scheduleSendErrorText,
  validateScheduleDate,
} from '@/shared/lib/schedule'
import { Button } from '@/shared/ui/Button'
import { Card, CardContent } from '@/shared/ui/Card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/ui/Collapsible'
import { EmptyState } from '@/shared/ui/EmptyState'
import { Input } from '@/shared/ui/Input'
import { TabLayout } from '@/shared/ui/layout/TabLayout'
import { ScheduleDateTimePicker } from '@/shared/ui/ScheduleDateTimePicker'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/Select'

type Channel = CustomerMessage['dispatch']['channel']
type ChannelFilter = Channel | 'all'

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-1.5">
      <span className="text-muted-foreground whitespace-nowrap">{label}:</span>
      <span className="text-foreground break-words">{value}</span>
    </div>
  )
}

// Maps schedule-management error codes forwarded by core (409 'conflict',
// 404 'not-found', and upstream 400 codes) to user-facing Swedish.
const scheduleErrorMessage = (error: unknown): string => {
  const code =
    error && typeof error === 'object'
      ? (error as { error?: string }).error
      : undefined
  return scheduleSendErrorText(code) ?? 'Ett fel uppstod.'
}

interface MessageRowProps {
  message: CustomerMessage
  onCancelSchedule: (dispatchId: string) => Promise<void>
  onReschedule: (dispatchId: string, sendAt: string) => Promise<void>
  isCancelling: boolean
  isRescheduling: boolean
}

function MessageRow({
  message,
  onCancelSchedule,
  onReschedule,
  isCancelling,
  isRescheduling,
}: MessageRowProps) {
  const [isOpen, setIsOpen] = useState(false)
  const { dispatch, recipient } = message
  const workOrderCode = dispatch.workOrderCode
  // Mina sidor rows carry no subject; the ticket asks them to read
  // "meddelande Mina sidor" with the errand beside it (MIM-1957).
  const title =
    dispatch.subject ??
    (dispatch.channel === 'my-pages'
      ? 'Meddelande Mina sidor'
      : channelLabel(dispatch.channel))

  // Cancel/reschedule work for SMS and email alike now that our own worker
  // owns the schedule; the service rejects anything already claimed.
  const canManageSchedule =
    recipient.status === 'scheduled' &&
    new Date(dispatch.sendAt).getTime() > Date.now()

  // Rules from the service; the picker is hidden until they are loaded and
  // when scheduling is switched off (cancel still works then). A failed fetch
  // shows a hint instead, so it never reads as "scheduling off".
  const { data: scheduleConfig, isError: scheduleConfigError } =
    useScheduleConfig()
  const canReschedule = scheduleConfig?.enabled === true

  const [rescheduleAt, setRescheduleAt] = useState<Date | null>(
    () => new Date(dispatch.sendAt)
  )
  const [confirmCancel, setConfirmCancel] = useState(false)
  const rescheduleError = scheduleConfig
    ? validateScheduleDate(rescheduleAt, scheduleConfig)
    : null

  const handleRescheduleClick = async () => {
    if (rescheduleError || !rescheduleAt) return
    await onReschedule(dispatch.id, rescheduleAt.toISOString())
  }

  const handleCancelClick = async () => {
    // Two-click confirm: first click arms, second executes.
    if (!confirmCancel) {
      setConfirmCancel(true)
      return
    }
    setConfirmCancel(false)
    await onCancelSchedule(dispatch.id)
  }

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <Card className="transition-all duration-200 hover:shadow-sm">
        <CollapsibleTrigger asChild>
          <CardContent className="p-4 cursor-pointer">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <ChannelBadge channel={dispatch.channel} />
                  <h3 className="font-medium text-foreground">{title}</h3>
                  <RecipientStatusBadge
                    status={recipient.status}
                    channel={dispatch.channel}
                  />
                  {workOrderCode && (
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 gap-1 text-sm"
                      onClick={(e) => {
                        // The whole card is a CollapsibleTrigger; without this
                        // the click would also toggle the row open.
                        e.stopPropagation()
                        linkToWorkOrderInOdoo({
                          code: workOrderCode,
                        })
                      }}
                    >
                      ärende {workOrderCode}
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  )}
                </div>
                <p className="text-sm text-muted-foreground break-words line-clamp-2">
                  till {recipient.toAddress} — {dispatch.body}
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs sm:text-sm text-muted-foreground shrink-0">
                <Clock className="h-3 w-3 sm:h-4 sm:w-4" />
                <span>{formatTimestamp(dispatch.sendAt)}</span>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0">
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </CollapsibleTrigger>

        <CollapsibleContent>
          <CardContent className="pt-0 pb-4 px-4">
            <div className="pl-4 border-l-2 border-muted">
              <h4 className="text-sm font-medium text-muted-foreground mb-2">
                Detaljer
              </h4>
              <p className="text-sm text-foreground mb-3 whitespace-pre-wrap break-words">
                {dispatch.body}
              </p>
              <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-sm">
                <DetailRow label="Mottagare" value={recipient.toAddress} />
                <DetailRow
                  label="Status"
                  value={recipientStatusLabel(
                    recipient.status,
                    dispatch.channel
                  )}
                />
                <DetailRow
                  label="Kanal"
                  value={channelLabel(dispatch.channel)}
                />
                {dispatch.templateName && (
                  <DetailRow label="Mall" value={dispatch.templateName} />
                )}
                {dispatch.subject && (
                  <DetailRow label="Ämne" value={dispatch.subject} />
                )}
                {dispatch.triggeredByUser && (
                  <DetailRow
                    label="Skickat av"
                    value={dispatch.triggeredByUser}
                  />
                )}
                <DetailRow label="System" value={dispatch.provider} />
                {recipient.error && (
                  <DetailRow label="Fel" value={recipient.error} />
                )}
              </div>

              {canManageSchedule && (
                <div className="mt-4 pt-4 border-t space-y-2">
                  <h4 className="text-sm font-medium text-muted-foreground flex items-center gap-1.5">
                    <CalendarClock className="h-4 w-4" />
                    Hantera schemalagt utskick
                  </h4>
                  {dispatch.recipientCount > 1 && (
                    <div className="flex items-start gap-2 p-3 rounded-md bg-amber-50 border border-amber-200 text-amber-800">
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span className="text-sm">
                        Utskicket har {dispatch.recipientCount} mottagare —
                        avbokning och ombokning gäller alla mottagare, inte bara
                        denna kund.
                      </span>
                    </div>
                  )}
                  {scheduleConfigError && (
                    <p className="text-sm text-muted-foreground">
                      Kunde inte hämta regler för schemaläggning
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {canReschedule && scheduleConfig && (
                      <>
                        <ScheduleDateTimePicker
                          value={rescheduleAt}
                          onChange={setRescheduleAt}
                          config={scheduleConfig}
                          disabled={isRescheduling}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleRescheduleClick}
                          disabled={!!rescheduleError || isRescheduling}
                        >
                          {isRescheduling ? 'Bokar om...' : 'Boka om'}
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={handleCancelClick}
                      disabled={isCancelling}
                    >
                      <Ban className="h-4 w-4 mr-1" />
                      {isCancelling
                        ? 'Avbokar...'
                        : confirmCancel
                          ? 'Bekräfta avbokning'
                          : 'Avboka utskick'}
                    </Button>
                  </div>
                  {canReschedule && rescheduleError && (
                    <p className="text-sm text-destructive">
                      {rescheduleError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  )
}

interface TenantCommunicationTabContentProps {
  contactCode: string
}

export function TenantCommunicationTabContent({
  contactCode,
}: TenantCommunicationTabContentProps) {
  const {
    data,
    isLoading,
    error,
    cancelDispatch,
    cancellingDispatchId,
    rescheduleDispatch,
    reschedulingDispatchId,
  } = useTenantCommunication(contactCode)
  const { toast } = useToast()
  const [searchQuery, setSearchQuery] = useState('')
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all')

  const handleCancelSchedule = async (dispatchId: string) => {
    try {
      await cancelDispatch(dispatchId)
      toast({ title: 'Utskicket avbokades' })
    } catch (err) {
      toast({
        title: 'Kunde inte avboka utskicket',
        description: scheduleErrorMessage(err),
        variant: 'destructive',
      })
    }
  }

  const handleReschedule = async (dispatchId: string, sendAt: string) => {
    try {
      await rescheduleDispatch({ dispatchId, sendAt })
      toast({
        title: 'Utskicket ombokades',
        description: `Skickas ${formatScheduleTimestamp(sendAt)}`,
      })
    } catch (err) {
      toast({
        title: 'Kunde inte boka om utskicket',
        description: scheduleErrorMessage(err),
        variant: 'destructive',
      })
    }
  }

  const allMessages = useMemo(() => data ?? [], [data])

  const filteredMessages = useMemo(() => {
    const query = searchQuery.toLowerCase()
    return allMessages.filter(({ dispatch, recipient }) => {
      const matchesChannel =
        channelFilter === 'all' || dispatch.channel === channelFilter
      const matchesSearch =
        query === '' ||
        dispatch.subject?.toLowerCase().includes(query) ||
        dispatch.body.toLowerCase().includes(query) ||
        recipient.toAddress.toLowerCase().includes(query)
      return matchesChannel && matchesSearch
    })
  }, [allMessages, searchQuery, channelFilter])

  return (
    <TabLayout
      title="Kommunikationslogg"
      showCard={false}
      isLoading={isLoading}
      error={error as Error | null}
      errorMessage="Kunde inte ladda kommunikationsloggen"
    >
      <Card>
        <CardContent className="pt-6 space-y-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Sök i meddelanden..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Select
              value={channelFilter}
              onValueChange={(value) =>
                setChannelFilter(value as ChannelFilter)
              }
            >
              <SelectTrigger className="w-full sm:w-48">
                <Filter className="h-4 w-4 mr-2" />
                <SelectValue placeholder="Filtrera kanal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alla kanaler</SelectItem>
                <SelectItem value="sms">SMS</SelectItem>
                <SelectItem value="email">E-post</SelectItem>
                <SelectItem value="my-pages">Mina sidor</SelectItem>
                <SelectItem value="call">Samtal</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {allMessages.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Visar {filteredMessages.length} av {allMessages.length}{' '}
              meddelanden
            </p>
          )}
        </CardContent>
      </Card>

      {allMessages.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="Inga meddelanden"
          description="Inga meddelanden har skickats till denna kund ännu."
        />
      ) : filteredMessages.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-center">
            <p className="text-muted-foreground">
              Inga meddelanden matchar de valda filtren.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredMessages.map((message) => (
            <MessageRow
              key={message.recipient.id}
              message={message}
              onCancelSchedule={handleCancelSchedule}
              onReschedule={handleReschedule}
              isCancelling={cancellingDispatchId === message.dispatch.id}
              isRescheduling={reschedulingDispatchId === message.dispatch.id}
            />
          ))}
        </div>
      )}
    </TabLayout>
  )
}
