# Personalens hemförsäkringsverktyg

_Del av [processöversikten](./DOCS_Overview.md) för hemförsäkring._

Personal kan lista alla hemförsäkringsrader, exportera listan till Excel och avsluta eller ändra T.o.m. på en enskild rad. Allt går via core. Leasing äger raderna (Tenfast) och contacts äger persondata. Core lägger ihop dem och styr åtkomsten med två roller.

| Route i core                                               | Roll                   | Vad den gör                                             |
| ---------------------------------------------------------- | ---------------------- | ------------------------------------------------------- |
| `GET /leases/home-insurances`                              | `home-insurance:read`  | En sida av listan, med persondata från contacts         |
| `GET /leases/home-insurances/export`                       | `home-insurance:read`  | Hela urvalet som Excel, i LF-filens 18 kolumner         |
| `PATCH /leases/{leaseId}/home-insurance/rows/{rowId}`      | `home-insurance:write` | Avslutar eller tar bort raden, eller ändrar dess T.o.m. |
| `GET /leases/rent-rows`                                    | `home-insurance:read`  | Avtalsrader: alla hyresrader på kontrakten i Tenfast    |
| `GET /leases/rent-rows/export`                             | `home-insurance:read`  | Avtalsrader: hela urvalet                               |
| `GET /leases/rent-rows/lookup`                             | `home-insurance:read`  | Avtalsrader: ett kontrakt eller en kontakt, ur Tenfast  |
| `POST /leases/rent-rows/refresh`                           | `home-insurance:read`  | Avtalsrader: läser om kontrakten från Tenfast           |
| `POST /leases/{leaseId}/rent-rows/home-insurance-end-date` | `home-insurance:write` | Avtalsrader: ändrar T.o.m. på en hemförsäkringsrad      |

I property-tree är Avtalsrader en egen huvudmeny med Hemförsäkringar under sig (sidan ligger kvar på `/hemforsakringar/avtalsrader`). Leasing läser raderna ur samma lease-cache som kontraktssökningen, plus ett eget minne för arkiverade kontrakt. Kontraktssökningens svar tar bort `rentRows` och `tenantNationalIds` innan de skickas. Se [Avtalsrader](#avtalsrader).

Rollerna ges inte via `api-access` (`core/src/middlewares/route-roles.ts`). Annars skulle alla med en api-access-token kunna läsa hyresgästernas personnummer och avsluta försäkringar. Rollerna måste finnas i Keycloak i dev, test och prod och tilldelas personal före release. Den som ska avsluta rader behöver båda rollerna, eftersom listan kräver `home-insurance:read`.

## Lista och export

### Flödesdiagram

```mermaid
flowchart LR
A[Start] --> R{Has role<br/>home-insurance:read?}
R --> |No| E403[403]
R --> |Yes| Q{Valid query?}
Q --> |No| E400[400 invalid-query]
Q --> |Yes| P{q is a<br/>personnummer?}
P --> |No| L(List in leasing<br/>with q)
P --> |Yes| C(Look up the<br/>contact in contacts)
C --> |Found| LC(List in leasing<br/>with contactCodes = the contact)
C --> |No contact| LE(List in leasing<br/>with contactCodes = empty:<br/>matches nothing)
C --> |Contacts failed| E503C[503 upstream-failed]
L --> W{Leasing OK?}
LC --> W
LE --> W
W --> |Loading for the first time| E503W[503 cache-warming<br/>with Retry-After]
W --> |Tenfast failed| E503U[503 upstream-failed]
W --> |Unexpected answer| E500[500 unknown]
W --> |Yes| F(Fill in person fields<br/>from contacts, one batch)
F --> |Contacts failed, protected<br/>identity or missing contact| B[All four person fields blank]
F --> |Otherwise| OK[200 page, or Excel file]
B --> OK
```

### Sekvensdiagram

```mermaid
sequenceDiagram
    actor Staff as Personal
    participant Core as Core
    participant Contacts as Contacts
    participant Leasing as Leasing
    participant Tenfast as Tenfast

    Staff ->> Core: GET /leases/home-insurances (or /export)

    break when the caller lacks home-insurance:read
        Core-->Staff: 403
    end

    break when the query is invalid
        Core-->Staff: 400 invalid-query
    end

    opt q is a personnummer
        Core ->> Contacts: Get contact by personnummer
        break when contacts fails
            Contacts-->Core: error
            Core-->Staff: 503 upstream-failed
        end
        Contacts -->> Core: contactCode, or not found
        note over Core: Sends contactCodes instead of q.<br/>No contact gives an empty contactCodes,<br/>which matches nothing in leasing.
    end

    Core ->> Leasing: GET /leases/home-insurances (one page),<br/>or /leases/home-insurances/all for the export
    opt the cache is cold or stale
        Leasing ->> Tenfast: Get every lease with home insurance
        Tenfast -->> Leasing: Leases
    end

    break when the first load is not done within 10 s
        Leasing-->Core: 503 cache-warming, Retry-After
        Core-->Staff: 503 cache-warming, Retry-After
    end

    break when Tenfast could not be read
        Leasing-->Core: 503 upstream-failed
        Core-->Staff: 503 upstream-failed
    end

    Leasing -->> Core: Rows with contactCode, no person data

    Core ->> Contacts: Get contacts by contactCode (one batch)
    alt contacts answers
        Contacts -->> Core: Contacts
        note over Core: A protected identity or a missing<br/>contact gets all four person fields blank.
    else contacts fails
        Contacts -->> Core: error
        note over Core: logger.error once, and every row<br/>gets all four person fields blank.
    end

    Core -->> Staff: 200 page (or Excel file)
```

### Regler

- **Persondata bara från contacts.** Leasings lista har bara `contactCode`. Namn, personnummer (organisationsnummer för företag), telefon och e-post hämtas från contacts i en batch per sida, och för exporten i en batch för hela urvalet (`withHomeInsuranceContacts` i `core/src/services/lease-service/helpers/home-insurance.ts`). Felar contacts, har kontakten skyddad identitet eller saknas kontakten blir alla fyra fälten tomma. Hyresgästens namn från Tenfast används aldrig, därför används inte `enrichLeaseContacts` här.
- **Sökning på personnummer.** Ett personnummer i `q` slås upp i contacts (`resolvePersonnummer`) och skickas som `contactCodes`. Saknas kontakten blir listan tom. Felar uppslaget blir svaret 503 `upstream-failed`, aldrig en lista som inte hör till personen. Annan text skickas som `q` och matchar kontraktsnummer, objektsnummer, kundnummer och objektets adress. Sökning på namn finns inte än: leasing har inga namn, och contacts namnsökning kan inte kombineras med leasings fritextsökning.
- **Klientens `contactCodes` ignoreras.** Bara core sätter den.
- **Sidlänkar.** Core bygger `_links` själv, med frågan som klienten skickade (personnumret, inte kundnumret det gav).
- **Excel.** Exporten har samma 18 kolumner i samma ordning som filen till Länsförsäkringar. Kolumnerna definieras på ett ställe (`HOME_INSURANCE_LF_COLUMNS` i `core/src/processes/reports/converters/home-insurance-columns.ts`), som också `convertHomeInsuranceToXlsx` använder. Kolumnen med månadsbeloppet heter Årshyra, som i LF-filen. Exporten hämtar hela urvalet i ett anrop (`GET /leases/home-insurances/all` i leasing), ur en och samma läsning av leasings minne. Sida för sida kunde raderna komma från olika poddar eller laddningar, så att en rad saknades eller kom två gånger.
- **Inga persondata i loggen.** Loggarna i routerna har bara namngivna fält. `metadata` loggas aldrig, eftersom dess `_links.self.href` är hela URL:en, och `q` kan vara ett personnummer.
- **Lista och LF-fil.** `rows=lf` ger samma urval som LF-filen. Se [Exportera Hemförsäkring till Länsförsäkringar](./DOCS_Export_Home_Insurance_to_Lansforsakringar.md) och listans minne i `.claude/skills/tenfast-integration.md`.

## Avsluta eller ändra T.o.m.

`PATCH /leases/{leaseId}/home-insurance/rows/{rowId}` med body `{ endDate: "yyyy-mm-dd", action: "cancel" | "set-end" }`. `rowId` är raden som klienten senast läste, från listan eller från `GET /leases/{leaseId}/home-insurance`.

```mermaid
sequenceDiagram
    actor Staff as Personal
    participant Core as Core
    participant Leasing as Leasing
    participant Tenfast as Tenfast

    Staff ->> Core: PATCH /leases/{leaseId}/home-insurance/rows/{rowId}

    break when the caller lacks home-insurance:write
        Core-->Staff: 403
    end

    break when the body is invalid
        Core-->Staff: 400
    end

    note over Core: No check of its own before the write:<br/>leasing decides.
    Core ->> Leasing: PATCH (same path and body)
    Leasing ->> Tenfast: Get Lease
    Leasing ->> Tenfast: Replace or remove the row
    Leasing ->> Tenfast: Get Lease again, to check the write
    Leasing -->> Core: 200, or a typed error

    note over Core: logger.info: leaseId, rowId, action, endDate,<br/>outcome, newRowId and the caller's<br/>preferred_username. No tenant data.

    alt 200
        Core -->> Staff: 200 { action: ended, row } or { action: deleted, row: null }
    else leasing's error
        Core -->> Staff: Same status and code as leasing
    end
```

Core skickar leasings fel vidare 1:1, med `{ error, reason }`:

| Status | `error`                                           | När                                                                                                                |
| ------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 400    | `end-date-before-start`, `end-date-unchanged`     | `set-end` före radens Fr.o.m., eller T.o.m. är redan `endDate`                                                     |
| 404    | `lease-not-found`, `home-insurance-row-not-found` | Kontraktet saknas, eller det har ingen hemförsäkringsrad                                                           |
| 409    | `home-insurance-row-changed`                      | Raden med `rowId` finns inte längre (ingenting skrevs), eller någon annan ändrade raderna samtidigt. Läs om raden. |
| 503    | `upstream-failed`                                 | Tenfast kunde inte läsas eller skrivas, eller skrivningen kunde inte kontrolleras                                  |
| 500    | `unknown`                                         | Leasing svarade oväntat eller inte alls. Raden kan ha skrivits, så klienten ska läsa om den.                       |

En ogiltig body (till exempel ett datum som inte finns eller en okänd `action`) stoppas av cores `parseRequestBody` innan leasing anropas. Svaret är 400 utan felkod, i formen `{ status: 'error', data: [{ message, path }] }` (`InvalidRequestBodyResponse` i Swagger). Klienten känner igen det på att `error` saknas.

### Samtidiga skrivningar

Tenfast har ingen villkorad skrivning, men avvisar hela skrivningen med 400 när en rad som ska tas bort redan är borta (verifierat mot Tenfast test):

- **Samma rad ändras av två samtidigt.** Den som skriver sist får 409 `home-insurance-row-changed`, och ingenting skrivs. Det gäller personal mot personal och personal mot hyresgästen via Mina sidor. Läs om raden och försök igen. Någon dubblett uppstår inte.
- **Kontroll efter skrivningen.** Leasing läser om kontraktet efter varje lyckad skrivning och jämför raderna med vad skrivningen skulle lämna. Lade någon till en rad samtidigt blir svaret 409, och leasing loggar `logger.error` med `leaseId`, `rowId` och `addedRowIds`.
- **Mina sidor kontrollerar också.** Cancel och add gör samma kontroll och loggar samma fel, men svarar ändå 200 respektive 201, eftersom skrivningen gick igenom och Mina sidor kräver det. Det enda fall Tenfast inte kan stoppa är två samtidiga tecknanden på ett kontrakt utan hemförsäkringsrad; loggen pekar då ut raderna.

Reglerna för borttagning, kontrollen efter skrivningen och vad som är verifierat mot Tenfast test står i [Säg upp Hemförsäkring](./DOCS_Cancel_Home_Insurance.md#personal-avsluta-eller-ändra-tom-leasing).

## Avtalsrader

Listan visar varje hyresrad (`hyror`) på kontrakten, en rad per hyresrad, sorterad på kontraktsnummer. Kolumner: Kontraktsnummer, Kontakt, Namn, Personnummer, Kontraktsstatus, Artikel, Avitext, Belopp, Fr.o.m., T.o.m., Skapad och Uppdaterad. Excel-exporten har samma kolumner plus Hyresrad-id och artikelns egna fält. Hemförsäkringsrader (artikel-ID enligt [processöversikten](./DOCS_Overview.md#hur-hemförsäkring-modelleras)) markeras, och bara deras T.o.m. kan ändras.

### Urval och sökning

- **Utan statusfilter:** signerade kontrakt som inte har upphört (slutdatum i dag eller senare, eller inget slutdatum), arkiverade kontrakt med slutdatum i framtiden inräknade. Ej skickade kontrakt och kontrakt som inväntar signering räknas inte. Sidan visar då "Signerade kontrakt som inte har upphört".
- **Med statusfilter:** de icke-arkiverade kontrakten plus arkiverade med framtida slutdatum (status Upphört), avgränsat till de valda statusarna.
- **Arkiverade kontrakt** finns inte i lease-cachen. Ett kontrakt som arkiveras före sitt slutdatum gäller ändå till dess, så leasing håller dem i ett eget minne (`services/leasing/src/common/archived-lease-cache.ts`). Ett arkiverat kontrakt utan slutdatum tas aldrig med. Finns samma kontrakt i båda listorna tas det med en gång, från lease-cachen.
- **Namn och personnummer** kommer från hyresgästerna på kontraktet i Tenfast (`hyresgaster`). För ej skickade kontrakt och kontrakt som inväntar signering visas inga personnummer, och de går inte att söka på.
- **Sökning (`q`)** matchar kontraktsnummer, hyresrad-id, avitext, artikelkod och kontaktnummer som text, och personnummer på siffrorna (minst 6). Namn går inte att söka på.

### Minnet för arkiverade kontrakt

- Fylls när leasing startar, bredvid lease-cachen.
- Läses om i sin helhet när det är äldre än 60 minuter (i bakgrunden: läsaren får de data som finns), vid Uppdatera och vid lease-cachens nattliga fullsynk.
- Kontrakt som deltasynken ser bli arkiverade läggs till direkt.
- En läsare väntar högst 5 s på en pågående hämtning. Har minnet ännu inga data svarar `GET /leases/rent-rows` 503 med `Retry-After: 30`.
- Efter en misslyckad hämtning startar ingen ny på 30 s. En misslyckad hämtning behåller de data som fanns.

### Uppdatera

```mermaid
sequenceDiagram
    actor Staff as Personal
    participant Core as Core
    participant Leasing as Leasing
    participant Tenfast as Tenfast

    Staff ->> Core: POST /leases/rent-rows/refresh
    Core ->> Leasing: POST /leases/rent-rows/refresh

    alt a refresh is running, or one started less than 5 minutes ago
        Leasing -->> Core: 202 { started: false, refreshing }
        Core -->> Staff: 202 { started: false, refreshing }
        note over Staff: With refreshing false the page says<br/>"Listan uppdaterades nyss – försök igen om en stund"
    else
        Leasing -->> Core: 202 { started: true, refreshing: true }
        Core -->> Staff: 202 { started: true, refreshing: true }
        par in the background
            Leasing ->> Tenfast: Every lease (full fetch, page by page)
        and
            Leasing ->> Tenfast: Every archived lease
        end
    end

    loop every 2 s while refreshing
        Staff ->> Core: GET /leases/rent-rows
        Core ->> Leasing: GET /leases/rent-rows
        note over Leasing: Answers from the data it has,<br/>without waiting for the refresh.
        Leasing -->> Core: 200, _meta: syncedAt, refreshing, progress { done, total }
        Core -->> Staff: 200
    end
```

De 5 minuterna räknas från när den förra uppdateringen startade. Sidan visar "Uppdaterar från Tenfast: hämtat X av Y kontrakt" medan den pågår. En misslyckad hämtning behåller de data som fanns.

### Slå upp

`GET /leases/rent-rows/lookup?q=` hämtar raderna direkt ur Tenfast, utanför lease-cachen, så att alla kontrakt hittas, även arkiverade och upphörda. Sidan sparar uppslaget i `?uppslag` och visar då bara resultatet. Exportera Excel och undertexten om urvalet döljs medan uppslaget visas.

```mermaid
flowchart LR
A[Start] --> R{Has role<br/>home-insurance:read?}
R --> |No| E403[403]
R --> |Yes| Q{q empty?}
Q --> |Yes| E400[400]
Q --> |No| P{q looks like<br/>a personnummer?}
P --> |Yes| NF[404 not-found,<br/>Tenfast is not called]
P --> |No| L(Get the lease<br/>by lease id)
L --> |Found| OKL[200 kind: lease]
L --> |Tenfast failed| E502[502 upstream-failed]
L --> |Not found| T(Get the tenant<br/>by contact code)
T --> |Tenfast failed| E502
T --> |Not found| NF2[404 not-found]
T --> |Found| LS(Get the tenant's leases,<br/>every status incl. archived)
LS --> |Tenfast failed| E502
LS --> |OK| OKC[200 kind: contact]
```

- `q` trimmas och görs om till versaler. Ett personnummer (10 eller 12 siffror, eventuellt med `-` eller `+` före de fyra sista) skickas aldrig till Tenfast, eftersom loggningen av Tenfast-anropen skriver ut URL:en. Sidan avvisar det redan innan `?uppslag` skrivs och visar "Ange ett kontraktsnummer eller kontaktnummer".
- Loggarna har aldrig `q`, bara vilket steg som felade.
- Svaret har `kind`, `query`, `contactName`, `leaseCount` och raderna, med samma fält som listan.

### Ändra T.o.m. på en hemförsäkringsrad

`POST /leases/{leaseId}/rent-rows/home-insurance-end-date` med `{ rowId, endDate }`. Leasing läser kontraktet och ersätter raden med en likadan med nytt T.o.m. (Tenfast kan inte ändra en rad på plats). Core skickar leasings fel vidare med samma kod:

| Status | `error`                                          | När                                                                                               |
| ------ | ------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| 404    | `lease-not-found`, `row-not-found`               | Kontraktet eller raden saknas                                                                     |
| 422    | `not-home-insurance`                             | Raden har inte hemförsäkringsartikeln, eller det finns ingen hemförsäkringsartikel alls           |
| 422    | `end-before-start`, `unchanged`                  | T.o.m. före Fr.o.m., eller T.o.m. är redan `endDate`                                              |
| 500    | `lease-fetch-failed`, `update-failed`, `unknown` | Kontraktet kunde inte läsas, ändringen kunde inte sparas i Tenfast, eller leasing svarade oväntat |

Vid 422 skrivs ingenting till Tenfast.
