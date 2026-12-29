# Synka anställda från Entra ID till Keycloak

Ett fristående script (`core/src/scripts/sync-keycloak-entra-id-attributes.ts`) för över uppgifter om anställda från **Entra ID** till **Keycloak**: anställningsnummer, titel, avdelning, mobilnummer och chef. Anställda som saknar konto i Keycloak får ett. Uppgifterna används av OneCore och av **Träningsreturen**, som hämtar alla anställda från Keycloak.

Jobbet hör inte till [synken från Xpand](./DOCS_Sync_Overview.md) och delar varken position, felkö eller mejl med den. Varje körning läser allt på nytt och skriver bara det som skiljer sig.

Hur Träningsreturen använder uppgifterna, med sin import, sina klienter och Portainer, beskrivs i [Träningsreturens dokumentation](https://github.com/Bostads-AB-Mimer/traningsreturen/blob/main/docs/anstallda-och-inloggning.md).

## Hela kedjan

```mermaid
flowchart LR
E[Entra ID] --> |At login| I[Identity Provider<br/>microsoft, mappers]
E --> |Microsoft Graph| J[Job<br/>sync-keycloak-entra-id-attributes]
I --> |Writes| U[(Keycloak User<br/>and Attributes)]
J --> |Creates user,<br/>writes attributes| U
U --> |Token mappers| O[OneCore]
U --> |Token mappers| T[Träningsreturen<br/>login]
U --> |Service account,<br/>nightly import| S[Träningsreturen<br/>database]
```

Uppgifter når Keycloak på två sätt:

- **Vid inloggning**, genom mappers på identity providern `microsoft`.
- **Genom jobbet**, som är ensamt om att hämta anställningsnummer och chef.

Därifrån läses de på två sätt:

- **Ur token vid inloggning**, genom mappers på respektive klient. OneCore läser `employeeId`. Träningsreturen läser `jobTitle`, `officeLocation` och `managerId`.
- **Genom Keycloaks admin-API.** OneCore listar användare därifrån. Träningsreturen importerar alla anställda när dess backend startar och kl. 03:00 UTC varje natt, en timme efter jobbets schemalagda tid.

Träningsreturen körs i Portainer, med en stack för dev och en för prod som pekar på varsin Keycloak.

### Två sorters mappers

Keycloak använder ordet _mapper_ för två saker som går åt olika håll:

|               | På identity provider `microsoft`       | På en klient                       |
| ------------- | -------------------------------------- | ---------------------------------- |
| Riktning      | Entra → Keycloak                       | Keycloak → token                   |
| När           | När personen loggar in                 | När en token skapas                |
| Vad           | **Skriver** till användaren i Keycloak | **Läser** användaren, ändrar inget |
| Om den är fel | Kan skriva över eller radera värden    | Uppgiften saknas i token           |

**Lägg inte till en mapper för `employeeId` på `microsoft`.** Den kan radera värdet när personen loggar in. Keycloak hämtar profilen från Microsoft Graph [utan att ange fält](https://github.com/keycloak/keycloak/blob/26.1.0/services/src/main/java/org/keycloak/social/microsoft/MicrosoftIdentityProvider.java), `employeeId` ingår inte i [Graphs standardfält](https://learn.microsoft.com/graph/api/user-get), och ett fält som saknas [tas bort från användaren](https://github.com/keycloak/keycloak/blob/26.1.0/services/src/main/java/org/keycloak/broker/oidc/mappers/AbstractJsonUserAttributeMapper.java) när mappern uppdaterar. Länkarna gäller Keycloak 26.1.

### Klienter i Keycloak

| Klient                 | Till vad                                  | Behöver                                                                             |
| ---------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------- |
| OneCores klient        | Inloggning i OneCore, och jobbets åtkomst | Servicekonto som får läsa, ändra och skapa användare. Token-mapper för `employeeId` |
| `traningsreturen-app`  | Inloggning i Träningsreturen              | Token-mappers för `jobTitle`, `officeLocation` och `managerId`                      |
| `traningsreturen-sync` | Träningsreturens import                   | Servicekonto med `view-users` från `realm-management`. Kan inte ändra något         |

## Vad som synkas

| Attribut i Keycloak | Källa i Entra                       | Används av                                                                 |
| ------------------- | ----------------------------------- | -------------------------------------------------------------------------- |
| `employeeId`        | `employeeId`                        | OneCore (bl.a. besiktningar). Träningsreturen avgör vem som är anställd    |
| `mobilePhone`       | `mobilePhone`                       | OneCore                                                                    |
| `jobTitle`          | `jobTitle`                          | Träningsreturen, titel                                                     |
| `officeLocation`    | `officeLocation`                    | Träningsreturen, **avdelning** (Mimer lägger avdelningen i det här fältet) |
| `managerUpn`        | Relationen `manager`, chefens UPN   | Läsbar kontroll vid felsökning                                             |
| `managerId`         | Chefens id **i Keycloak**, se nedan | Träningsreturen, chef                                                      |

- **Matchning.** Användarnamnet i Keycloak jämförs med UPN i Entra, utan hänsyn till stora och små bokstäver.
- **Chef.** `managerId` slås upp bland Keycloaks användare med hjälp av `managerUpn`. Har chefen inget konto i Keycloak skrivs bara `managerUpn`, och ett tidigare `managerId` ligger kvar.
- **Tomma värden tömmer aldrig något.** Tas en uppgift bort i Entra ligger den gamla kvar i Keycloak.
- **Namn och e-post** sätts bara när jobbet skapar ett konto. På befintliga konton ändras de inte.
- **Konton stängs aldrig av** och tas aldrig bort av jobbet.

### Så används uppgifterna i OneCore

- **`employeeId`** identifierar besiktningsmannen. Besiktningar sparas med namn och nummer, `Namn (YY1234)`, samma format som Xpand använder. Fliken "Mina besiktningar" visar de besiktningar där den texten är exakt lika med den inloggades. Saknas numret används bara namnet, och då matchar inte besiktningar som är sparade med nummer. Numret visas också för kvartersvärdar och förvaltare.
- **`mobilePhone`** visas som telefonnummer till den som ansvarar för ett kvartersvärdsområde.
- **`jobTitle`, `officeLocation`, `managerUpn` och `managerId`** läses inte av OneCores kod. En ny titel eller avdelning i Entra ändrar alltså inget i OneCore.

### Roller styrs inte av attributen

Vad någon får göra i OneCore avgörs av **realm-roller i Keycloak**, inte av titel, avdelning eller anställningsnummer. Rollerna följer med i token (`realm_access.roles`), och Core kräver rätt roll per anrop (`core/src/middlewares/route-roles.ts`). Några exempel:

| Roll                                                              | Ger                                                    |
| ----------------------------------------------------------------- | ------------------------------------------------------ |
| `api-access`                                                      | Åtkomst till de flesta av Cores anrop                  |
| `inspections:write`                                               | Personen går att välja som besiktningsman              |
| `property-manager`, `district-manager`, `deputy-district-manager` | Personen kan visas som ansvarig i förvaltningsområdena |
| `property-areas:write`                                            | Ändra förvaltningsområden                              |

Listorna över besiktningsmän och ansvariga hämtas genom de **grupper** i Keycloak som har rollen, med undergrupper. Den som har fått rollen direkt på sitt konto kommer inte med i listan.

Jobbet delar inte ut roller eller grupper. Ett konto som jobbet skapar får bara realmens standardroller, och personen måste läggas i rätt grupp för att få arbeta i OneCore.

## Skapande av konton

Före attributen skapas ett konto för varje aktivt Entra-konto vars `employeeId` börjar på `YY` och vars UPN inte finns som användarnamn i Keycloak. De nya kontona är sedan med i samma körning, så de får sina attribut och kan vara chef för andra.

Kontot får UPN som användarnamn, `mail` (annars UPN) som e-post, för- och efternamn, och en **identitetslänk** till personens objekt-id i Entra. Länken ska göra att första inloggningen hamnar i kontot i stället för i Keycloaks steg för att kontot redan finns.

### Skydd

En felaktig länk låser ute personen, och två konton med samma länk förstör inloggningen för båda. Därför läses alla befintliga identitetslänkar först, men bara när någon saknas. **Ingen skapas** om något av detta gäller:

| Orsak                                                         | `reason` i loggen                                         |
| ------------------------------------------------------------- | --------------------------------------------------------- |
| Länkarna går inte att läsa                                    | `identity links unreadable: …`                            |
| Ingen länk innehåller Entras objekt-id                        | `identity links do not hold the Entra object id`          |
| Det går inte att avgöra vilken identity provider som är Entra | `could not tell which identity provider is Entra`         |
| Fler än en inaktuell länk per tio som stämmer                 | `too many identity links do not hold the Entra object id` |

Attributen synkas ändå, men körningen räknas som misslyckad.

Två fall hoppas över utan att stoppa resten:

- **Någon har redan länken under ett annat användarnamn**, t.ex. efter ett byte av UPN. Loggas som `alreadyLinkedUnderOtherUsername`.
- **Enstaka inaktuella länkar**, t.ex. när ett Entra-konto har tagits bort och skapats på nytt. Loggas som `identityLinkMismatch` med användarens id i Keycloak.

Ett konto som saknar identitetslänk och har ett annat användarnamn än UPN upptäcks inte.

## Köra jobbet

Jobbet är en Kubernetes CronJob, `sync-keycloak-entra-id-attributes`, schemalagd till kl. 02:00 UTC. Är den satt till `suspend: true` körs den bara när någon startar den. `concurrencyPolicy: Forbid` hindrar schemalagda körningar från att överlappa, men inte en manuell körning. `backoffLimit: 0` gör att en misslyckad körning inte startas om.

**Starta manuellt:**

```sh
kubectl -n <namespace> create job <jobbnamn> \
  --from=cronjob/sync-keycloak-entra-id-attributes
kubectl -n <namespace> logs -f job/<jobbnamn>
```

### Provkörning med `--dry-run`

Med flaggan läser jobbet allt men skriver ingenting. Det loggar `wouldCreate` för varje konto som skulle skapas och `wouldUpdate` med namnen på de attribut som skulle ändras. Använd den före första körningen i en ny miljö och efter ändringar i identity providern. Låt sedan en person med ett nyskapat konto logga in innan jobbet får köra på schema.

`kubectl create job --from` kan inte skicka med flaggor. Skriv därför ut jobbet till en fil. Kubectls egen `--dry-run=client` betyder bara att jobbet skrivs ut i stället för att startas:

```sh
kubectl -n <namespace> create job <jobbnamn> \
  --from=cronjob/sync-keycloak-entra-id-attributes \
  --dry-run=client -o yaml > prov.yaml
```

Lägg till `args` under containerns `command`, och starta med `kubectl -n <namespace> apply -f prov.yaml`:

```yaml
command: ['node', 'build/scripts/sync-keycloak-entra-id-attributes']
args: ['--dry-run']
```

Är kommandot `npm run …` ska `args` vara `['--', '--dry-run']`, annars tar npm flaggan själv. Kontrollera att loggen börjar med `running in --dry-run mode`. Saknas raden skriver jobbet på riktigt.

Provkörningen räknar inte med de konton som skulle ha skapats. Deras attribut, och `managerId` för dem som har en sådan chef, syns därför inte i resultatet.

### Resultatet

Sista raden är `sync-keycloak-entra-id-attributes complete`:

| Fält      | Betydelse                                                                                 |
| --------- | ----------------------------------------------------------------------------------------- |
| `total`   | Konton i Keycloak när körningen började                                                   |
| `created` | Skapade konton                                                                            |
| `updated` | Konton som fick minst ett ändrat attribut                                                 |
| `skipped` | Konton som redan stämde                                                                   |
| `missing` | Konton i Keycloak utan motsvarighet i Entra                                               |
| `failed`  | Misslyckade ändringar, plus ett om skapandet stoppades. Över noll avslutas jobbet med fel |
| `dryRun`  | `true` vid provkörning. `created` och `updated` visar då vad som skulle ha hänt           |

## Flödesdiagram

```mermaid
flowchart TD
A[Start: CronJob<br/>or Manual Job] --> B(List Users in Keycloak<br/>and Entra ID)
B --> Bq{Both OK?}
Bq --> |No| X[Fail Run,<br/>Nothing Written]
Bq --> |Yes| C{Employees without<br/>an Account?}
C --> |No| F
C --> |Yes| D(Read All<br/>Identity Links)
D --> Dq{Safeguards<br/>Passed?}
Dq --> |No| Dx[Create Nobody,<br/>Count as Failed]
Dq --> |Yes| E[Create Linked Users,<br/>Skip Already Linked]
Dx --> F
E --> F[For Each Keycloak User:<br/>Match on UPN]
F --> G{Attributes<br/>Differ?}
G --> |No| H
G --> |Yes| I(Update User<br/>in Keycloak)
I --> H[Log Report]
H --> Hq{Any Failed?}
Hq --> |Yes| Y[Exit with Error]
Hq --> |No| Z[End]
```

## Felsökning

Följ uppgiften i ordning: Entra, användarens attribut i Keycloak, och sist den app som ska visa den.

| Symptom                                                               | Trolig orsak och åtgärd                                                                                                                                                |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Graph list failed: unauthorized`                                     | Fel eller utgången klienthemlighet för Microsoft Graph (`MICROSOFT_GRAPH__CLIENT_SECRET`)                                                                              |
| `Graph list failed: forbidden`                                        | App-registreringen i Entra saknar behörighet att läsa användare                                                                                                        |
| `Keycloak list failed: …`                                             | Fel hemlighet eller saknad behörighet för OneCores klient, eller så går Keycloak inte att nå                                                                           |
| `createSkipped`                                                       | Ett av [skydden](#skydd) slog till. `reason` säger vilket                                                                                                              |
| `createFailed` med `conflict`                                         | Användarnamnet eller e-postadressen finns redan på ett annat konto i Keycloak                                                                                          |
| En person saknas i Keycloak                                           | Kontrollera att Entra-kontot är aktivt och att `employeeId` börjar på `YY`, och kör jobbet                                                                             |
| Någon saknar behörighet, eller syns inte i listan över besiktningsmän | Rollen kommer från grupper i Keycloak, inte från titel eller avdelning. Se [Roller styrs inte av attributen](#roller-styrs-inte-av-attributen)                         |
| En besiktning saknas under "Mina besiktningar"                        | `employeeId` saknas på användaren eller i token, så namnet matchar inte                                                                                                |
| En person får inga attribut                                           | Användarnamnet i Keycloak är inte samma som UPN i Entra. Kan hända när e-postadressen skiljer sig från UPN                                                             |
| `managerUpn` finns men inte `managerId`                               | Chefen har inget konto i Keycloak, t.ex. för att chefens `employeeId` inte börjar på `YY`                                                                              |
| Anställningsnumret försvinner efter inloggning                        | En mapper på identity providern skriver till `employeeId`. Ta bort den och kör jobbet igen, se [Två sorters mappers](#två-sorters-mappers)                             |
| Rätt i Keycloak men fel i Träningsreturen                             | Uppgiften hämtas vid nästa import. Se [Träningsreturens dokumentation](https://github.com/Bostads-AB-Mimer/traningsreturen/blob/main/docs/anstallda-och-inloggning.md) |
