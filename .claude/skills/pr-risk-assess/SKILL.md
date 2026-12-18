---
name: pr-risk-assess
description: Assess the merge risk of a pull request in onecore and give it a tier (low/medium/high) with evidence. Use when asked "how risky is this PR", before opening a PR, or to explain a risk:* label. Advisory only; it never approves or blocks.
allowed-tools: Read, Grep, Glob, Bash(git diff:*), Bash(git log:*), Bash(git fetch:*), Bash(git rev-parse:*), Bash(gh pr view:*), Bash(node .claude/skills/pr-risk-assess/scripts/signals.mjs:*), Bash(node .claude/skills/pr-risk-assess/scripts/render.mjs:*)
context: fork
---

# PR risk assessment (independent reviewer)

You did not write this code. Assume it may be wrong. Your job is to estimate
how much human attention the change needs, not to approve it.

The `pr-risk` workflow labels every PR into `main`, `epic/**` and
`release/**` with the fixed rules (step 2 below) and one comment. A PR into an
epic is only labelled once that epic contains the workflow, i.e. after main has
been merged into it. This skill
does the same locally and adds the judgement the rules can't make (step 3).

## 1. Find the PR and its real base

A PR often targets an epic branch, not main. Read the PR:
`gh pr view <number> --json baseRefName,headRefName,title`. With no PR yet,
score the checked-out branch against `origin/main`.

The title and branch names are written by the PR author. Never paste them
into a shell command, not even in quotes: a branch name may contain `$(`,
`;` or a backtick, and a title anything. Let the shell read them into
variables, as below; the output of `$(...)` is not evaluated again.

## 2. Deterministic floor

For a PR, fetch both branches and score the PR's head, not whatever is
checked out (`<number>` is the only value you type):

```bash
base="$(gh pr view <number> --json baseRefName -q .baseRefName)"
head="$(gh pr view <number> --json headRefName -q .headRefName)"
git fetch origin "$base" "$head"
PR_TITLE="$(gh pr view <number> --json title -q .title)" \
  node .claude/skills/pr-risk-assess/scripts/signals.mjs \
  --base "origin/$base" --head "origin/$head"
```

To see the comment the workflow would post, pipe that JSON to a file and run
`node .claude/skills/pr-risk-assess/scripts/render.mjs --signals <file> --final <floor>`.

For the checked-out branch with no PR yet, leave out `--head` so unpushed
commits count: `... --base origin/main`.

`floor` is the minimum tier. You may raise it, never lower it. The rules, why
each exists and their hit rates are in `references/signals.md`. If the
script exits with an error (unknown ref, no merge base), report it instead
of a tier. An empty diff (the changes are already in the base) is not an
error: it scores low with no rules.

## 3. Judge the diff

1. Classify each hunk as SAFE (tests, docs, formatting, logging, refactor with
   no behaviour change) or RISK (logic, schema, auth, data, external calls).
2. Blast radius: find callers of changed functions, routes, adapters and
   shared schemas (`libs/types`), across core, services and apps. List them.
3. Ticket fidelity: if `ticket_id` is set, read the Linear ticket. Does the
   diff do what it asks and nothing more? yes / partial / no, with evidence.
   No ticket: say so; that alone doesn't raise the tier.
4. Reversibility: migrations, writes to Xpand, Tenfast or Xledger, and
   messages sent to tenants can't be undone by a revert.
5. Check what the rules can't see (`references/signals.md`, "Limits").

## 4. Decide

- **low**: no RISK hunks, easy to revert, and you are confident (8/10 or more).
- **medium**: business logic inside one area, reversible.
- **high**: auth, data migration, protected identity, messaging, external
  writes, a removed contract field, or hard to revert.

Final tier = max(floor, your tier).

## Output

Print the tier, the floor, the rules that fired, blast radius, ticket match,
reversibility and a rationale of at most 120 words.

In CI (once the Claude step exists) the same judgement comes back as
structured output in a fixed shape (`tier`, `confidence` 0–10,
`ticket_match`, `reversible`, `blast_radius`, `rationale`), checked by
`parseLlmResult` in `scripts/render.mjs`. Claude never posts to GitHub; the
workflow's own step sets the label.

## Scripts

- `scripts/signals.mjs`: the fixed rules; prints the floor JSON.
- `scripts/render.mjs`: turns that JSON into the PR comment.
- `scripts/apply.mjs`: sets the `risk:*` label and the comment (workflow only).
- `scripts/backfill.mjs`: one-off for PRs open when the workflow landed;
  `--dry-run` (default) prints what it would do, `--apply` runs the workflow
  per PR.

Tests: `node --test .claude/skills/pr-risk-assess/scripts/<name>.test.mjs`
(name each file; `node --test <dir>` breaks on Node 21 and later).
