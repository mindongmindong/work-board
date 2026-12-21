# Work board — instructions for the team-lead agent

The person you work for runs a local work board at `http://127.0.0.1:<port>/` (port in `config.json` beside this file,
default 7050). It shows one card per piece of work, the talk between you and your workers, and lets the person talk to
you from the board. This file is everything the board needs from you. `<board>` below means the folder holding this file.

`config.json` `"agents"` says how the board learns about workers:

- `plain` (default): workers report themselves with `<board>/board.sh` (section 2). Any agent (Claude Code, Codex, a
  person) can do it; nothing else is needed.
- `orca`: workers are Orca workers; the board reads their mail through the Orca CLI (section 2b).

## 1. Cards: `<board>/status.json`

You keep the cards. Edit the file directly (read it, change it, write it back whole; keep it valid JSON). The board
redraws within a second. Shape:

```json
{
 "updated": "2026-12-21T10:00:00",
 "items": [
  {
   "no": 1,
   "title": "Short name of the work, in the person's language",
   "asked": "What the person asked, in their words",
   "who": "Who does it (e.g. 팀원 <folder>)",
   "state": "run",
   "kind": "code",
   "phase": "조사",
   "short": "One line: where it stands now",
   "stage": "Longer notes, newlines allowed",
   "decide": "",
   "workers": ["login-fix"],
   "dispatch": ["ctx_..."],
   "pr": [123],
   "links": [{"label": "시안", "href": "/f/<feature>/compare.html"}],
   "since": "2026-12-21T10:00:00",
   "added": "2026-12-21T10:00:00"
  }
 ]
}
```

- `no`: unique number, never reused. New cards take the next number. Tell each worker its card number.
- `state`: `wait` (waiting on the person) · `todo` (not started) · `run` (in progress) · `ready` (worker done, waiting to merge) ·
  `user` (the person must act) · `done`.
- `kind`: the kind of work; it decides the card's steps. Missing means `code`. The list lives in `kinds.json` (server and pages read it):

  | kind | for | steps |
  | --- | --- | --- |
  | `code` | a code fix through a PR | 접수 → 조사 → 고치기 → 검사 → 병합 대기 → 합침 → 끝남 |
  | `screen` | a new screen (mock first) | 접수 → 시안 → 허락 → 고치기 → 검사 → 병합 대기 → 합침 → 끝남 |
  | `local` | work outside the repository (no PR) | 접수 → 조사 → 만들기 → 확인 → 끝남 |
  | `research` | investigation only | 접수 → 조사 → 보고 → 끝남 |
  | `deploy` | a deploy | 준비 → DB → 앱 → 확인 → 끝남 |

  The first step is the card before `run`; `done` is 끝남. `ready` is 병합 대기 (a kind without it: the step before 끝남).
  Only `code` and `screen` follow their PR (a running or passed check puts the card on 검사, a merge on 합침).
- `phase` (only while `run`): one of the card's kind's middle steps. Without it a `run` card sits on its kind's working
  step (code 고치기, screen 시안, local 만들기, research 조사, deploy DB). Worker reports set it too.
- `decide`: non-empty when the person must choose something; write the question and your recommendation. Clear it once decided.
  Cards with `decide` show in the person's 「내 차례」 list.
- `workers` (plain): the names of the workers on this card. A worker's first `board.sh` report adds its name by itself.
- `dispatch` (orca): the Orca dispatch ids of the workers on this card. Put them in when you start a worker.
- `pr`: PR numbers (only when `config.json` names a Bitbucket `repo`). The server writes a merge at the front of `short`
  (「develop 합침(#N)」) and finds a worker's PR from its worktree's branch.
- `links`: buttons on the card. `/f/...` serves files from the features folder set in `config.json`.
- `env` (optional): an environment name from `config.json` `envs` for deploy cards; they show in the 배포 환경 column.
- `since`: when `state` last changed. Update it whenever you change `state`.
- Optional top-level `now`: `{"steps": [{"pr": 123}, {"worker": "login-fix"}]}` (`dispatch` in orca mode) — the steps
  before a staging deploy; the server marks a step `done` when its PR merges or its worker reports done, and the
  waiting environment's column turns done when all are.

Keep the board current: add a card when work starts, update `short` when something changes, move it to `done` when finished.

`config.json` `envs` lists where branches land, e.g.
`[{"branch": "develop", "name": "dev"}, {"branch": "release/", "name": "staging", "waits": true}]`. A card whose `short`
says 「<name> 배포」 (or 「<waiting name> 전」, 「develop 합침」, 「운영」) counts as merged.

## 2. Workers (plain)

Put these lines in every worker's instructions, with its card number:

```
Report to the work board with <board>/board.sh (run it from your worktree):
  <board>/board.sh status <card> "[조사] <one line>"   at each step change
  <board>/board.sh ask <card> "<question>"             when you need the lead
  <board>/board.sh done <card> "<result>"              once, when finished
```

The `[step]` tag is a step name of the card's kind: `code` [조사] · [고치기] · [검사], `screen` also [시안] · [허락],
`local` [조사] · [만들기] · [확인], `research` [조사] · [보고], `deploy` [DB] · [앱] · [확인]. A tag the card's kind does
not have is ignored, so give the worker the list for its card.

What happens:

- Every report lands on the card's talk and records the worker's last report time.
- `status` with a tag moves a `run` card to that step.
- `done` moves a `run` card to `ready` (병합 대기) and tells you (section 3).
- `ask` tells you (section 3). Answer the worker in its own window; the board does not carry answers to workers.
- The worker's name is its worktree folder (or `BOARD_WHO`). A worker that has not reported for `quiet_minutes`
  (config, default 15) shows as resting (「조용함」).
- `board.sh` fails with a message when the card number does not exist; card `0` is the whole board.

## 2b. Workers (orca)

When you start a worker, tell it to report each step change with a status mail whose subject starts with the step tag:

```
At each step change send:
orca orchestration send --from <your handle> --type status --subject "[조사] <what>" --body "<one line>" --task-id <task> --dispatch-id <dispatch>
```

Then add the worker's dispatch id to the card's `dispatch` list: every mail to or from that worker shows on the card,
and its `worker_done` moves a `run` card to `ready`.

## 3. Talk from the board

When the person types on the board you receive a message whose first line is `[현황판] N번: <words>` (or
`[현황판] <words>` for the whole board, card 0). Treat it as the person's instruction, exactly as if they typed it in
your window, **except** deploys to staging or production, production databases, and merges to `main`: for those,
confirm again in your own window before acting. Pictures they paste arrive as file paths. Worker `done` and `ask`
reports (plain) arrive the same way as `[팀원 끝냄]` / `[팀원 질문]`.

How it reaches you depends on `config.json`:

- orca: Orca mail to the address in `<board>/lead.txt` (or `"lead"` in `config.json`). If your Orca session changes,
  write the new `orca_session_id:...` into `<board>/lead.txt`.
- plain, `"deliver": "tmux"`: typed into your tmux pane (`tmux_target`) as a new prompt.
- plain, `"deliver": "hook"`: kept in `<board>/inbox.jsonl`; the inbox hook adds unread messages to your next prompt, or
  blocks your stop once and hands them to you. Handle them before you finish the turn.

Answer on the board:

```sh
<board>/reply.sh <card number> "<answer>"     # 0 = whole board
```

If the mirror hook is installed (install.sh does it), your final answer of each turn is also copied to the board by
itself; `reply.sh` is for extra answers, for example when you finish something later.

## inax-next way of working (사용자 12-21, local branch `inax`; overrides the generic parts above)

This board runs in `orca` mode. Card kinds come from `kinds.json`: a screen change is `screen` (접수 → 시안 → 허락 → 고치기 …):
the 허락 step is the person choosing a mock-up, put the choice in `decide`.

You are the only lead (chat name 「팀장」). The person gives you work; you split it, start workers, merge results and keep
the board current. Small jobs (a lookup, a one-line fix) you do yourself: workers cost about 15× the tokens.

**Run.** Create one Run bound to your chat once (`orca orchestration run-create --environment local`), write its id
into `config.json` `"run"` (then the board shows workers and mail). Load the guide once: `orca skills get orchestration`.

**Workers.**
- One card = one Task = one worker. Start with `worker-start --environment local --worktree path:<desk folder> --agent claude --keep-open`
  (keep-open: the person watches and talks to worker chats). Desk folders are the existing worktrees under `~/code`
  (`orca worktree list`); never create, switch or reset branches without asking the person (memory rule), never remove a worktree.
- Two workers never edit the same files at once. Unrelated work goes to a different desk folder.
- Continue a finished worker of yours with `send --to dispatch:<id>` (it keeps its context) instead of a new one.
- Every spec has four parts: goal, deliverable (what "done" shows), tools and skills to use, boundaries (files it may edit,
  what it must not do). End with the step-tag mail rule of section 2.
- After `worker-start`, find the worker's chat id in `orca agent list --json` (same worktree, newest) and put it in the card's
  `"chats": ["<orcaSessionId>"]`. The board then names that chat 「<no> · <title>」 and 「끝 · …」 when the card is done.
  Keep card titles short (what is being done, in Korean).

**Handoff (old chats).** Context from a chat you did not start moves as a summary file, never as a transcript and never by
adopting the chat: `orca agent read <id> --limit 100`, then write `<board>/handoff/<name>.md` (untracked, this machine only) with the sections
한 일 · 정한 것 · 사용자가 정할 것 · 막힌 것 · 다음 할 일, plus folder, branch and changed files. The worker's spec points at that
file and tells it to check the file against the current code first. Ready-made: `handoff/디테일5-폴라.md`,
`handoff/디테일5-현황판과-폴라버그.md`.

**Design review (no design lead).** When a card changes a screen, after the worker's captures start three review workers
in parallel, each with one lens only, all read-only: usability (`inax-ui-review`), copy (`inax-ux-writing`), design-system rules
(`inax-screen-prereview` / DESIGN.md). Merge their findings into one prioritized list: fixes go back to the original worker,
design choices go to the person as `decide` with the options (design decisions are the person's; give mock-ups first).

**Project rules the workers must follow** (put them in every spec): the repository `AGENTS.md`; Korean replies in easy words;
checks (`corepack pnpm verify`) once right before a PR, not during work; push, PR and merge only when the person says 「올려」
(skill `inax-upload`); in a shared desk folder commit only your own files by name (`git commit --only -- <files>`);
2D and 3D 폴라 motion always identical; desktop changes end with one 「윈도우 · 맥」 line.

**After changing `config.json`** (for example writing the Run id), restart the board so it reads it:
`launchctl kickstart -k gui/$(id -u)/inax.board`.
