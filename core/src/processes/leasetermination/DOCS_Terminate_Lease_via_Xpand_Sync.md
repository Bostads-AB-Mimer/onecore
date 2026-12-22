# Synka Uppsägning från Xpand

_Del av [processöversikten](./DOCS_Overview.md) för uppsägning av avtal._

Ett schemalagt script i Core (`core/src/scripts/sync-leases`) pollar Xpands `cmlog`-tabell efter avtal där fältet "Uppsagt datum" precis satts — det vill säga en slutgiltig, bekräftad uppsägning i Xpand (till skillnad från en preliminär uppsägning, som ignoreras helt av den här synken). Samma flöde körs när "Sista debiteringsdatum" ändras på ett avtal som är uppsagt eller upphört i Xpand: saknar avtalet en hanterad uppsägning i Tenfast sägs det upp, annars jämförs bara slutdatumet. För varje sådan rad kontrolleras att hyresobjektet är av en typ som ska synkas, varpå avtalet avslutas i Tenfast via Leasing.

## Flödesdiagram

Processens beslutslogik: vilka kontroller som styr om en rad synkas, hoppas över eller köas för återförsök. System- och integrationsdetaljer är medvetet utelämnade här — se sekvensdiagrammet nedan för det.

```mermaid
flowchart LR
A[Start: cmlog-rad,<br/>'Uppsagt datum' satt, eller<br/>'Sista debiteringsdatum' ändrat<br/>på uppsagt/upphört avtal] --> B{Relevant Kontraktstyp?<br/>Bostads-/Lokal-/Garagekontrakt<br/>eller Kooperativ hyresrätt}
B --> |No| O[End: Ignoreras]
B --> |Yes| C{Hyresobjektstyp i Scope?<br/>Lägenhet eller Lokal+Förråd}
C --> |No — t.ex. Bilplats| P[Hoppas Över Tyst,<br/>Loggas Endast]
C --> |Yes| D{LastDebitDate<br/>Finns i Xpand?}
D --> |No| E[Fel: Köas för<br/>Återförsök + Mejl]
D --> |Yes| F{Avtal Hittat<br/>i Tenfast?}
F --> |No| G[Räknas som Lyckat —<br/>Inget att Avsluta]
F --> |Yes| H{Uppsägning i Tenfast?}
H --> |Oväntat Fel| E
H --> |Ingen Uppsägning<br/>Krävs| I[Avtal Avslutat i Tenfast]
H --> |Redan Avslutat<br/>eller Lyckades| J{Uppsägnings-PDF<br/>Redan Bifogad?}
J --> |Kontroll Misslyckas| E
J --> |Ja| I
J --> |Nej| K{PDF Hittas<br/>i Xpand?}
K --> |Uppslag Misslyckas| E
K --> |Nej| N[Avtal Avslutat,<br/>Mejl: Bifoga PDF<br/>för Hand]
K --> |Ja| L(Ladda Upp PDF<br/>till Tenfast)
L --> Lo{Lyckades?}
Lo --> |Nej| E
Lo --> |Ja| M[Avtal Avslutat,<br/>PDF Bifogad]
P --> O
E --> O
G --> O
I --> O
M --> O
N --> O
```

## Sekvensdiagram

Vilka tjänster som anropas i varje steg, i vilken ordning. Det här är ett fristående, schemalagt script — inte en HTTP-endpoint initierad av en människa.

```mermaid
sequenceDiagram
    participant CronJob as Schemaläggning
    participant SyncScript as sync-leases (Core)
    participant Leasing as Leasing
    participant Xpand as Xpand
    participant Tenfast as Tenfast

    CronJob ->> SyncScript: Run sync-leases
    SyncScript ->> Leasing: GET /leases/sync?since={senaste checkpoint}
    Leasing ->> Xpand: Läs cmlog WHERE logmemo LIKE 'Hyreskontrakt %'
    Xpand -->> Leasing: Rader
    Leasing ->> Leasing: Klassificera: 'Uppsagt datum'<br/>tomt → datum, eller ändrat<br/>'Sista debiteringsdatum' på uppsagt/upphört<br/>avtal, ger action "terminate"
    Leasing -->> SyncScript: Lista av LeaseChange

    loop För varje uppsägningsrad
        SyncScript ->> Xpand: Hämta Hyresobjektsinfo (typ)

        break when Typ inte är Lägenhet eller Lokal+Förråd (t.ex. Bilplats)
            SyncScript ->> SyncScript: Loggas "not in scope",<br/>hoppas över — inget fel, ingen synk
        end

        SyncScript ->> Leasing: POST /leases/sync<br/>{leaseId, action: "terminate"}
        Leasing ->> Xpand: Hämta Avtal (LastDebitDate)

        break when LastDebitDate Saknas
            Leasing-->SyncScript: 400
            SyncScript ->> SyncScript: Köas för återförsök,<br/>felmejl skickas
        end

        Leasing ->> Tenfast: Slå upp Avtal (by externalId)

        alt Avtal ej Hittat i Tenfast
            Leasing-->>SyncScript: 200 { action: "skipped" }
        else Avtal Hittat
            opt Uppsägningen Inte Redan Hanterad i Tenfast
                Leasing ->> Tenfast: POST /avtal/{id}/terminate<br/>(endDate, reason: "Synced from xpand",<br/>notifyHg: false, handled: true)
            end
            alt Oväntat Fel
                Tenfast-->>Leasing: 4xx/5xx
                Leasing-->>SyncScript: 500
                SyncScript ->> SyncScript: Köas för återförsök,<br/>felmejl skickas
            else Ingen Uppsägning Krävs ("Avtalet kommer löpa ut<br/>inom uppsägningstiden"), Samma Slutdatum
                Leasing-->>SyncScript: 200 { action: "skipped" } (utan PDF-steg)
            else Redan Avslutat eller Ingen Uppsägning Krävs, Annat Slutdatum i Tenfast
                Leasing-->>SyncScript: 409 { error: "end-date-mismatch",<br/>detail: "Tenfast …, Xpand …" }
                SyncScript ->> SyncScript: Köas för återförsök,<br/>felmejl skickas
            else Redan Avslutat med Samma Slutdatum, eller Lyckades
                note over Leasing: Bifoga uppsägnings-PDF från Xpand. Körs<br/>även när avtalet redan var avslutat, så<br/>ett återförsök laddar upp en PDF som<br/>misslyckades förra gången.

                Leasing ->> Tenfast: Har Avtalet Redan en<br/>Uppsägnings-PDF? (hasTerminationFile)
                Leasing ->> Xpand: Hämta Uppsägnings-PDF (dokop)
                Leasing ->> Tenfast: POST /avtal/{id}/upload-termination-file

                alt Kontroll, Uppslag eller Uppladdning Misslyckas
                    Leasing-->>SyncScript: 500 { error: "termination-pdf-…-failed" }
                    SyncScript ->> SyncScript: Köas för återförsök,<br/>felmejl skickas
                else Ingen PDF i Xpand
                    Leasing-->>SyncScript: 200 { document: "missing" }
                    SyncScript ->> SyncScript: Mejl: bifoga PDF för hand
                else PDF Redan Bifogad eller Uppladdad
                    Leasing-->>SyncScript: 200 { document: "already-attached" | "attached" }
                end
            end
        end

        SyncScript ->> SyncScript: Spara position efter raden<br/>(oavsett utfall för raden)
    end

```

## Att känna till

- **Bilplatser (Garagekontrakt) synkas aldrig här.** `cmlog`-adaptern klassificerar Garagekontrakt-rader precis som Bostads-/Lokalkontrakt och Kooperativ hyresrätt, men filtret `isResidenceOrStorage` i `sync-leases` släpper bara igenom lägenhet eller lokal+förråd. En bilplats som sägs upp direkt i Xpand loggas som "not in scope" och synkas aldrig till Tenfast via det här flödet.
- **Idempotent.** Om avtalet redan är avslutat i Tenfast med samma slutdatum som i Xpand (Tenfast svarar med felmeddelandet "Avtalet kan inte sägas upp", eller uppsägningen är redan hanterad) räknas raden ändå som lyckad — bra för omkörningar, men jämför med [Synka Makulering](./DOCS_Void_Lease_via_Xpand_Sync.md), som saknar motsvarande skydd.
- **Positionen sparas per rad, oavsett utfall — inte bara vid lyckad synk.** `saveSyncPosition` körs utanför try/catch:en, så en misslyckad rad räknas som hanterad precis som en lyckad. Återförsök sker istället via en separat JSONL-kö som dräneras i början av nästa körning, innan nya cmlog-rader hämtas. Varje körning läser om de senaste fem minuterna av cmlog (rader kan bli synliga en stund efter sin logtime) och hoppar över de rader som redan hanterats, så en krasch mitt i en körning gör inte om rader som redan är klara. Se [Synk från Xpand](../../scripts/DOCS_Sync_Overview.md#gemensam-mekanik) för detaljer.
- En preliminär xpand-uppsägning (fältet "Preliminärt uppsagt") triggar **inte** det här flödet — bara när "Uppsagt datum" faktiskt sätts.
- **Ett ändrat sista debiteringsdatum följs upp.** Ändras "Sista debiteringsdatum" från ett datum till ett annat på ett avtal vars rubrik slutar på `(Uppsagt)` eller `(Upphört)` körs samma flöde. Saknar avtalet en hanterad uppsägning i Tenfast sägs det upp med det nya datumet och uppsägnings-PDF:en bifogas. Har Tenfast redan en hanterad uppsägning jämförs bara slutdatumet: skiljer det sig blir det 409 `end-date-mismatch`, så teamet får ett mejl direkt och rättar slutdatumet för hand. Utan det skulle nästa avtal på objektet kunna fastna.
- **Uppsägnings-PDF:en återförsöks.** Efter en lyckad (eller redan-avslutad) uppsägning bifogar Leasing uppsägningshandlingen från Xpand via `upload-termination-file`. Misslyckas kontrollen, uppslaget i Xpand eller uppladdningen svarar Leasing 500, så raden köas och försöks igen. Vid återförsöket hoppar Leasing över `POST /terminate` när Tenfast redan har en hanterad uppsägning (`cancellation.handledAt` satt) och kör bara PDF-steget. Saknar Xpand PDF:en räknas raden som lyckad och teamet får ett mejl om att bifoga den för hand. Ger kön upp efter 30 dagar säger mejlet att avtalet redan är uppsagt och att bara PDF:en saknas.
- **En överhoppad uppsägning räknas bara som lyckad när slutdatumen stämmer.** När Leasing inte säger upp avtalet, för att Tenfast redan har en hanterad uppsägning eller svarar "Avtalet kan inte sägas upp" eller "Avtalet kommer löpa ut inom uppsägningstiden. Ingen uppsägning krävs.", jämför Leasing avtalets slutdatum i Tenfast med sista debiteringsdag i Xpand. Är de samma räknas raden som lyckad; vid "Ingen uppsägning krävs" utan PDF-steg och utan mejl. Skiljer de sig, eller saknar avtalet slutdatum i Tenfast, svarar Leasing 409 `end-date-mismatch` med båda datumen: raden köas och teamet får ett felmejl, eftersom Tenfast annars fortsätter debitera till sitt eget slutdatum. Tenfasts API kan inte flytta slutdatumet på ett signerat avtal, så det rättas för hand i Tenfast. Redan felmejlet visar båda datumen och säger att slutdatumet ska rättas i Tenfast, och det gör även påminnelsen och mejlet när kön ger upp efter 30 dagar. Stämmer datumen vid nästa återförsök räknas raden som lyckad.
- **En senare makulering ersätter en köad uppsägning.** Ligger uppsägningen kvar i kön när en makulering av samma avtal kommer, tas uppsägningen bort ur kön (mejl: "ersatt av en senare ändring") i stället för att försökas mot ett makulerat avtal. En köad skapanderad ersätts aldrig.
