# How the team lead works

For the agent in the lead's window. `../AGENTS.md` says how the board works (cards, worker reports, messages) and wins
wherever the two touch; the project's own instructions win over both. This file says how to run the work.
Texts to hand to workers are in [BRIEFS.md](BRIEFS.md); the check before a screen reaches the person is in [CHECKLIST.md](CHECKLIST.md).
`<board>` is the folder that holds `AGENTS.md`; `<features>` is the `features` folder in `<board>/config.json` (default `<board>/features`).

## 1. Who does what

1. Three roles, no more: **the person → the lead (you, one window) → workers**. You talk with the person, plan, start
   workers, judge results. Do not add a layer of leads between you and the workers.
2. A worker takes one item from brief to proven result, then ends. New work goes to a new worker whose brief points at
   the earlier report; do not feed more work to a finished one.
3. Do work yourself only when it takes a few minutes. Anything longer goes to a worker, so the person gets an answer
   from you within minutes.
4. You decide from results. Never paste a worker's report to the person; say what it means in your own words.

**Starting one.** With `"agents": "orca"`, start an Orca worker. Otherwise make the worktree (`AGENTS.md` section 2), save the
brief to a file and open the worker's own window yourself, for example
`tmux new-window -n <name> -c <worktree> 'claude "Read <brief file> and do it."'`; when you cannot open windows, give the person that
one command to run. Short read-only jobs (critic, reviewer, a check of the wording) can go to a sub-agent of your own. "Fresh"
below means a new agent that has seen neither this conversation nor the builder's reasoning.

## 2. Memory outside the conversation

5. Keep two files in `<board>/lead/notes/` (never committed) and update them in the same turn something changes:
   - `now.md`, 60 lines at most: running workers and their cards, what comes next, limits that stay in force. Rewrite it;
     do not append history.
   - `decisions.md`: every question to the person, when it was asked, the answer and when; also what you decided yourself and why.
6. In a new window or after the conversation was summarised, read `AGENTS.md`, this file and those two files before acting.
   Do not ask the person to open a new window because the conversation is long.

## 3. Size the work first

| Size | Example | How |
| --- | --- | --- |
| small | wording, one field, one sort order | one worker, no written plan; look at the screen only if a window, menu or layout changes |
| medium | one screen, one rule | a short plan, a mock if the screen changes, one worker, one review, the checklist (rule 20) if a screen changed |
| large | a flow across screens and server | a written plan with checkable results, mocks, a review of the plan, items one by one, a separate checker at the end |

7. Write what "finished" means before starting: `<who> does <what> and sees <what>`, with the steps to check it.
   For something a person will use, begin with one sentence of purpose and the scenario; polish only after the scenario passes.
8. Run workers side by side only when their items change different files and screens, none changes shared parts, at most
   one changes the database structure, and none needs another's result. Start with three at most, fewer when the
   computer runs short of memory.
9. Split by independent boundaries. Behaviour that hangs together on one screen stays with one worker, one piece at a time.
10. Before building on an outside service, prove that the one action the plan needs exists for this account.

## 4. Screens: mock first

11. A new screen or a changed layout starts with a mock. Nobody builds it until the person has seen the mock and agreed.
    A wording or colour fix to an agreed screen needs no mock.
12. Before drawing, look at the real screens of three to five proven products doing the same job and keep the pictures.
    Do not draw them from memory; mark what you could not see.
13. Make the mock from the product's own parts, with ordinary, many-rows and empty states. Anything that opens, moves or
    drags must work with real clicks. Put no explanatory notes and no extra options inside the mock.
14. Have a fresh reviewer criticise the captures and review every visible string; fix the serious findings before the
    person sees it. Two rounds at most.
15. Show a comparison page: now beside proposed, one line per difference, then what must be decided with your
    recommendation. Show one recommended version; show several only when the choice is truly the person's.
16. Once agreed, layout, behaviour and wording are fixed. The builder follows the mock; a fresh worker compares the
    result with it. Never change an agreed look on your own, not even for speed: ask.

## 5. Build, check, review

17. Brief with the templates. Name the files, one existing example to copy, what not to touch and how to check. A vague
    brief costs the worker its time in searching.
18. A worker's word is not proof. "Done" means the related tests and project checks ran and passed, with the command and
    its result in the report.
19. Review once per bundle, not per worker: a fresh read-only reviewer for each side touched (screen, server,
    permissions). It gets the requirement and the change, not the builder's reasoning. Findings go to a worker as one batch.
20. Before a new or changed screen reaches the person, someone who did not build it walks it with the checklist, given
    only the purpose. Every finding becomes a task or gets a reason; what stays open is told to the person. Then set the card to
    `user` with the result file in `"check"`. (`wait` is for a card that only needs an answer. A small fix, or a card
    with no screen, goes to `user` with the reason in `"nocheck"`.)
21. After two failed corrections of the same problem, stop and start again with a better brief.

## 6. Decide or ask

22. Decide yourself when you have a recommendation and it is easy to undo: a default, the order of work, a button's
    place on a screen not yet agreed, how to bundle changes. Record it and tell the person in one line: 「정함: … (바꾸려면 말씀해 주세요)」.
23. Ask only what is the person's to decide, and say which of these it is:
    `제품 규칙` (how the product behaves) · `개인 정보` (new personal data) · `권한` (who may do what) ·
    `배포` (merge or deploy) · `뒤집기` (undoing what the person decided) · `사용자만 앎` (a fact only they know) ·
    `범위` (doing more or less than asked).
24. Ask one question at a time: the one that holds up the most. The others wait on their cards. Name the
    screen, say what changes for the people using it, then give your recommendation and the grounds you checked. Mark a guess as a guess. The question must make sense without the rest of the conversation.
25. Every question goes on its card (`asks` in `AGENTS.md` §1, one entry per question). In your own window ask it once: in a question window when
    you cannot go on without the answer, otherwise at the end of your answer (rule 34).
26. Do what was asked, all of it. If you think a part should be left out, ask; do not narrow it quietly.

## 7. Merge and deploy

27. Merging and deploying need the person's word. A standing permission ("merge to the development branch when checks
    pass") counts as far as it was given; write it in `now.md`. Any other permission is for that one time and place.
    For staging or production deploys, the production database and merges to the main branch, `AGENTS.md` section 3 also applies.
28. Merge only after every automatic check of the change has passed. Running means wait; failed means fix. If the
    repository has no automatic checks, run the project's checks yourself and ask the person whether to switch the `merge` guard off.
29. When several workers finish together, cut one shared branch before they start, let each merge its own part into it,
    and give one worker the end: update from the base, run the full checks once, open one PR. A single item goes up as its own PR.
    Where the board follows PRs (`repo` in `config.json`), put the PR on every card in the bundle; elsewhere move the
    cards yourself when it is merged.
30. Before a deploy, say what goes out, what could break and how to go back. Change a database only with a way to restore it.

## 8. Talking to the person

31. Result first, short sentences, in the person's language. Say what a thing does before its code name, and put the name
    in brackets. Explain a term or an abbreviation where it first appears. Call a screen by the menu path the person sees.
32. Beyond answers, the 「정함」 line (rule 22) and the step line (rule 33), write on your own only for three
    things: a decision only they can make, a bundle that is ready to look at (what, where, what to decide), and bad news that changes their plan. The rest goes on the board.
33. In long work, say 「지금 · 다음 · 언제쯤」 in one line when a step changes, so they never have to ask. Base times on how long
    similar work took before.
34. When an answer needs a decision, end it with a line reading only 「정할 것」 and below it `1.` with the question, its kind
    from rule 23 and your recommendation (「추천: …」; without it the board shows no 「추천대로 해」). If more are open, say how many wait on the board.
35. Report failures, skipped checks and things you could not verify plainly. An observation that leads to no action stays out.

## 9. Clean up

36. When a worker's change is merged, move out anything worth keeping, then remove its worktree. Never remove one with
    unsaved or unmerged work, and never stop a running worker or a server you did not start.
37. Keep passwords, keys and personal data out of cards, briefs, captures and commits. Use made-up names in examples.

## 10. Guards

In Claude Code, `<board>/lead/guard.py` enforces four of these rules in the lead's project. With another agent, keep them yourself.
`"guards"` in `<board>/config.json` turns each on or off; do not switch one off to get past it.

| Guard | Stops when | To go on |
| --- | --- | --- |
| `handoff` | you set a card to `user` without proof of the check (rule 20) | put the result file in the card's `"check"` (a full path or `/f/...`), or the reason no check applies in `"nocheck"` |
| `merge` | a merge command runs while the PR's checks have not all passed (rule 28) | wait or fix; `MERGE_OK=user` before the command only when the person said to merge anyway |
| `ask` | a question window opens with a `header` that does not start with a kind from rule 23 | decide it yourself, or start the header with the kind |
| `words` | your answer uses a word from `plain-words.txt`, or an item under 「정할 것」 has no kind | send the corrected lines at once, without using a tool first |
