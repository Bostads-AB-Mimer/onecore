# Hämta Aviseringskanal (Strålfors Channel Lookup)

_Del av [processöversikten](./DOCS_Overview.md) för fakturadistribution._

När en handläggare öppnar en hyresgästs betalningsflik i property-tree hämtas "Aviseringssätt" — en uppgift om hyresgästen kan nås digitalt (Kivra eller e-faktura) eller om det blir pappersfaktura. Uppgiften kommer från Strålfors, som är Mimers leverantör för fakturadistribution och känner till vilka digitala kanaler en mottagare faktiskt är ansluten till. Autogiro kollas separat och går alltid först i UI:t om hyresgästen har ett aktivt medgivande (`ACTIVE` eller `MANUAL`), oavsett vad kanalslagningen svarar. Övriga medgivanden (`PENDING`, `FAILED`, `CANCELLED`) tar "No"-grenen.

Samma endpoint (`/invoice-channels`) anropas även av Tenfast vid fakturagenerering, för att avgöra om en fakturaavgift ska läggas på — se "Att känna till" nedan. Flödet och diagrammen här beskriver anropet från property-tree; anropet från Tenfast går samma väg genom Core/Economy/Strålfors men triggas av fakturagenerering istället för att en handläggare öppnar kundkortet.

## Flödesdiagram

Vilket värde som visas för "Aviseringssätt", i property-tree UI:t. System- och integrationsdetaljer är medvetet utelämnade här — se sekvensdiagrammet nedan för det.

```mermaid
flowchart LR
A[Start: Kundkort ->
Betalningsflik öppnas] --> B{Har ACTIVE- eller<br/>MANUAL-medgivande?}
B --> |Yes| C[Visa: Autogiro]
B --> |Fel vid hämtning| X[Visa: Kunde inte hämtas]
B --> |No| D(Hämta Aviseringskanal<br/>från Strålfors)
D --> |Fel vid hämtning| X
D --> E{availableInChannels<br/>innehåller e-faktura?}
E --> |Yes| F[Visa: E-faktura]
E --> |No| EB{Fel på<br/>e-faktura B2B?}
EB --> |Yes| X
EB --> |"No (fel på B2C ignoreras)"| H{availableInChannels<br/>innehåller Kivra?}
H --> |Yes| I[Visa: Kivra]
H --> |No| K{Fel på Kivra?}
K --> |Yes| X
K --> |No| G[Visa: Pappersfaktura]
C --> O[End]
F --> O
I --> O
G --> O
X --> O
```

## Sekvensdiagram

Vilka tjänster och externa system som anropas i varje steg, i vilken ordning.

```mermaid
sequenceDiagram
    actor Handläggare as Handläggare
    participant PropertyTree as property-tree
    participant Core as Core
    participant Economy as Economy
    participant Stralfors as Strålfors

    Handläggare ->> PropertyTree: Öppna kundkortets betalningsflik
    PropertyTree ->> Core: POST /invoice-channels<br/>(recipientId, recipientType)
    Core ->> Economy: POST /invoice-channels
    Economy ->> Stralfors: POST /v1/oidc/authorization<br/>(client_credentials, cachead token)
    Stralfors -->> Economy: access_token

    Economy ->> Stralfors: POST /rest/outputmanagement/<br/>channellookup/v1/extendedlookup<br/>(candidates: kivraRecipient,<br/>einvoiceB2C/B2BRecipient per mottagare)
    note over Economy: referenceId får en suffix (____individual /<br/>____organization) innan anropet, eftersom<br/>Strålfors inte accepterar samma referenceId<br/>två gånger — t.ex. samma personnummer som<br/>både privatperson och enskild firma.
    Stralfors -->> Economy: correlationId

    loop Poll tills svar finns, max config.stralfors.maxRetries (10)
        Economy ->> Stralfors: GET .../extendedlookup/{correlationId}
        Stralfors -->> Economy: 202 (ej klart) eller resultat
    end

    break when inget svar efter max antal försök
        Economy-->Core: 500 (kastar fel)
        Core-->PropertyTree: 500
    end

    note over Economy: Vid 401 hämtas ny access_token en gång<br/>och anropet görs om — misslyckas det igen<br/>kastas felet.

    Economy ->> Economy: Ta bort referenceId-suffix från svaret
    Economy -->> Core: candidates: availableInChannels,<br/>notAvailableInChannels per mottagare
    Core ->> Core: Validera svar mot<br/>ChannelLookupResponseSchema
    Core -->> PropertyTree: 200

    PropertyTree ->> PropertyTree: Välj kanal enligt Strålfors<br/>prioritering: e-faktura →<br/>Kivra → pappersfaktura
    PropertyTree -->> Handläggare: Visa "Aviseringssätt"

```

## Att känna till

- Uppslaget svarar bara på vilka kanaler mottagaren **finns** i, inte vilken Strålfors kommer att använda, och `availableInChannels` kommer inte i prioritetsordning (t.ex. `["Kivra", "eInvoiceB2C"]`). `property-tree` tillämpar därför Strålfors egen prioritering, e-faktura (`eInvoiceB2C`/`eInvoiceB2B`) → Kivra → pappersfaktura, så att etiketten visar det aviseringssätt kunden får och faktureras för (`features/tenants/lib/invoiceDeliveryMethod.ts`).
- **Felfall i UI:t.** Går det inte att avgöra aviseringssättet visas "Kunde inte hämtas" i stället för ett gissat värde. Det gäller när autogiro-förfrågan misslyckas, när kanalslagningen misslyckas för en kund utan autogiromedgivande, och när Strålfors rapporterar fel (`channelErrors`) för en kanal med högre prioritet än den bästa tillgängliga (t.ex. Kivra ej tillgänglig men fel på Kivra, eller Kivra tillgänglig men fel på e-faktura B2B). En kund med autogiromedgivande visas som "Autogiro" även om kanalslagningen misslyckas. Att medgivande saknas (404) räknas inte som ett fel.
- **Fel på e-faktura B2C ignoreras.** Strålfors svarar med ett fel för `eInvoiceB2C` (från Eurodoc: "Lookup Nets 2 for NETS secondary aliases accepts norwegian issuers only") i stället för "ej tillgänglig" för alla privatpersoner som inte har e-faktura (uppmätt i prod november 2026, AVTAL-536). Tenfast bortser från felet när de väljer kanal och fakturaavgift, så property-tree gör detsamma och visar nästa tillgängliga kanal (Kivra eller pappersfaktura). Det som visas stämmer då med det kunden faktureras för. Strålfors ger ingen felkod, så alla fel på B2C ignoreras, även ett verkligt avbrott: en kund med e-faktura visas då med nästa kanal, precis som Tenfast fakturerar. Undantaget tas bort när Strålfors svarar "ej tillgänglig" för dessa mottagare.
- **Autogiromedgivandet hämtas från Tenfast** (`/v1/hyresvard/autogiro/consents/search`, sökt på `payerSSN`). Numret söks som det är lagrat i onecore, med ett bindestreck före de fyra sista siffrorna om det saknas. De 20 medgivanden i prod som har tio siffror (november 2026) stämmer med hur numret är lagrat i onecore. Privatpersoner med tiosiffrigt personnummer i Xpand och Tenfast är ett datafel (AVTAL-539). Bara medgivanden med status `ACTIVE` eller `MANUAL` räknas som autogiro. `PENDING`, `FAILED` och `CANCELLED` gör det inte, och kortet visar då kanalen (Kivra, e-faktura eller pappersfaktura). Bara `status` och `payerSSN` läses, inte `extra`, vars form skiljer sig mellan migrerade och nya medgivanden (AVTAL-704). En okänd status ger fel, inte "inget medgivande".
- Det här är ett rent uppslag — det skickar ingen faktura och påverkar inte vilken kanal Strålfors faktiskt använder när en fil väl skickas (se [Överför Filer till Strålfors](./DOCS_Transfer_Files_to_Stralfors.md)).
- `recipientId` skickas in som personnummer/organisationsnummer från UI:t; Economy strippar bort allt utom siffror innan det skickas vidare till Strålfors.
- **Kanalslagningen styr även om en fakturaavgift läggs på avin.** Tenfast hämtar kanalinformationen via samma `/invoice-channels`-endpoint som property-tree använder (autentiserat med en egen roll, `invoice-channels:read`), och avgör själva utifrån svaret om en fakturaavgift (t.ex. för pappersfaktura) ska läggas på, enligt Mimers inställning för det aktuella aviseringssättet. Onecore gör alltså den faktiska Strålfors-slagningen även i det här fallet — men beräknar, ser eller påverkar inte avgiften själv, bara vilken kanal som väljs.
