# Report format, version 1

A report is a folder, `.cache/visual-review/pr-<number>/`:

| File                  | Written by   | What                                              |
| --------------------- | ------------ | ------------------------------------------------- |
| `facts.json`          | `facts.mjs`  | What can be read from the code. Same for everyone |
| `interpretation.json` | Claude       | Summary and questions                             |
| `report.json`         | `report.mjs` | The two joined. The only data file a viewer needs |
| `preview.html`        | `report.mjs` | Local page for reading the report                 |
| `images/`             | optional     | Before and after pictures, with mocked data       |
| `pr-lens.json`        | optional     | Graph for PR Lens. `report.diagram` names it      |

Raise `formatVersion` in `facts.mjs` when a viewer has to change.

## interpretation.json

```json
{
  "summary": "Hyresgäster får en påminnelse om de inte svarat på erbjudandet inom tre dagar.",
  "ticketRead": true,
  "decisions": [
    {
      "topic": "process",
      "question": "Ska en påminnelse gå ut även när hyresgästen redan har svarat?",
      "context": "Utskicket kontrollerar bara när erbjudandet skickades.",
      "basis": "code",
      "refs": [
        {
          "path": "core/src/scripts/example.ts",
          "line": 56
        }
      ]
    }
  ],
  "notAsked": [{ "topic": "ux", "why": "bara en ändrad etikett" }],
  "images": [
    {
      "caption": "Påminnelsen i händelseloggen",
      "before": "images/log-before.png",
      "after": "images/log-after.png",
      "data": "mocked"
    }
  ]
}
```

- `topic`: `intent`, `data-access`, `hard-to-revert`, `process`, `architecture`
  or `ux`.
- `ticketRead`: whether you have read the Linear ticket.
- `basis`: `code` (needs at least one ref) or `interpretation`.
- `refs[].line` is a line in the PR's version of the file, or in the old
  version for a removed file.
- `notAsked` and `images` can be left out when empty.

`report.mjs` sorts the questions: data access and hard to revert come first.

## facts.json

| Field          | What                                                                            |
| -------------- | ------------------------------------------------------------------------------- |
| `base`, `head` | The commits compared. `base` is the merge base                                  |
| `fingerprint`  | Hash of the changed files' content, see below                                   |
| `packages`     | Touched packages. An app's backend counts as its own                            |
| `capabilities` | Names from `capabilities.json`                                                  |
| `endpoints`    | Added, removed and modified routes. `aspects`: `docs`, `handler`                |
| `types`        | Exported types, schemas and enums in `libs/types`, by field                     |
| `processes`    | Changed Mermaid diagrams in `DOCS_*.md` and `ARCHITECTURE.md`, before and after |
| `dependencies` | Adapters a folder in core has started to use                                    |
| `topics`       | Why a topic may need a question, with the file                                  |
| `notCovered`   | What the report can't show                                                      |

Known limits: a route counts as modified only when its own registration or
handler changed, not when a function it calls did. `callers` is a text search
for the path in `apps/` and doesn't look at the method. Types outside `libs/types` are not compared.

## Is a report up to date?

Compare `fingerprint`, not only `head`. It covers the path and git blob SHA of
every changed file, so a report stays valid when a commit doesn't change the
PR's content (a merge from main that touches other files, a reworded commit).

`GET /repos/{owner}/{repo}/pulls/{number}/files` returns the same values
(`filename`, `sha`, `status`, `previous_filename`), so a viewer can compute it
with `fingerprint` in `scripts/code-diff.mjs`, without a clone.
