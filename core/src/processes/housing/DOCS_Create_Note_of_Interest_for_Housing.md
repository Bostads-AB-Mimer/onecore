# Skapa Intresseanmälan för Bostad

En handläggare lägger till en kund som sökande på en publicerad bostadsannons via Uthyrningsgränssnittet (`POST /listings/:listingId/applicants`). Kunden blir en aktiv sökande med ansökningstyp `Additional`, på samma sätt som för poängsatta bilplatser.

Processen kräver att annonsen är en bostad och är publicerad just nu (status Active, `publishedFrom` passerat och `publishedTo` inte passerat), att kunden finns och står i bostadskön, och att hushållet ryms i bostadens rumstyp — samma regel för antal boende som Mina sidor använder. Rumstyper som saknas i tabellen har ingen gräns. Det görs ingen kreditkontroll, kunden behöver inte vara hyresgäst och bilplatsernas områdes- och fastighetsregler gäller inte. En kund som inte står i bostadskön placeras **inte** i kön automatiskt — det vore en ny skrivning till Xpand — utan processen stoppar. En tidigare återkallad intresseanmälan återaktiveras istället för att skapa en ny.

Felkoder (`CreateHousingNoteOfInterestErrorCodes`) returneras i `error`:

| HTTP | Felkod                          | När                                                                     |
| ---- | ------------------------------- | ----------------------------------------------------------------------- |
| 404  | `listing-not-found`             | Annonsen finns inte eller är inte en bostad                             |
| 400  | `listing-not-published`         | Annonsen är inte publicerad just nu                                     |
| 404  | `applicant-not-found`           | Kunden finns inte                                                       |
| 403  | `not-in-housing-queue`          | Kunden står inte i bostadskön                                           |
| 403  | `application-profile-not-found` | Kunden saknar boendeprofil                                              |
| 403  | `too-many-residents`            | Hushållet är för stort för bostadens rumstyp                            |
| 409  | `already-applied`               | Kunden har redan en aktiv (eller annan icke återkallad) intresseanmälan |
| 500  | `internal-error`                | Ett anrop misslyckades eller gav ett oväntat svar                       |

## Flödesdiagram

```mermaid
flowchart LR
A[Start] --> B(Get Listing)
B --> C{Listing exists<br/>and is an Apartment?}
C --> |No| X404L[404 listing-not-found]
C --> |Yes| D{Is the Listing<br/>live now?}
D --> |No| X400[400 listing-not-published]
D --> |Yes| E[Get Contact]
E --> F{Contact found?}
F --> |No| X404A[404 applicant-not-found]
F --> |Yes| G{Contact in<br/>Housing Queue?}
G --> |No| X403Q[403 not-in-housing-queue]
G --> |Yes| H[Get Application Profile<br/>and Apartment Info]
H --> I{Has Application<br/>Profile?}
I --> |No| X403P[403 application-profile-not-found]
I --> |Yes| J{Household fits<br/>Room Type?}
J --> |No| X403R[403 too-many-residents]
J --> |Yes| K{Existing Application<br/>for this Listing?}
K --> |No| L[Create Application<br/>Active, Additional]
L --> |Created| OK201[201]
L --> |Conflict| X409[409 already-applied]
K --> |Yes, Withdrawn| M[Reactivate Application]
M --> OK200[200]
K --> |Yes, other status| X409
```

Varje anrop som misslyckas av annat skäl än ovan (läsning av kund, boendeprofil, bostadsinformation eller befintlig ansökan, skapande eller återaktivering) avslutar processen med 500 `internal-error`.

## Sekvensdiagram

```mermaid
sequenceDiagram
    actor LeasingTeam as Leasing Team
    participant Core as Core
    participant Leasing as Leasing
    participant PropertyMgmt as Property Management
    participant Communication as Communication
    participant OneCoreDB as OneCore Database
    participant XPandDB as XPand Database

    LeasingTeam ->> Core: POST /listings/:listingId/applicants { contactCode }

    break when listingId is not a number or contactCode is missing
        Core -->> LeasingTeam: 400
    end

    Core ->> Leasing: Get Listing by Id
    Leasing ->> OneCoreDB: Get Listing
    OneCoreDB -->> Leasing: Listing
    Leasing -->> Core: Listing

    break when Listing is missing or not an Apartment
        Core -->> LeasingTeam: 404 listing-not-found
    end
    break when Listing is not Active or outside publishedFrom/publishedTo
        Core -->> LeasingTeam: 400 listing-not-published
    end

    Core ->> Leasing: Get Contact
    Leasing ->> XPandDB: Get Contact and Waiting Lists
    XPandDB -->> Leasing: Contact
    Leasing -->> Core: Contact (housingWaitingList)

    break when Contact is not found
        Core -->> LeasingTeam: 404 applicant-not-found
    end
    break when Contact has no housingWaitingList
        Core -->> LeasingTeam: 403 not-in-housing-queue
    end

    par Get Application Profile
        Core ->> Leasing: Get Application Profile
        Leasing ->> OneCoreDB: Get Application Profile
        OneCoreDB -->> Leasing: Application Profile
        Leasing -->> Core: Application Profile
    and Get Apartment Info
        Core ->> PropertyMgmt: Get Apartment Rental Property Info
        PropertyMgmt ->> XPandDB: Get Apartment
        XPandDB -->> PropertyMgmt: Apartment
        PropertyMgmt -->> Core: Apartment Info (roomTypeCode)
    end

    break when Application Profile is not found
        Core -->> LeasingTeam: 403 application-profile-not-found
    end
    break when either read fails otherwise
        Core -->> LeasingTeam: 500 internal-error
    end
    break when adults + children exceed the limit for the room type
        Core -->> LeasingTeam: 403 too-many-residents
    end

    Core ->> Leasing: Get Applicant for Listing
    Leasing ->> OneCoreDB: Get Applicant by Contact and Listing
    OneCoreDB -->> Leasing: Applicant, if one exists
    Leasing -->> Core: Applicant or 404

    alt No existing Application
        Core ->> Leasing: Create Application (Active, Additional)
        Leasing ->> OneCoreDB: Insert Applicant
        alt Inserted
            OneCoreDB -->> Leasing: Created
            Leasing -->> Core: 201
            Core -->> LeasingTeam: 201
        else Unique ContactCode + ListingId index rejects the insert (concurrent duplicate)
            OneCoreDB -->> Leasing: Unique violation
            Leasing -->> Core: 409
            Core -->> LeasingTeam: 409 already-applied
        else Other failure
            Core -->> LeasingTeam: 500 internal-error
        end
    else Existing Application was Withdrawn (by user or manager)
        Core ->> Leasing: Set Applicant Status Active
        Leasing ->> OneCoreDB: Update Applicant
        OneCoreDB -->> Leasing: Updated
        Leasing -->> Core: Result
        Core -->> LeasingTeam: 200
    else Existing Application has any other status
        Core -->> LeasingTeam: 409 already-applied
    end

    note over Core,Communication: On every 500, Core also notifies the dev team<br/>via Communication. 4xx outcomes are logged at warn only.
```
