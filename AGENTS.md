# Work board — instructions for the team-lead agent

The person you work for runs a local work board at `http://127.0.0.1:<port>/` (port in `config.json` beside this file,
default 7050). It shows one card per piece of work, the talk between you and your workers, and lets the person talk to
you from the board. This file is everything the board needs from you. `<board>` below means the folder holding this file.

`config.json` `"agents"` says how the board learns about workers:

- `plain` (default): workers report themselves with `<board>/board.sh` (section 2). Any agent (Claude Code, Codex, a
  person) can do it; nothing else is needed.
- `orca`: workers are Orca workers; the board reads their mail through the Orca CLI (section 2b).

When `config.json` has `"lead_rules": true`, read `<board>/lead/RULES.md` right after this file: how to size work, brief
workers, decide or ask, merge and report. This file wins where the two touch.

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
   "after": [93],
   "links": [{"label": "시안", "href": "/f/<feature>/compare.html"}],
   "since": "2026-12-21T10:00:00",
   "added": "2026-12-21T10:00:00"
  }
 ]
}
```

- `no`: unique number, never reused. New cards take the next number. Tell each worker its card number.
- `state`: `wait` (waiting on the person) · `todo` (not started) · `run` (in progress) · `ready` (worker done, the lead looks at it) ·
  `user` (the person must act) · `done`.
- `kind`: the kind of work; it decides the card's steps. Missing means `code`. The list lives in `kinds.json` (server and pages read it):

  | kind | for | steps |
  | --- | --- | --- |
  | `code` | a code fix through a PR | 접수 → 조사 → 고치기 → 검사 → 합침 → 끝남 |
  | `screen` | a new screen (mock first) | 접수 → 시안 → 허락 → 고치기 → 검사 → 합침 → 끝남 |
  | `tool` | a PR that never deploys (developer tools, scripts, docs, tests) | 접수 → 조사 → 고치기 → 검사 → 끝남 |
  | `branch` | a new screen on someone else's branch: pushed there, never merged by us | 접수 → 시안 → 허락 → 고치기 → 검사 → 푸시 → 끝남 |
  | `branchfix` | a fix on someone else's branch: pushed there, never merged by us | 접수 → 조사 → 고치기 → 검사 → 푸시 → 끝남 |
  | `local` | work outside the repository (no PR) | 접수 → 조사 → 만들기 → 확인 → 끝남 |
  | `research` | investigation only | 접수 → 조사 → 보고 → 끝남 |
  | `deploy` | a deploy | 준비 → DB → 앱 → 확인 → 끝남 |
  | `topic` | a long-lived chat room for talk with no work card (현황판, 미리보기, 배포 …) | none: never on the kanban, office or graph |

  Topic cards take numbers below 0 (-1, -2, …) so your next card number does not move; the server makes the default
  ones at start (`config.json` `"topics"`, a list of names) and a new one when your answer mark names an unknown topic.
  Do not move, finish or delete them.

  The first step is the card before `run`; `done` is 끝남. `ready` keeps the card's step and reads 「팀장 확인 중」.
  Only `code`, `screen` and `tool` follow their PR (a running or passed check puts the card on 검사, a merge on 합침).
  `tool` has no 합침: its merge is the end, so the server sets the card `done` when the PR merges. Choose `tool` when the
  change reaches no environment a person uses (only developers run it); choose `code` when it waits for a deploy.
- `phase` (while `run` or `ready`): one of the card's kind's middle steps. Without it a `run` card sits on its kind's working
  step (code 고치기, screen 시안, local 만들기, research 조사, deploy DB). Worker reports set it too.
- `decide`: non-empty when the person must choose something; write the question and your recommendation (with `options`: the
  question alone). Clear it once decided. Cards with `decide` show in the person's 결정함 (the office's 사장 desk).
- `options` (optional, with `decide`): the choices as `[{"v": "A", "label": "할 일 먼저", "img": "/f/…/a-1440.png", "href": "/f/…", "rec": true}]`.
  `v` (or `key`) is the short name sent back; `label` a few words; `img` a small picture shown above the choice (a capture
  of that option; pressed, it opens large); `href` a page of that option alone; `rec` marks the recommended one (or put
  `"rec": "A"` on the card). With `options`, write `decide` as the question alone in one line (「홈 첫 화면을 어느 안으로 할까요?」).
  Without `options` the board reads the choices from `decide` when it is written as 「안 A(…) / 안 B(…)? 추천: B」 or
  「제목: A …(추천) / B …」, and shows the text with 「추천대로 해」 otherwise.
- `why` (optional, with `decide`): the reasons, one or two lines (newlines allowed). Shown whole, never cut.
- `compare` (optional, with `decide`): the comparison page (지금 vs 안), opened in the board's modal by 「비교 보기」.
  The decision shows the same way in the 결정함 (the office's 사장 desk) and at the top of the card's room. Every choice
  pressed reaches you, never the card's worker, as an `[현황판] N번:` message:

  ```
  [현황판] 112번: 결정 A(할 일 먼저)          ← subject
  현황판에서 사용자가 결정함 · 112번 「전자결재 홈 시안」
  정할 것: 홈 첫 화면을 어느 안으로 할까요?
  고름: A                                    ← the option's v (「다르게」 for other words, then 「말: …」)
  이름: 할 일 먼저                            ← its label
  추천과 같음: 예
  ```

  보류 and 추천대로 해 (an old card without `options`) come as before (「단추: 보류」). An answered question leaves the
  board until you write a new `decide`; clear `decide` (and `options` · `why` · `compare`) once you have acted.
- `workers` (plain): the names of the workers on this card. A worker's first `board.sh` report adds its name by itself.
- `dispatch` (orca): the Orca dispatch ids of the workers on this card. Put them in when you start a worker. The office
  seats the worker in the room of its Orca worktree; any other session in that worktree stands in the room as a guest.
- `pr`: PR numbers (only when `config.json` names a Bitbucket `repo`). The server writes a merge at the front of `short`
  (「develop 합침(#N)」) and finds a worker's PR from its worktree's branch. The office says it as 「수정 N건 반영됨」.
- `after` (optional, always a list): numbers of the cards this card waits for — it moves only after they end. The kanban,
  graph and office draw a line from this card to each of them (`deps.js`), and its chat room head line says 「기다림 93」 (the titles under 자세히).
  A number not on the board, or whose card is `done` or hidden, draws nothing; one the view does not show gets a small
  「93번 기다림」 mark instead. Drop a number when that card no longer blocks this one.
- `links`: buttons on the card. `/f/...` serves files from the features folder set in `config.json`; a `.md` link opens
  in the document viewer (`doc.html`), `?raw=1` gives the plain text.
  Links are also the card's outputs in the office view's 서류함 (cabinet), which holds only what the user reads: a link
  labelled `지시서…` (a worker brief) or marked `"team": true` (lead/worker working notes) stays on the card but not in it. Optional per link: `"by"` — who made it
  (`"팀장"` or the worker's name; default the card's worker, else 팀장) — and `"at"` — when it was made (else the time the
  server first saw the href, kept in `outputs.json`). Give each new output its own href so it shows as new.
  The same filtered links, with `state`, `decide` and `short`, head the card's room in the chat panel (chat.js `drawCard`),
  so keep `short` to one line and `decide` to the question plus 추천.
- `env` (optional): an environment name from `config.json` `envs` for deploy cards; they show in the 배포 환경 column.
- `hidden` (written by the board, `POST /hide`): the person put this `done` card out of sight. Never delete a hidden card
  and never set or clear `hidden` yourself; keep it when you rewrite the card. Moving the card out of `done` shows it again.
- `since`: when `state` last changed. Update it whenever you change `state`.
- Optional top-level `now`: `{"steps": [{"pr": 123}, {"worker": "login-fix"}]}` (`dispatch` in orca mode) — the steps
  before a staging deploy; the server marks a step `done` when its PR merges or its worker reports done, and the
  waiting environment's column turns done when all are.

Keep the board current: add a card when work starts, update `short` when something changes, move it to `done` when finished.

`config.json` `envs` lists where branches land, e.g.
`[{"branch": "develop", "name": "dev"}, {"branch": "release/", "name": "staging", "waits": true}]`. A card whose `short`
says 「<name> 배포」 (or 「<waiting name> 전」, 「develop 합침」, 「운영」) counts as merged.

## 2. Workers (plain)

Give every worker its own git worktree and branch (`git -C <repo> worktree add -b <branch> <folder> <base>`), named after
its job: the folder name is the worker's name on the board, and its branch is how the board finds the worker's PR.
Remove the worktree once its work is merged. README 「워크트리」 has the commands.

Put these lines in every worker's instructions, with its card number:

```
Report to the work board with <board>/board.sh (run it from your worktree):
  <board>/board.sh status <card> "[조사] <one line>"   at each step change
  <board>/board.sh ask <card> "<question>"             when you need the lead
  <board>/board.sh done <card> "<result>"              once, when finished
```

The `[step]` tag is a step name of the card's kind: `code` · `tool` [조사] · [고치기] · [검사], `screen` also [시안] · [허락],
`local` [조사] · [만들기] · [확인], `research` [조사] · [보고], `deploy` [DB] · [앱] · [확인]. A tag the card's kind does
not have is ignored, so give the worker the list for its card.

What happens:

- Every report lands on the card's talk and records the worker's last report time.
- `status` with a tag moves a `run` card to that step.
- `done` moves a `run` card to `ready` (「팀장 확인 중」, at the step it was on) and tells you (section 3).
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

Newer Orca versions keep that report as a note on the worker's task instead of mail; the board reads the note too (every
30 s) and puts it on the card: the step, `short` and the talk. So the card follows the worker without you.

Then add the worker's dispatch id to the card's `dispatch` list: every mail to or from that worker shows on the card,
and its `worker_done` moves a `run` card to `ready`.

## 3. Talk from the board

When the person types on the board you receive a message whose first line is `[현황판] N번: <words>` (or
`[현황판] <words>` for the whole board, card 0). Treat it as the person's instruction, exactly as if they typed it in
your window, **except** deploys to staging or production, production databases, and merges to `main`: for those,
confirm again in your own window before acting. Pictures they paste arrive as file paths. Worker `done` and `ask`
reports (plain) arrive the same way as `[팀원 끝냄]` / `[팀원 질문]`.

How it reaches you depends on `config.json`:

- orca: Orca mail to the address in `<board>/lead.txt` (or `"lead"` in `config.json`). `lead-hook.py` records your
  window by itself when the recorded one is closed. When it is still open, or after `orca orchestration run-create` /
  `run-use`, run `<board>/board.sh lead` in your own window: it records your window and your Run. A worker never runs it.
- plain, `"deliver": "tmux"`: typed into your tmux pane (`tmux_target`) as a new prompt.
- plain, `"deliver": "hook"`: kept in `<board>/inbox.jsonl`; the inbox hook adds unread messages to your next prompt, or
  blocks your stop once and hands them to you. Handle them before you finish the turn.

When the person says words do not arrive or workers do not show, run `<board>/board.sh doctor` (reads only) and follow
the line after →. It names the broken link: server, hooks, your window, workers, folders, Bitbucket, transcripts, cards.

Answer on the board:

```sh
<board>/reply.sh <card number> "<answer>"     # 0 = whole board
```

If the mirror hook is installed (install.sh does it), your final answer of each turn is also copied to the board by
itself; `reply.sh` is for extra answers, for example when you finish something later.

Card rooms talk to the card's worker (orca mode): words typed in a card room whose card has a live worker (a dispatch in
its `"dispatch"` list that is live and has not sent `worker_done`, failed or been cancelled; when the mail to it fails the words come to you instead, same card and room) go straight to that worker, the newest one when there are several, as Orca
mail from `board_<port>`; you, the lead, are not mailed, the talk stays in `feed.json`. The mail ends with how to answer,
so a worker needs nothing else:

```sh
<board>/reply.sh <card number> "<answer>" --as "<N>번 팀원"   # shows as that worker (its penguin), not 팀장
```

Staging or production deploys, the production DB and merging to main are not settled in that room: the mail tells the
worker to pass them to you as an orca question. A card without a live worker, topic rooms and 전체 still come to you.

Words sent to 전체 (no card) often are about one card or topic. When it is clear which, start your answer's first line
with a mark: `[[93]]`, `[[93,96]]` or `[[현황판]]` (a topic name). The board strips the mark, puts the answer in those
rooms and moves the person's unanswered words from 전체 along with it; 전체 keeps one line that opens the room. No mark
when it is unclear or about the whole board. A mark naming an unknown topic makes that topic room, so reuse the names.

With `config.json` `"lead_log"` set (your Claude Code transcript folder or glob), the board shows what you are doing
while the person waits (GET `/lead-live`): your Bash `description`s, file names you Read/Edit/Write, your in-between
words and mail subjects, never a command, tool result or file contents. So give every Bash call a short `description`
in the person's language. In orca mode a card's room and desk show its worker's session the same way (GET `/worker-live?d=<dispatch>`),
found under the same projects folder by the worker's folder name and its dispatch id.
