# Synka Avtal från Xpand

_Del av [processöversikten](../DOCS_Sync_Overview.md), som beskriver det gemensamma: schema, sparad position, felkö, mejl och avbrott._

Ett fristående script (`core/src/scripts/sync-leases/index.ts`) speglar hyreskontrakt från Xpand till **Tenfast**.

Till skillnad från [kontaktsynken](../sync-contacts/DOCS_Sync_Contacts.md), som bara uppdaterar befintlig data, **skapar** den här synken avtal i Tenfast — med hyresgäst, hyresrader och kontrakts-PDF — och avslutar dem.

## Vilka händelser som plockas upp

Leasing-tjänsten (`GET /leases/sync`) läser `cmlog`-rader som börjar med `Hyreskontrakt ` och klassificerar varje rad utifrån vilket fält som ändrats:

| Ändring i Xpand                                                                               | Action      | Vad som händer i Tenfast                                                                                                          |
| --------------------------------------------------------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `Undertecknat` satt från tomt till ett datum                                                  | `create`    | Avtalet skapas, med hyresgäst, hyresrader och PDF                                                                                 |
| `Uppsagt datum` satt från tomt till ett datum                                                 | `terminate` | Avtalet sägs upp och uppsägnings-PDF:en bifogas                                                                                   |
| `Makulerat datum` satt från tomt till ett datum                                               | `void`      | Avtalet makuleras                                                                                                                 |
| `Sista debiteringsdatum` ändrat från ett datum till ett annat, på uppsagt eller upphört avtal | `terminate` | Avtalet sägs upp om det saknar hanterad uppsägning, annars jämförs bara slutdatumet, se [terminate](#terminate--avtalet-sägs-upp) |

- Bara `Bostadskontrakt`, `Lokalkontrakt`, `Garagekontrakt` och `Kooperativ hyresrätt` tas med. En ändring enligt tabellen på en annan kontraktstyp hoppas över och loggas på info-nivå (`contract type is not synced, skipping`). Rader som saknar kontraktsnummer, kontaktkod eller någon av ändringarna ovan hoppas över utan loggning.
- Kontraktsnummer och kontaktkod läses ur radens första rad. Hyresobjektets kod är kontraktsnumret utan sista `/`-delen.
- Ett preliminärt uppsagt kontrakt triggar ingenting — bara när `Uppsagt datum` sätts.
- Ett ändrat `Sista debiteringsdatum` räknas bara när radens rubrik slutar på `(Uppsagt)` eller `(Upphört)`. På ett gällande avtal triggar det ingenting.
- `Undertecknat` på ett avtal vars rubrik slutar på `(Makulerat)` triggar ingenting. Det händer när hyresgästen skriver under efter att avtalet makulerats. Raden loggas på info-nivå.

**Makulerade avtal byter nummer i Xpand** (`…/10` → `…/10M`), medan Tenfast känner avtalet under det gamla. Det gamla numret läses ur raden `Värdet i fältet 'Kontraktsnummer' ändrat från … till …` i samma logg-post; saknas den loggas makuleringen som varning och hoppas över.

**Händelser slås inte ihop.** Varje händelse spelas upp i ordning, så ett avtal som både tecknats och sagts upp sedan förra körningen hamnar rätt i Tenfast — se [Ordning per avtal](#ordning-per-avtal).

## Vilka objekt som är i scope

Innan något skickas till Tenfast hämtar Core hyresobjektets typ från Xpand via Property Management, för alla tre actions:

- **Lägenhet** — synkas.
- **Lokal** vars lokaltyp är **Förråd** — synkas.
- Allt annat, bland annat **Bilplats** och övriga lokaler — hoppas över. Raden loggas (`rental object type not in scope, skipping`) och räknas som lyckad.

Det är objektet som avgör, inte kontraktstypen. Garagekontrakt, och kooperativ hyresrätt på en bilplats, plockas alltså upp ur loggen men faller bort här. Bilplatser hanteras direkt i Tenfast — se [Uppsägning av Avtal](../../processes/leasetermination/DOCS_Overview.md).

Går objektinformationen inte att hämta räknas raden som ett **fel** och hamnar i felkön — till skillnad från "utanför scope". Det gäller även Xpands fjärde sort, Övrigt (`bahyr`), som Property Management svarar på med serverfel: raden köas och ges upp efter 30 dagar, fast objektet aldrig skulle till Tenfast. Om sådana objekt har kontrakt är inte kontrollerat.

## Fakturamottagare

Vid `create` är fakturamottagaren hyresgästens **annan fakturamottagare** om hen har en, annars hyresgästen själv. Mottagaren synkas till Xledger — **skapas** om kunden saknas — innan avtalet skapas i Tenfast. En annan fakturamottagare hämtas i sin helhet från Contacts, även om hen aldrig varit hyresgäst. En helt ny hyresgäst med skyddad identitet har inget avtal i Tenfast än och skapas därför som `redacted`, utan adress och e-post. Misslyckas synken avbryts hela avtalssynken och raden köas. Misslyckas i stället Tenfast-steget efteråt återställs en uppdaterad kund till sina gamla värden; en nyskapad kund får vara kvar (se [Steg och återställning](../DOCS_Sync_Overview.md#steg-och-återställning)). Avvisar Economy mottagaren (4xx) skapas avtalet inte förrän mottagaren rättats i Xpand; varje återförsök hämtar mottagaren på nytt.

God man och förvaltare läses men används inte av scriptet. De når Tenfast när hyresgästen importeras (se nedan), eftersom Tenfast då hämtar kontakten med relationer från ONECore.

## Vad som händer i Tenfast

### create — avtalet skapas

1. Avtalet läses i Xpand. Saknas det, eller saknar det startdatum, blir det fel (404 respektive 400) och raden köas.
2. Hittas ett makulerat (`voided`) avtal med samma kontraktsnummer i Tenfast skriver Leasing ingenting, oavsett startdatum, och svarar 409 `lease-number-taken` (se nedan). Finns ett annat avtal med samma kontraktsnummer redan i Tenfast, med samma startdatum (som svenska kalenderdagar), skapas inget nytt — steg 3–5 hoppas över och avtalet lämnas som det är, så det får inte heller hyresobjektets hyresfria period. Har det ett annat startdatum skriver Leasing ingenting och raden köas. Svaret beror på avtalets status i Tenfast:
   - **`terminated`, `archived` eller `terminationScheduled`:** numret är upptaget av ett äldre avtal. Leasing svarar 409 `lease-number-taken` (se nedan).
   - **Annan status, t.ex. `active` eller `upcoming`:** det kan vara samma avtal med flyttat startdatum. Leasing svarar 409 `lease-start-date-mismatch` med status och båda datumen. Felmejlet säger att avtalet inte ska döpas om, utan att man kontrollerar om det är samma avtal och i så fall rättar startdatumet i Tenfast. Nästa återförsök bekräftar ändringen. Ger kön upp efter 30 dagar säger mejlet att startdatumet rättas för hand.
3. Hyresgästen slås upp i Tenfast på kontaktkod. Saknas hen importeras hen från ONECore (`import-contact`).
4. Hyresobjektet slås upp i Tenfast. Saknas det blir det fel och raden köas.
5. Avtalet skapas som importerat och signerat (`method: "import"`, `signed: true`), med:
   - Xpands kontraktsnummer som `externalId` — nyckeln som `terminate` och `void` senare slår upp på,
   - startdatum från Xpand,
   - hyresrader kopierade från hyresobjektet i Tenfast, med radens `consolidationLabel` (summering på avin),
   - hyresobjektets hyresfria period (`rentFreePeriod`), när det har en — Tenfast läser perioden bara från avtalet, så utan den debiteras hyra även de dagarna,
   - avisering via Strålfors (`aviseringsTyp: "stralfors"`) — utan den sätter Tenfast "Aviseras ej",
   - månadsavisering, två veckor i förskott.

   Tenfast samaviserar avtalet automatiskt med hyresgästens andra avtal när hyresgästerna och aviseringsinställningarna matchar. Synken skickar inget om samavisering. Avtalet är redan signerat, så det kan bli huvudavtal direkt. Se [Samavisering](../../processes/invoicedistribution/DOCS_Co_Invoicing.md).

   Avvisar Tenfast avtalet (4xx) söker Leasing bland hyresobjektets avtal, oavsett status, efter kontraktsnumret:
   - **Numret finns:** Leasing svarar 409 `lease-number-taken` med det avtalets status.
   - **Numret finns inte, eller sökningen misslyckas:** Leasing svarar 409 `lease-rejected` med Tenfasts statuskod och felorsak, som syns i felmejlet.

   Ett serverfel (5xx), en timeout eller ett nätverksfel ger 500. I alla fallen köas raden och försöks igen. Vid `lease-number-taken` säger redan felmejlet vad som ska göras: be Tenfast döpa om det andra avtalet till samma `…M`-nummer som det har i Xpand, så skapar nästa återförsök avtalet. Ger kön upp efter 30 dagar säger mejlet att avtalet efter namnbytet skapas via Leasing (`POST /leases/sync`).

6. Det signerade kontraktet hämtas som PDF ur Xpands dokumentarkiv och laddas upp på avtalet, om avtalet inte redan har en fil i Tenfast. **Steget kan inte fälla synken**: saknas PDF:en eller misslyckas uppladdningen räknas avtalet som skapat och teamet får ett mejl om att bifoga den för hand, när alla steg för raden lyckats. Raden köas inte, eftersom en köad `create` håller tillbaka avtalets senare händelser.

### terminate — avtalet sägs upp

1. Avtalet läses i Xpand för att få sista debiteringsdatum. Saknas avtalet eller datumet blir det fel och raden köas.
2. Avtalet slås upp i Tenfast. Finns det inte räknas raden som lyckad — typiskt ett avtal som aldrig kom in i Tenfast. (Ligger avtalets `create` i kön kommer raden aldrig hit; se [Ordning per avtal](#ordning-per-avtal).)
3. Avtalet sägs upp med sista debiteringsdatum som slutdatum, `reason: "Synced from xpand"`, utan avisering till hyresgästen och markerat som redan hanterat. Har avtalet redan en hanterad uppsägning i Tenfast hoppas anropet över — det händer när raden försöks igen för att PDF:en fattades.
4. Uppsägningen hoppas över i tre fall: avtalet har redan en hanterad uppsägning (steg 3), Tenfast svarar `Avtalet kan inte sägas upp` (redan uppsagt), eller `Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.` (tar ändå slut inom uppsägningstiden, kan komma redan första gången). Då jämförs avtalets slutdatum i Tenfast med sista debiteringsdatum i Xpand, som svenska kalenderdagar:
   - **Samma datum:** raden räknas som lyckad. Vid "Ingen uppsägning krävs" görs inget PDF-steg.
   - **Olika datum, eller inget slutdatum i Tenfast:** Leasing svarar 409 `end-date-mismatch` med båda datumen, annars skulle Tenfast debitera till sitt eget slutdatum. Raden köas, och redan felmejlet visar datumen och ber teamet rätta slutdatumet i Tenfast för hand — Tenfasts API kan inte flytta det på ett signerat avtal. Stämmer datumen vid nästa återförsök räknas raden som lyckad.
5. Uppsägningshandlingen bifogas. Det görs både efter en lyckad uppsägning och när avtalet redan var uppsagt:
   - Har avtalet redan en uppsägningsfil i Tenfast händer inget mer.
   - Annars hämtas den senaste uppsägnings-PDF:en ur Xpands dokumentarkiv och laddas upp.
   - Saknar Xpand PDF:en räknas raden som lyckad och teamet får ett mejl om att bifoga den för hand, när alla steg för raden lyckats.
   - **Misslyckas kontrollen, uppslaget eller uppladdningen fälls raden.** Den köas och försöks igen; vid återförsöket görs bara PDF-steget (se steg 3). Ger kön upp efter 30 dagar säger mejlet att avtalet redan är uppsagt och att bara PDF:en saknas.

### void — avtalet makuleras

1. Avtalet slås upp i Tenfast på det ursprungliga kontraktsnumret. Finns det inte räknas raden som lyckad.
2. Avtalet makuleras med `reason: "Synced from xpand"`.
3. Varje annat svar än OK är ett fel. Till skillnad från uppsägning finns inget undantag för ett avtal som redan är avslutat.

## Ordning per avtal

Händelser för samma avtal synkas i den ordning de hände. Ligger en händelse för ett avtal i felkön läggs varje senare händelse för samma avtal i kön bakom den, utan försök och utan mejl. Den försöks först när händelsen före den har synkats eller strukits.

- En `create` som misslyckas håller alltså tillbaka avtalets `terminate` och `void`, så Tenfast aldrig får en uppsägning innan avtalet finns.
- **En makulering ersätter en köad uppsägning** av samma avtal: uppsägningen stryks ur kön med mejlet "ersatt av en senare ändring", i stället för att försökas mot ett makulerat avtal. Samma sak gäller varje nyare uppsägning eller makulering mot en köad uppsägning eller makulering. En köad `create` ersätts aldrig.
- Ges den första händelsen upp efter 30 dagar stryks även händelserna bakom den, och ger upp-mejlet listar dem. Avtalet får då rättas för hand i Tenfast.
- Avvägningen är medveten: en händelse som fortsätter att misslyckas håller tillbaka alla senare händelser för samma avtal i upp till 30 dagar.

## Om samma händelse körs igen

En händelse kan köras om — från felkön, eller efter att PVC:n tömts. (En rad som läses om i fönstret efter en krasch körs inte igen; se [Sparad position](../DOCS_Sync_Overview.md#sparad-position).) Utfallet skiljer sig per action:

| Action                                                                 | Vid omkörning                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `create`                                                               | Inget dubbelavtal skapas, och den signerade PDF:en laddas inte upp igen om avtalet redan har en fil. Är avtalet med numret i Tenfast makulerat misslyckas raden med `lease-number-taken`. Har det ett annat startdatum än Xpand, för att numret återanvänts eller startdatumet ändrats, misslyckas raden med `lease-number-taken` eller `lease-start-date-mismatch`, beroende på avtalets status.                            |
| `terminate`                                                            | Ofarligt. Har avtalet redan en hanterad uppsägning med samma slutdatum hoppas själva uppsägningen över, och uppsägnings-PDF:en laddas inte upp igen om den redan finns. Saknades PDF:en försöks den nu igen.                                                                                                                                                                                                                 |
| `void`                                                                 | **Kan misslyckas.** Det finns inget skydd mot en andra makulering: varje svar från Tenfast utom OK är ett fel. Avvisar Tenfast den köas raden och försöks igen i 30 dagar innan den ges upp. Hur Tenfast faktiskt svarar på en andra makulering är inte verifierat.                                                                                                                                                          |
| `create` eller `terminate` för ett avtal som **makulerats sedan dess** | **Misslyckas i 30 dagar.** Avtalet heter nu `…/10M` i Xpand, men tecknande och uppsägning slår upp `…/10`, så Leasing svarar 404. Ger-upp-mejlet råder att göra ändringen i Tenfast för hand — **gör inte det**, avtalet är makulerat. Har Xpand återanvänt numret (`…/09M2`) kan uppslaget träffa ett nyare avtal. Händer vid första körningen, efter en tömd PVC, eller när ett köat tecknande försöks efter makuleringen. |

## Ta igen kooperativ hyresrätt

`Kooperativ hyresrätt` saknades i synken från början, så sådana avtal hoppades över. Synken läser inte om gamla rader, så de hämtas med ett engångsscript (`core/src/scripts/backfill-cooperative-leases/index.ts`):

```
npm run script:backfill-cooperative-leases                               # torrkörning, skriver ingenting
npm run script:backfill-cooperative-leases -- --apply                    # skriver
npm run script:backfill-cooperative-leases -- --since=2026-12-01         # annat startdatum
```

- Tar med avtal som **undertecknats** i Xpand från och med `--since`, som standard 2026-11-10. Samma steg som i synken: objekttyp, Xledger, Tenfast och PDF. Har avtalet sagts upp sedan dess spelas även uppsägningen upp.
- Torrkörningen listar **kandidater**: den frågar inte Tenfast, så även avtal som redan finns där kommer med. Kontrollera att ett avtal du vet saknas finns i listan innan du kör med `--apply`.
- Avtal som både undertecknats och makulerats sedan dess hoppas över. Har numret sedan återanvänts tas bara det nya avtalet med.
- Avtal som undertecknats tidigare men sagts upp eller makulerats efter `--since` ändras **inte**, inte heller om samma nummer sedan undertecknats på nytt. De loggas som varning (`check them in Tenfast by hand`), eftersom synken missat även de händelserna.
- Ett avtal som misslyckas loggas och scriptet fortsätter med nästa. Det finns ingen felkö. Kör scriptet igen, avtal som redan finns i Tenfast skapas inte på nytt.
- Deploya Core och Leasing först. Saknar Leasing filtret på kontraktstyp avbryts scriptet innan något skrivs. Pausa CronJobbet `sync-leases` medan scriptet kör med `--apply`, så att de inte skapar samma avtal samtidigt.

## Flödesdiagram

Processens beslutslogik för en händelse. Kö och sparad position finns i [processöversiktens flödesdiagram](../DOCS_Sync_Overview.md#gemensamt-flödesdiagram).

```mermaid
flowchart LR
A[Start: Lease Event<br/>from cmlog] --> B(Get Rental Object<br/>Type from Xpand)
B --> Bq{Found?}
Bq --> |No| Q[Queue for Retry,<br/>Send Failure Mail]
Bq --> |Yes| C{Residence or<br/>Storage?}
C --> |No| S[Skip — Out of Scope,<br/>Counted as Synced]
C --> |Yes| D{Action}
D --> |create| E(Get Tenant with<br/>Relations)
E --> F(Create or Update Invoice<br/>Receiver in Xledger)
F --> Fq{OK?}
Fq --> |No| Q
Fq --> |Yes| G(Create Lease in Tenfast<br/>unless it Exists,<br/>Attach Signed PDF)
G --> Gq{Failed after<br/>Customer Updated?}
Gq --> |Yes| Ux[Undo Customer<br/>in Xledger]
Ux --> Q
D --> |terminate| H(Terminate Lease in Tenfast,<br/>Attach Termination PDF)
D --> |void| I(Void Lease in Tenfast)
Gq --> |No| R{Synced?}
H --> R
I --> R
R --> |No| Q
R --> |Yes| N[Count as Synced]
Q --> Z[End]
S --> Z
N --> Z
```

## Sekvensdiagram

Vilka tjänster som anropas, i vilken ordning. Kön går igenom samma kedja och är utelämnad.

```mermaid
sequenceDiagram
    participant CronJob as CronJob sync-leases<br/>(mimer-onecore-operations)
    participant Core as Core (script)
    participant PVC as PVC /data
    participant Leasing as Leasing
    participant Xpand as Xpand
    participant PropMgmt as Property Management
    participant Contacts as Contacts
    participant Economy as Economy
    participant Xledger as Xledger
    participant Tenfast as Tenfast
    participant Communication as Communication

    CronJob ->> Core: Run (npm run script:sync-leases)
    Core ->> PVC: Read last-timestamp-leases.txt
    PVC -->> Core: Saved position (or none — replay everything)

    Core ->> Leasing: GET /leases/sync?since={position}
    Leasing ->> Xpand: cmlog rows starting "Hyreskontrakt "
    Xpand -->> Leasing: Rows
    note over Leasing: Each row classified as create / terminate / void.<br/>No create when the header says (Makulerat).<br/>A changed last debit date gives terminate<br/>when the header says (Uppsagt) or (Upphört).<br/>Void uses the number from before the M suffix.<br/>Events are not collapsed.
    Leasing -->> Core: Lease events with timestamps

    break when the fetch fails
        Core-->CronJob: throw, run fails, position unchanged
    end

    loop For each lease event
        Core ->> PropMgmt: GET /rentalPropertyInfo/{rentalObjectId}
        PropMgmt ->> Xpand: Rental object type
        PropMgmt -->> Core: Lägenhet / Lokal (+ lokaltyp) / Bilplats

        alt Not a residence or storage
            note over Core: Out of scope — counted as synced
        else In scope
            opt Action is create
                Core ->> Contacts: GET /contacts/{contactCode}
                Contacts -->> Core: Contact with relations
                alt Has other invoice recipient
                    Core ->> Contacts: GET /contacts/{recipientCode}
                    Contacts -->> Core: Recipient with address
                    Core ->> Economy: POST /customers/{recipientCode}/sync?create=true
                else Tenant is the invoice receiver
                    Core ->> Economy: POST /customers/{contactCode}/sync?create=true
                end
                Economy ->> Xledger: Create or update customer
                Economy -->> Core: OK
            end

            Core ->> Leasing: POST /leases/sync<br/>{leaseId, action, contactCode on create}

            alt create
                Leasing ->> Xpand: Lease (start date)
                Leasing ->> Tenfast: Lease by externalId
                alt Number held by a voided lease, or by an ended or ending one with another start date
                    Leasing -->> Core: 409 lease-number-taken
                else Number held by another lease with another start date
                    Leasing -->> Core: 409 lease-start-date-mismatch
                else Lease not in Tenfast
                    Leasing ->> Tenfast: Tenant by contact code
                    opt Tenant missing
                        Leasing ->> Tenfast: Import contact from ONECore
                    end
                    Leasing ->> Tenfast: Rental object by code
                    Leasing ->> Tenfast: Create lease (import, signed)
                    opt Tenfast refuses (4xx)
                        Leasing ->> Tenfast: Search the rental object's leases
                        Leasing -->> Core: 409 lease-number-taken or lease-rejected
                    end
                end
                opt Lease created or found, and has no file yet
                    Leasing ->> Xpand: Signed contract PDF
                    opt PDF found
                        Leasing ->> Tenfast: Upload file
                    end
                end
            else terminate
                Leasing ->> Xpand: Lease (last debit date)
                Leasing ->> Tenfast: Lease by externalId
                opt No handled termination yet
                    Leasing ->> Tenfast: Terminate ("Synced from xpand")
                    Tenfast -->> Leasing: Terminated, already handled, or not required
                end
                opt Skipped
                    note over Leasing: End date in Tenfast must equal<br/>Xpand's last debit date, else 409<br/>end-date-mismatch
                end
                Leasing ->> Tenfast: Has termination file?
                opt No file yet
                    Leasing ->> Xpand: Termination PDF
                    Leasing ->> Tenfast: Upload termination file
                end
            else void
                Leasing ->> Tenfast: Lease by externalId
                Leasing ->> Tenfast: Void ("Synced from xpand")
            end

            Leasing -->> Core: created / terminated / voided / skipped

            opt Tenfast failed after the recipient was updated
                Core ->> Economy: POST /customers/{code}/sync (previous values)
                Economy ->> Xledger: Write previous values back
            end
        end

        opt Any step failed
            Core ->> PVC: Append to failed-rows.jsonl
            Core ->> Communication: Failure mail
        end

        Core ->> PVC: Save position after the row
    end

    Core -->> CronJob: Done
```

## Att känna till

- **Senare ändringar av avtalet följer inte med.** Synken reagerar bara på ändringarna ovan. Ändras t.ex. hyra eller hyresgäst i Xpand efter att avtalet skapats når det inte Tenfast. Ett ändrat sista debiteringsdatum på ett uppsagt eller upphört avtal plockas upp. Saknar avtalet en hanterad uppsägning i Tenfast sägs det upp med det nya datumet och uppsägnings-PDF:en bifogas. Annars jämförs bara slutdatumet: Tenfasts API kan inte flytta ett hanterat slutdatum, så skiljer det sig får teamet ett mejl om att rätta det för hand.
