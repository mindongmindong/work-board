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
   "asks": [],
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
- `name` (optional): the card's short name on the 3D office name tags (with its number and step; the 2D office shows number and step only), about 8 letters, e.g. 「회원 목록」. Without it the board cuts `title` at its 「:」 or 「 · 」, then to whole words, which can read oddly, so give one when the title is long.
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
  Only `code`, `screen` and `tool` follow their PRs. A check that began after the card was last put on a step puts it on
  검사, each check once: a card you or its worker set back to 고치기 stays there until a new check runs. The card is on 합침
  when all its PRs are merged (one given up does not count) and the one merged last went into a branch of `envs`; no words
  on the card change that. New work on it after the merge shows as soon as its worker reports a step before 검사
  (`[고치기]`), or you write that `phase`; its PR need not be there yet. `[검사]` alone leaves it on 합침. When that work
  ends without a new PR, write `"phase": "합침"`. A folder's PR goes
  to the card of the worker still at work there, the one started last when there are several. A PR that is on a card,
  finished or not, goes to no other card by itself: for a PR that several cards share, write its number on each.
  An order you send does not move the step: when the person approved a mock, write `"phase": "고치기"` yourself (or the
  worker reports `[고치기]`). The server writes `phase_at` (when `phase` was set, also by your
  hand), `again` (when work went on after a merge), `noted` (a worker's words now in `short`),
  `checked` (the check counted for each PR) and `merged` (the branch each ended PR went into, and when): keep
  them on the card.
  `tool` has no 합침: its merge is the end, so the server sets the card `done` when all its PRs are merged. Choose `tool` when the
  change reaches no environment a person uses (only developers run it); choose `code` when it waits for a deploy.
- `phase` (while `run` or `ready`): one of the card's kind's middle steps. Without it a `run` card sits on its kind's working
  step (code 고치기, screen 시안, local 만들기, research 조사, deploy DB). Worker reports set it too.
- `asks`: what the person must choose, one entry per question (several to a card):
  `[{"id": "layout", "q": "회원 목록 화면을 어느 안으로 만들까요?", "options": [...], "why": "…", "compare": "/f/…", "rec": "A"}]`.
  `id` a short name of your own (missing: `q1`, `q2` … by order, and then an answer finds the question by its words
  alone, since those names move when one before goes); `q` the question alone, one line; `options`, `why`,
  `compare` as below. **Every question you put to the person goes here**: the board's buttons come only from `asks`. A
  question written only in your answer (a 「정할 것」 heading with numbered lines) gets no buttons, and the Stop hook that
  copies your answer (`mirror-hook.py`) tells you so in one line and keeps the turn open: put them in `asks` then.
  Cards with open questions show in the 결정함 (the office's 사장 desk); every count (사장 desk, 확인할 것, chat list,
  the 정할 것 tray) is the number of open questions.
- `options` (optional, per question): the choices as `[{"v": "A", "label": "할 일 먼저", "img": "/f/…/a-1440.png", "href": "/f/…", "rec": true}]`.
  `v` (or `key`) is the short name sent back; `label` a few words; `img` a small picture shown above the choice (a capture
  of that option; two or more open side by side, large); `href` a page of that option alone; `rec` marks the recommended
  one (or `"rec": "A"` on the question). Without `options` the board reads the choices from `q` when it is written as
  「안 A(…) / 안 B(…)? 추천: B」 or 「제목: A …(추천) / B …」, and otherwise shows the text, with 「추천대로 해」 when it
  says 「추천: …」.
- `why` (optional, per question): the reasons, one or two lines (newlines allowed). Shown whole, never cut.
- `compare` (optional, per question): the comparison page (지금 vs 안), opened in the board's modal by 「비교 보기」.
- `decide` · `options` · `why` · `compare` on the card itself: the older one-question form. Still read, as one question
  with the id `""` (also when `asks` is an empty list); write new questions in `asks`. When you add `asks` to a card
  whose `decide` is still open, move that question into `asks` too: once `asks` holds a question, `decide` is no longer shown.

  A question shows in one tray above the chat's input (all cards' in 전체, the card's own in its room) and in the 결정함.
  A press is held five seconds (되돌리기), then reaches you, never the card's worker, as an `[현황판] N번:` message:

  ```
  [현황판] 112번: 결정 A(할 일 먼저)          ← subject
  현황판에서 사용자가 결정함 · 112번 「전자결재 홈 시안」
  정할 것: 홈 첫 화면을 어느 안으로 할까요?     ← the question's q
  고름: A                                    ← the option's v (「다르게」 for written words, then 「말: …」)
  이름: 할 일 먼저                            ← its label
  추천과 같음: 예
  ```

  보류 and 추천대로 해 come as 「정할 것: <q> / 단추: 보류」. Words written in the answer band (「답 쓰기」, or a short
  word in 전체 sent as the answer to one question) come as 「고름: 다르게 / 말: …」. The server keeps the question's
  `q` and `id` on the answer, so the board puts that one question away (the card's other questions stay) until you write
  a new one. Drop a question from `asks` once you have acted on it. To ask an answered question again (new options, the
  same words), give it a new `id`: the same `id` and words read as answered already and show no buttons. An answer carries the question's words as the person
  saw them: when you changed or dropped that question after the press, the board does not pass the answer on and asks
  the person to look again; a question already answered takes no second answer. Written answers come whole, with
  their pictures (「그림: <path>」 lines).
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
  Links are also the card's outputs: chat.js `drawCard` lists them at the head of the card's room, the newest first, with
  `state`, `decide` and `short` (so keep `short` to one line and `decide` to the question plus 추천). Only what the user
  reads shows there: a link labelled `지시서…` (a worker brief) or marked `"team": true` (lead/worker working notes) stays
  on the card but not in that list. Optional per link: `"by"` — who made it (`"팀장"` or the worker's name; default the
  card's worker, else 팀장) — and `"at"` — when it was made (else the time the server first saw the href, kept in
  `outputs.json`). Give each new output its own href so it shows as new. The same list fills the office's 서류함 (2D seat,
  3D crate) unless the machine's `config.json` says `"cabinet": false`.
- `env` (optional): an environment name from `config.json` `envs` for deploy cards; they show in the 배포 환경 column.
- `hidden` (written by the board, `POST /hide`): the person put this `done` card out of sight. Never delete a hidden card
  and never set or clear `hidden` yourself; keep it when you rewrite the card. Moving the card out of `done` shows it again.
- `since`: when `state` last changed. Update it whenever you change `state`.
- Optional top-level `now`: `{"steps": [{"pr": 123}, {"worker": "login-fix"}]}` (`dispatch` in orca mode) — the steps
  before a staging deploy; the server marks a step `done` when its PR merges or its worker reports done, and the
  waiting environment's column turns done when all are.

Keep the board current: add a card when work starts, update `short` when something changes, move it to `done` when finished.

`config.json` `envs` lists where branches land, e.g.
`[{"branch": "develop", "name": "dev"}, {"branch": "release/", "name": "staging", "waits": true}]`. A card without
a `pr` counts as merged when your `short`, or a part of it after 「·」 or a comma, starts with 「<name> 배포」 (or
「<waiting name> 전」, 「develop 합침」, 「운영」); a worker's words there do not count. A card with a `pr` goes by its PRs.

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
Once your PR is up, a report has [검사] at the very front (the board reads only the first tag);
[고치기] there only while you change the code again.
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
Once your PR is up, a report has [검사] at the very front (the board reads only the first tag);
[고치기] there only while you change the code again.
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

A command or text the person should copy goes in a ``` block of its own, also inside a list: the board draws it as a box
with a copy button. Put `sh` after the marks when it is a shell command: with the board's terminal on (config.json
`"terminal"`), the box can also put it on the terminal's input line; the person reads it and presses Enter.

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
The helpers (sub-agents) of the lead and of the workers show the same way in the office: the `description` you gave the
helper, what it does now, how long, and 하는 중 · 끝남 · 멈춤; pressed, what it did (GET `/helper-log?of=lead|<dispatch>&id=<helper>`).
So write a helper's `description` in the person's language: an English one is left out.
