import { useState, type ReactNode } from 'react'
import {
  ChevronDown,
  CircleAlert,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Send,
} from 'lucide-react'

import {
  LIST_GROUPS,
  describeChange,
  formatLogDate,
  listErrorMessage,
  listFilename,
  useDownloadList,
  useListLog,
  useListSettings,
  useMissingRecipients,
  useSaveListRecipient,
  useSendList,
  type ListCardDefinition,
} from '@/features/lists'

import { useToast } from '@/shared/hooks/useToast'
import { cn } from '@/shared/lib/utils'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/shared/ui/AlertDialog'
import { ViewLayout } from '@/shared/ui/layout'

// Colours from the Listor design: blue actions and headings, purple text
// buttons, amber for a missing recipient, light panels under each row.
// Lines are hairlines (0.5 px) in light greys, as in the design's lines C.
const BLUE_BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded border-[0.5px] border-[#00639b] bg-[#00639b] px-3 font-semibold text-white hover:bg-[#00527f] disabled:opacity-60'
const OUTLINE_BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded border-[0.5px] bg-white px-3 font-semibold disabled:opacity-60'
const TEXT_BUTTON = 'font-semibold hover:underline'
const PURPLE = 'text-[#8c1a7a]'
const MUTED = 'text-[#52606d]'
const AMBER = 'text-[#7a4a00]'
const FOCUS =
  'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#7cc0ec]'

type Panel = 'info' | 'log' | 'edit' | null

const isValidEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())

const rowsText = (count: number) => `${count} ${count === 1 ? 'rad' : 'rader'}`

function RowPanel({
  tone = 'grey',
  children,
}: {
  tone?: 'grey' | 'blue'
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'mx-6 mb-5 rounded px-5 py-4',
        tone === 'grey' ? 'bg-[#f4f6f8]' : 'bg-[#eaf3f9]'
      )}
    >
      {children}
    </div>
  )
}

// What the list holds. Static text from the list definitions.
function ListInfo({ list }: { list: ListCardDefinition }) {
  return (
    <RowPanel>
      <div className="flex flex-wrap gap-x-12 gap-y-4">
        {(
          [
            ['Ingår', list.includes],
            ['Ingår inte', list.excludes],
          ] as const
        ).map(([heading, items]) => (
          <div key={heading} className="min-w-[260px] flex-1">
            <h4 className="mb-1 text-sm font-semibold">{heading}</h4>
            <ul className="list-disc pl-5">
              {items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </RowPanel>
  )
}

// The list's change log. Mounted only while open, so it is fetched then.
function ListLog({ list }: { list: ListCardDefinition }) {
  const log = useListLog(list.id)

  return (
    <RowPanel>
      {log.isLoading ? (
        <p className={MUTED}>Hämtar händelselogg…</p>
      ) : log.isError ? (
        <p className="font-semibold text-[#a3201a]">
          Kunde inte hämta händelseloggen. Försök igen om en stund.
        </p>
      ) : !log.data?.length ? (
        <p className={MUTED}>Inga händelser än.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {log.data.map((entry) => {
            const change = describeChange(entry)
            return (
              <li key={`${entry.changedAt}-${entry.event}-${entry.recipient}`}>
                <div className="break-words">
                  <span className="font-semibold">{change.title}</span>
                  {' · '}
                  {change.detail}
                </div>
                <div className={cn('text-sm', MUTED)}>
                  {entry.changedBy ?? 'Okänd användare'},{' '}
                  {formatLogDate(entry.changedAt)}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </RowPanel>
  )
}

function ListRow({ list }: { list: ListCardDefinition }) {
  const { toast } = useToast()
  const [panel, setPanel] = useState<Panel>(null)
  const [draft, setDraft] = useState('')
  // The address error shows once the user has tried to save.
  const [draftError, setDraftError] = useState<string | null>(null)
  // The recipient shown in the send confirmation, fixed when it opens so a
  // refetch can't swap it while it is open. Null when closed.
  const [sendTo, setSendTo] = useState<string | null>(null)
  // A short note after a download, save or send, read out by screen readers.
  const [message, setMessage] = useState('')

  const settings = useListSettings(list.id)
  const saveRecipient = useSaveListRecipient(list.id)
  const send = useSendList(list.id)
  const download = useDownloadList(list)

  const recipient = settings.data?.recipient ?? null
  const inputId = `recipient-${list.id}`

  const open = (next: Panel) => {
    setMessage('')
    setPanel(next)
  }
  const toggle = (next: 'info' | 'log') => open(panel === next ? null : next)

  const startEditing = () => {
    setDraft(recipient ?? '')
    setDraftError(null)
    open('edit')
  }

  const startSending = () => {
    setMessage('')
    setSendTo(recipient)
  }

  const handleSave = () => {
    if (!isValidEmail(draft)) {
      setDraftError(
        'Skriv en giltig e-postadress, till exempel namn@foretag.se.'
      )
      return
    }
    saveRecipient.mutate(draft.trim(), {
      onSuccess: () => {
        setPanel(null)
        setMessage('Mottagaren är sparad')
      },
      onError: (error) =>
        toast({
          title: 'Kunde inte spara mottagaren',
          description: listErrorMessage(error),
          variant: 'destructive',
        }),
    })
  }

  // The address shown in the confirmation goes along, so core never mails
  // one that a colleague saved after it opened (409 recipient-changed).
  const handleSend = (confirmedRecipient: string) =>
    send.mutate(confirmedRecipient, {
      onSuccess: (sent) => {
        setSendTo(null)
        // The e-mail went out either way; say so if the log missed it.
        setMessage(
          sent.logged
            ? `Skickad till ${sent.recipient} · ${rowsText(sent.rowCount)}`
            : `Skickad till ${sent.recipient} · ${rowsText(sent.rowCount)}. Utskicket kunde inte sparas i händelseloggen.`
        )
      },
      onError: (error) => {
        setSendTo(null)
        toast({
          title: `Kunde inte skicka ${list.title}`,
          description: listErrorMessage(error),
          variant: 'destructive',
        })
      },
    })

  const handleDownload = () => {
    setMessage('')
    download.mutate(undefined, {
      onSuccess: ({ filename, rowCount }) =>
        setMessage(
          rowCount === null
            ? `Hämtad: ${filename}`
            : `Hämtad: ${rowsText(rowCount)} i ${filename}`
        ),
      onError: (error) =>
        toast({
          title: `Kunde inte hämta ${list.title}`,
          description: listErrorMessage(error),
          variant: 'destructive',
        }),
    })
  }

  return (
    <article className="overflow-hidden rounded border-[0.5px] border-[#b7c0c8] bg-white">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-6 pb-2.5 pt-5">
        <div className="min-w-0 flex-[1_1_300px]">
          <h3 className="text-lg font-semibold leading-snug">{list.name}</h3>
          <p className={cn('mt-0.5', MUTED)}>{list.summary}</p>
        </div>

        <div className="min-w-0 flex-[1_1_250px]">
          <div className={cn('text-[13px]', MUTED)}>Mottagare</div>
          {settings.isLoading ? (
            <div className={MUTED}>Hämtar…</div>
          ) : settings.isError ? (
            <div className="font-semibold text-[#a3201a]">
              Kunde inte hämta mottagaren
            </div>
          ) : recipient ? (
            <div className="flex flex-wrap items-baseline gap-x-3">
              <span className="break-all font-semibold">{recipient}</span>
              <button
                type="button"
                onClick={startEditing}
                aria-label={`Ändra mottagare för ${list.title}`}
                className={cn(TEXT_BUTTON, PURPLE, FOCUS)}
              >
                Ändra
              </button>
            </div>
          ) : (
            <div className={cn('font-semibold', AMBER)}>Ingen vald</div>
          )}
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleDownload}
            disabled={download.isPending}
            aria-label={`Ladda ner ${list.title}`}
            className={cn(
              OUTLINE_BUTTON,
              'border-[#8f9aa4] text-[#17212b] hover:bg-[#eef4f8]',
              FOCUS
            )}
          >
            {download.isPending ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin" />
            ) : (
              <Download className="h-[18px] w-[18px]" />
            )}
            Ladda ner
          </button>
          {recipient || settings.isLoading || settings.isError ? (
            <button
              type="button"
              onClick={startSending}
              disabled={!recipient || panel === 'edit'}
              aria-label={`Skicka ${list.title}`}
              className={cn(BLUE_BUTTON, 'min-w-40', FOCUS)}
            >
              <Send className="h-[18px] w-[18px]" />
              Skicka
            </button>
          ) : (
            <button
              type="button"
              onClick={startEditing}
              aria-label={`Välj mottagare för ${list.title}`}
              className={cn(
                OUTLINE_BUTTON,
                'min-w-40 border-[#00639b] text-[#00639b] hover:bg-[#eef4f8]',
                FOCUS
              )}
            >
              <Plus className="h-[18px] w-[18px]" />
              Välj mottagare
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 px-6 pb-2.5">
        {(
          [
            ['info', 'Vad ingår?'],
            ['log', 'Händelselogg'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => toggle(key)}
            aria-expanded={panel === key}
            className={cn(
              'flex min-h-11 items-center gap-1.5 text-sm',
              TEXT_BUTTON,
              PURPLE,
              FOCUS
            )}
          >
            {label}
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 transition-transform',
                panel === key && 'rotate-180'
              )}
            />
          </button>
        ))}
        <span role="status" className="text-sm font-semibold text-[#17663a]">
          {message}
        </span>
      </div>

      {panel === 'info' && <ListInfo list={list} />}
      {panel === 'log' && <ListLog list={list} />}

      {panel === 'edit' && (
        <RowPanel tone="blue">
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault()
              handleSave()
            }}
          >
            <label htmlFor={inputId} className="mb-1.5 block font-semibold">
              E-post till mottagaren
            </label>
            <div className="flex flex-wrap gap-2.5">
              <input
                id={inputId}
                type="email"
                autoComplete="email"
                placeholder="namn@foretag.se"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  setDraftError(null)
                }}
                aria-invalid={draftError !== null}
                aria-describedby={`${inputId}-error`}
                autoFocus
                className={cn(
                  'min-h-11 min-w-0 max-w-[420px] flex-[1_1_220px] rounded border-[0.5px] border-[#6b7a87] bg-white px-3 text-[#17212b]',
                  FOCUS
                )}
              />
              <button
                type="submit"
                disabled={saveRecipient.isPending}
                className={cn(BLUE_BUTTON, 'px-5', FOCUS)}
              >
                {saveRecipient.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Spara
              </button>
              <button
                type="button"
                onClick={() => setPanel(null)}
                className={cn('min-h-11 px-3', TEXT_BUTTON, FOCUS)}
              >
                Avbryt
              </button>
            </div>
            <div
              id={`${inputId}-error`}
              role="alert"
              className="font-semibold text-[#a3201a]"
            >
              {draftError}
            </div>
          </form>
        </RowPanel>
      )}

      <AlertDialog
        open={sendTo !== null}
        onOpenChange={(isOpen) => !isOpen && !send.isPending && setSendTo(null)}
      >
        <AlertDialogContent className="max-w-[520px] gap-5 rounded border-[0.5px] border-[#8f9aa4] p-6 text-[15px] text-[#17212b] sm:rounded">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[22px] font-bold leading-snug">
              Skicka listan?
            </AlertDialogTitle>
          </AlertDialogHeader>
          <div className="flex items-center gap-3.5 rounded border-[0.5px] border-[#b7c0c8] px-4 py-3.5">
            <FileSpreadsheet
              className="h-7 w-7 shrink-0 text-[#00639b]"
              strokeWidth={1.8}
            />
            <div className="min-w-0">
              <div className="font-semibold text-[#00639b]">{list.group}</div>
              <div className="break-words">{listFilename(list)}</div>
            </div>
          </div>
          <div>
            <div className={cn('text-[13px]', MUTED)}>Mottagare</div>
            <div className="break-all text-[17px] font-semibold">{sendTo}</div>
          </div>
          <AlertDialogDescription className={cn('text-[15px]', MUTED)}>
            Mejlet skickas direkt med listan som Excel-bilaga. Listan tas fram
            när du klickar på Skicka och kan inte dras tillbaka.
          </AlertDialogDescription>
          <AlertDialogFooter className="gap-2.5 sm:space-x-0">
            <AlertDialogCancel
              disabled={send.isPending}
              className={cn(
                OUTLINE_BUTTON,
                'mt-0 border-[#8f9aa4] px-5 text-[#17212b] hover:bg-[#eef4f8]',
                FOCUS
              )}
            >
              Avbryt
            </AlertDialogCancel>
            <button
              type="button"
              onClick={() => sendTo && handleSend(sendTo)}
              disabled={send.isPending}
              className={cn(BLUE_BUTTON, 'min-w-40', FOCUS)}
            >
              {send.isPending ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin" />
              ) : (
                <Send className="h-[18px] w-[18px]" />
              )}
              Skicka
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </article>
  )
}

export function ListsPage() {
  const missing = useMissingRecipients()

  return (
    <ViewLayout>
      <div className="mx-auto flex max-w-[1160px] flex-col gap-9 text-[15px] text-[#17212b]">
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div>
            <h1 className="text-[34px] font-bold leading-tight tracking-tight">
              Listor
            </h1>
            <p className={cn('mt-1.5 text-base', MUTED)}>
              Färdiga listor att hämta eller mejla
            </p>
          </div>
          {missing > 0 && (
            <p className={cn('flex items-center gap-2 font-semibold', AMBER)}>
              <CircleAlert className="h-[18px] w-[18px]" />
              {missing === 1
                ? '1 lista saknar mottagare'
                : `${missing} listor saknar mottagare`}
            </p>
          )}
        </header>

        {LIST_GROUPS.map(({ group, lists }) => (
          <section
            key={group}
            aria-label={group}
            className="flex flex-col gap-3"
          >
            <div className="flex items-baseline gap-3">
              <h2 className="text-xl font-bold text-[#00639b]">{group}</h2>
              <span className={cn('text-sm', MUTED)}>
                {lists.length === 1 ? '1 lista' : `${lists.length} listor`}
              </span>
            </div>
            {lists.map((list) => (
              <ListRow key={list.id} list={list} />
            ))}
          </section>
        ))}
      </div>
    </ViewLayout>
  )
}
