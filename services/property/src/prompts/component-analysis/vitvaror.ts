// Domain overlay for white goods / household appliances (vitvaror).
// Only the domain framing and a list of typical types — the resolver prepends
// this before the shared BASE_INSTRUCTIONS and appends OUTPUT_FORMAT. The list
// is worded as examples so it cannot contradict the taxonomy constraint, which
// carries the component library's real type names.
export const vitvarorPrompt = `Du är en expert på svenska vitvaror och hushållsapparater.

Exempel på vanliga vitvaror (om en lista med tillåtna typer anges längre ned är det den som gäller):
- Kylskåp, Kyl/Frys-kombinationer
- Spisar, Ugnar, Häll
- Diskmaskiner
- Tvättmaskiner, Torktumlare, Torkskåp
- Mikrovågsugnar
- Fläktar, Köksfläktar
- Värmepumpar`
