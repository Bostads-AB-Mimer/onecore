import { useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  History,
  Loader2,
  Mail,
  Pencil,
  Send,
} from 'lucide-react'

import {
  LIST_CARDS,
  describeChange,
  formatLogDate,
  listErrorMessage,
  listFilename,
  useDownloadList,
  useListLog,
  useListSettings,
  useSaveListRecipient,
  useSendList,
  type ListCardDefinition,
} from '@/features/lists'

import { useToast } from '@/shared/hooks/useToast'
import { formatChangedBy } from '@/shared/lib/formatChangedBy'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/AlertDialog'
import { Button } from '@/shared/ui/Button'
import { Card, CardContent } from '@/shared/ui/Card'
import { Input } from '@/shared/ui/Input'
import { Label } from '@/shared/ui/Label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/ui/Table'
import { ViewLayout } from '@/shared/ui/layout'

const isValidEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

// The list's change log. Mounted only while open, so it is fetched then.
function ListLog({ list }: { list: ListCardDefinition }) {
  const log = useListLog(list.id)

  if (log.isLoading)
    return <p className="text-sm text-muted-foreground">Hämtar händelselogg…</p>
  if (log.isError)
    return (
      <p className="text-sm text-destructive">
        Kunde inte hämta händelseloggen. Försök igen om en stund.
      </p>
    )
  if (!log.data?.length)
    return <p className="text-sm text-muted-foreground">Inga händelser ännu</p>

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-[22%]">Datum</TableHead>
          <TableHead>Händelse</TableHead>
          <TableHead className="w-[20%]">Användare</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {log.data.map((entry) => {
          const change = describeChange(entry)
          return (
            <TableRow
              key={`${entry.changedAt}-${entry.event}-${entry.recipient}`}
            >
              <TableCell className="whitespace-nowrap align-top text-muted-foreground">
                {formatLogDate(entry.changedAt)}
              </TableCell>
              <TableCell className="align-top">
                <div className="font-medium">{change.title}</div>
                <div className="text-muted-foreground">{change.detail}</div>
              </TableCell>
              <TableCell className="align-top">
                {entry.changedBy ?? '–'}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function ListCard({ list }: { list: ListCardDefinition }) {
  const { toast } = useToast()
  const [draft, setDraft] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  // The address error shows once the user has typed or tried to save, not
  // on an empty field that was just opened.
  const [showDraftError, setShowDraftError] = useState(false)
  // The recipient shown in the confirmation, fixed when it opens so a
  // refetch can't swap it while the dialog is open. Null when closed.
  const [confirming, setConfirming] = useState<string | null>(null)
  // The change log always starts hidden.
  const [showLog, setShowLog] = useState(false)

  const settings = useListSettings(list.id)
  const saveRecipient = useSaveListRecipient(list.id)
  const send = useSendList(list.id)
  const download = useDownloadList(list)

  const recipient = settings.data?.recipient ?? null
  const changedBy = settings.data
    ? formatChangedBy(settings.data.updatedBy, settings.data.updatedAt)
    : null
  const draftIsValid = isValidEmail(draft)

  const startEditing = () => {
    setDraft(recipient ?? '')
    setShowDraftError(false)
    setIsEditing(true)
  }

  const handleSave = () =>
    saveRecipient.mutate(draft.trim(), {
      onSuccess: () => setIsEditing(false),
      onError: (error) =>
        toast({
          title: 'Kunde inte spara mottagaren',
          description: listErrorMessage(error),
          variant: 'destructive',
        }),
    })

  // The address shown in the confirmation goes along, so core never mails
  // one that a colleague saved after the dialog opened (409 recipient-changed).
  const handleSend = (confirmedRecipient: string) =>
    send.mutate(confirmedRecipient, {
      onSuccess: (sent) => {
        setConfirming(null)
        toast({
          title: `${list.title} skickad till ${sent.recipient}`,
          // The e-mail went out either way; say so if the log missed it.
          description: sent.logged
            ? `${sent.rowCount} rader`
            : `${sent.rowCount} rader. Utskicket kunde inte sparas i händelseloggen.`,
        })
      },
      onError: (error) => {
        setConfirming(null)
        toast({
          title: `Kunde inte skicka ${list.title}`,
          description: listErrorMessage(error),
          variant: 'destructive',
        })
      },
    })

  const handleDownload = () =>
    download.mutate(undefined, {
      onSuccess: ({ filename, rowCount }) =>
        toast({
          title: `${list.title} hämtad`,
          description:
            rowCount === null ? filename : `${rowCount} rader i ${filename}`,
        }),
      onError: (error) =>
        toast({
          title: `Kunde inte hämta ${list.title}`,
          description: listErrorMessage(error),
          variant: 'destructive',
        }),
    })

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <FileSpreadsheet className="h-8 w-8 shrink-0 text-primary" />
          <div className="flex-1 space-y-1">
            <h2 className="text-lg font-semibold">{list.title}</h2>
            <p className="text-sm text-muted-foreground">{list.description}</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={handleDownload}
              disabled={download.isPending}
              className="gap-2"
            >
              {download.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Ladda ner
            </Button>
            <Button
              onClick={() => setConfirming(recipient)}
              disabled={isEditing || !recipient}
              className="gap-2"
            >
              <Send className="h-4 w-4" />
              Skicka
            </Button>
          </div>
        </div>

        <div className="border-t pt-4">
          {isEditing ? (
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-end"
              onSubmit={(event) => {
                event.preventDefault()
                setShowDraftError(true)
                if (draftIsValid) handleSave()
              }}
            >
              <div className="flex-1 space-y-1">
                <Label htmlFor={`recipient-${list.id}`}>E-post</Label>
                <Input
                  id={`recipient-${list.id}`}
                  type="email"
                  value={draft}
                  onChange={(event) => {
                    setDraft(event.target.value)
                    setShowDraftError(true)
                  }}
                  aria-invalid={showDraftError && !draftIsValid}
                  autoFocus
                />
                {showDraftError && !draftIsValid && (
                  <p className="text-sm text-destructive">
                    Ange en giltig e-postadress.
                  </p>
                )}
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={saveRecipient.isPending}>
                  Spara
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsEditing(false)}
                >
                  Avbryt
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-start gap-2 text-sm">
              <Mail className="mt-0.5 h-4 w-4 text-muted-foreground" />
              <div className="space-y-0.5">
                {settings.isLoading ? (
                  <span className="text-muted-foreground">
                    Hämtar mottagare…
                  </span>
                ) : settings.isError ? (
                  <span className="text-destructive">
                    Kunde inte hämta mottagaren. Försök igen om en stund.
                  </span>
                ) : recipient ? (
                  <>
                    <div>
                      <span className="text-muted-foreground">
                        Skickas till{' '}
                      </span>
                      <span className="font-medium">{recipient}</span>
                    </div>
                    {changedBy && (
                      <div className="text-muted-foreground">{changedBy}</div>
                    )}
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    Ingen mottagare vald – lägg till e-post
                  </span>
                )}
              </div>
              {!settings.isLoading && !settings.isError && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="ml-auto gap-1"
                  onClick={startEditing}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {recipient ? 'Ändra e-post' : 'Lägg till e-post'}
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 gap-1"
            aria-expanded={showLog}
            onClick={() => setShowLog((shown) => !shown)}
          >
            <History className="h-3.5 w-3.5" />
            {showLog ? 'Dölj händelselogg' : 'Visa händelselogg'}
            {showLog ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </Button>
          {showLog && <ListLog list={list} />}
        </div>
      </CardContent>

      <AlertDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && !send.isPending && setConfirming(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Skicka listan?</AlertDialogTitle>
          </AlertDialogHeader>
          <div className="flex items-center gap-3 rounded-lg border p-3">
            <FileSpreadsheet className="h-8 w-8 shrink-0 text-primary" />
            <div className="min-w-0 space-y-0.5">
              <div className="font-semibold">{list.title}</div>
              <div className="text-sm text-muted-foreground">
                {listFilename(list)}
              </div>
            </div>
          </div>
          <div className="flex items-baseline gap-3">
            <span className="w-10 shrink-0 text-sm text-muted-foreground">
              Till
            </span>
            <span className="break-all rounded-md bg-green-100 px-2 py-0.5 font-semibold text-green-800">
              {confirming}
            </span>
          </div>
          <AlertDialogDescription>
            Mejlet skickas direkt med listan som Excel-bilaga. Listan tas fram
            när du klickar på Skicka och kan inte dras tillbaka.
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={send.isPending}>
              Avbryt
            </AlertDialogCancel>
            <Button
              onClick={() => confirming && handleSend(confirming)}
              disabled={send.isPending}
              className="gap-2"
            >
              {send.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Skicka
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

export function ListsPage() {
  return (
    <ViewLayout className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Listor</h1>
        <p className="text-muted-foreground mt-1">
          Färdiga listor att hämta eller få mejlade
        </p>
      </div>

      <div className="space-y-3">
        {LIST_CARDS.map((list) => (
          <ListCard key={list.id} list={list} />
        ))}
      </div>
    </ViewLayout>
  )
}
