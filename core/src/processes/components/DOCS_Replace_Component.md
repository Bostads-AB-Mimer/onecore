# Replace Component (Utbytt)

`POST /processes/replace-component` replaces a component marked Utbytt on a work order: the old component is deinstalled on `installationDate` and a new component of the same subtype is installed in the same space from that date. Error bodies are `{ error: code, reason }`.

## Flowchart

```mermaid
flowchart TD
A[Start] --> B{Core body valid?<br/>exactly one of modelId and modelName}
B -->|No| E400V[400 validation-error]
B -->|modelId| P
B -->|modelName| C(Get old component)
C -->|Not found| E404C[404 component-not-found]
C -->|Upstream error| E500I[500 internal-error]
C --> D(Find model by exact name<br/>within the old subtype)
D -->|Found| P
D -->|Lookup error| E500I
D -->|Not found| F{All model fields given?}
F -->|No| E400M[400 missing-model-fields<br/>with missingFields]
F -->|Yes| G(Create model under the old subtype)
G -->|Rejected| E400V
G -->|Failed| E500MC[500 model-creation-failed]
G -->|Created| P

P(Property: POST /components/id/replacements) --> PV{Property body valid?}
PV -->|No| E400V
PV --> PC{Component exists?}
PC -->|No| E404C
PC --> T

subgraph T [One property transaction]
  T1{REPLACED event for this<br/>component and work order?}
  T1 -->|Yes, linked to a new component| R200[200 stored replacement<br/>alreadyApplied true]
  T1 -->|Yes, a renewal without link| E409[409 conflicting-event]
  T1 -->|No| T2{Model exists?}
  T2 -->|No| E404MO[404 model-not-found]
  T2 -->|Other subtype| E400S[400 model-subtype-mismatch]
  T2 --> T3{Active installation?}
  T3 -->|No| E404N[404 no-active-installation]
  T3 -->|Date before it| E400D[400 date-before-installation]
  T3 --> T4{Close it, still open?}
  T4 -->|Closed concurrently| E404N
  T4 --> T5(Create new component, its installation<br/>orderNumber = sourceId, and REPLACED + INSTALLED events)
end

T5 -->|Committed| R201[201 replacement<br/>alreadyApplied false]
T5 -->|Unique index violation P2002:<br/>a concurrent request won| L{Look up stored event again}
L -->|Stored replacement| R200
L -->|Renewal row| E409
P -->|Other error or network failure| E500I
```

## Notes

- No compensation is needed: a model created on the modelName path is reusable, and the replacement itself is one transaction.
- A repeat of the same request returns the stored replacement with 200, so a retry after an unknown outcome is safe.
