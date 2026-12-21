# Hemförsäkring — Processöversikt

De processer i den här mappen beskriver hur en hyresgästs hemförsäkring hanteras — från att den tecknas via Mina Sidor till att den avslutas och rapporteras till försäkringsbolaget. Sanningskällan för vem som faktiskt har hemförsäkring är Tenfast. Det här dokumentet visar hur systemen hänger ihop — se respektive dokuments egna diagram för detaljer.

## Hur hemförsäkring modelleras

Tenfast har ingen egen "försäkring"-entitet. Hemförsäkring är en vanlig hyresrad (`hyror`) på kontraktet, taggad med ett specifikt artikel-ID (konfigurerat i leasing-tjänsten som `config.tenfast.leaseRentRows.homeInsurance.articleId`).

Ett kontrakt kan ha flera sådana rader: avslutade rader ligger kvar som historik, och en prisändring i Tenfast avslutar en rad och startar nästa. OneCore utgår därför aldrig från att det bara finns en rad (`services/leasing/src/services/lease-service/services/home-insurance.ts`). Rader med negativt belopp är återbetalningar från Xpand och räknas aldrig som försäkring. En rad som slutar före sitt startdatum räknas som avslutad.

- **Teckna** avvisas om någon rad gäller på eller efter det begärda startdatumet, även under en uppsägningstid (se AVTAL-745). Gamla rader tas inte bort.
- **Läsa** (Mina Sidor och exporten till Länsförsäkringar) utgår från raden som gäller i dag, annars nästa som startar, annars den som slutade sist. Priset är den radens belopp. Rader som tar vid dagen efter varandra, som vid en prisändring, räknas som en försäkring: start = första radens startdatum, slut = sista radens slutdatum (tomt om den löper tills vidare). Mina Sidor får 404 när försäkringen har slutat, så att mimer.nu hämtar dagens pris i stället för den gamla radens; exporten tar fortfarande med den.
- **Säga upp** sätter slutdatum på varje rad som gäller på uppsägningsdatumet, så att även en dubblettrad slutar, och tar bort rader som skulle börja efter det. En rad som inte har startat och börjar på uppsägningsdatumet tas också bort, så ett kommande kontrakt som sägs upp före start har ingen rad kvar. Tar raden vid efter en annan rad (som vid en prisändring) avslutas den i stället på uppsägningsdatumet. Ett uppsägningsdatum före i dag avvisas, eftersom de månaderna redan är aviserade. Slutar försäkringen redan den dagen skrivs inget. En försäkring som redan har slutat får aldrig ett senare slutdatum.

Priset (`monthlyAmount`) beräknas alltid av OneCore utifrån lägenhetens rumsantal och priserna som gäller på försäkringens startdatum (`core/src/services/lease-service/helpers/lease.ts`) — klienten skickar aldrig med ett eget pris. Från 2027 är priset Länsförsäkringars årspris + 2 %, per månad och avrundat:

| Rum | Kr/månad, start före 2027-01-01 | Kr/månad, start från 2027-01-01 |
| --- | ------------------------------- | ------------------------------- |
| 1   | 69                              | 70                              |
| 2   | 80                              | 81                              |
| 3   | 93                              | 94                              |
| 4   | 114                             | 115                             |
| 5+  | 125                             | 126                             |

Priset gäller bara nya rader. Befintliga försäkringar får nytt pris genom att Tenfast avslutar raden och lägger till en ny.

Erbjudandet som Mina Sidor visar innan hyresgästen väljer startdatum använder alltid de nyaste priserna, även innan de börjar gälla, så att ett erbjudande i december visar priset från januari. Teckningen tar fortfarande priset som gäller på det valda startdatumet.

## Processer i ordning

| Process                                                                                              | Vad den gör                                                                               | Triggas av                                                                  |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Teckna Hemförsäkring](./DOCS_Sign_Home_Insurance.md)                                                | Hyresgäst tecknar hemförsäkring för sin lägenhet                                          | Hyresgäst (Mina Sidor)                                                      |
| [Säg upp Hemförsäkring](./DOCS_Cancel_Home_Insurance.md)                                             | Hemförsäkringen avslutas från ett visst datum                                             | Hyresgäst (Mina Sidor) eller handläggare (manuellt, Admin-skyddad endpoint) |
| [Exportera Hemförsäkring till Länsförsäkringar](./DOCS_Export_Home_Insurance_to_Lansforsakringar.md) | Skickar en lista över aktiva, kommande och uppsagda hemförsäkringar till Länsförsäkringar | CronJob `lf-insurance-export` (`mimer-onecore-operations`), dagligen 23:59  |

## Utanför denna dokumentation

Mimer.nu API har ytterligare två hemförsäkringsflöden som medvetet inte täcks här, eftersom de aldrig når OneCore eller Tenfast — de läser och skriver uteslutande mot mimer.nu:s egen databas:

- **Automatisk registrering för kommande kontrakt** (`POST /createforcomingcontracts`) — en schemalagd Azure Function skapar rader i mimer.nu:s lokala `HomeInsurance`-tabell för nytecknade lägenhetskontrakt.
- **Export från mimer.nu:s egen tabell** (`POST /uploadexcel`, `GET /export`) — Excel/SFTP-export av samma lokala tabell.

**Mimer.nu API behandlas som en extern aktör** i sekvensdiagrammen nedan — på samma sätt som Tenfast och XPand-databasen behandlas i bilplats-dokumentationen. Dess interna uppdelning (controller, MediatR-handlers, kontakttjänst) ritas inte ut i detalj — bara vilka anrop som går mot OneCore, och vilka affärsregler (skyddade personuppgifter, ägarskapskontroll) som avgör om anropet ens når fram.
