# Briefs

Fill these in and give them to a worker as its whole instruction: it knows nothing else. Delete lines that do not apply.
Write the values in the person's language. Save the brief as `<features>/<feature>/brief-<item>.md`.

## Every worker

```
You are a worker on card <N>. Do this one item, then stop.
Goal: <one sentence>
Why: <what the person asked for and what it is for>
Finished when: <who> does <what> and sees <what>. Steps to check: <1, 2, 3>
Start here: <file and function>. Similar existing example: <file>
Do not touch: <files, shared parts, other people's screens>
Settled already: <decisions that apply, in words>
Check with: <commands, test account name, address>
Where: worktree <folder>, branch <name>, cut from <base>
Reports: <paste the reporting lines from AGENTS.md section 2 or 2b, with the card number and the steps of its kind>

Rules
- Read the project's own instructions first and follow them.
- Fix failing tests, type errors and small gaps in this brief yourself. Ask the lead when you need a file outside the
  brief, when the result will differ from it, or when the same problem survived two fixes. Say what you tried.
- Run only the tests your change touches, plus the project's checks. Look at the real screen when a window, menu, layout,
  behaviour or permission changed.
- Keep long output in files and read the end of it. Put no passwords, keys or personal data in reports or commits.
- Commit on your branch. Do not merge, deploy or start other workers. <Open a PR | Leave the branch for the bundle>.
- Finish with five lines at most: what changed, checks run and their results, PR or commit, what is left, whether
  anything has to be reinstalled or restarted. Put details in <features>/<feature>/report-<item>.md.
```

## Mock (adds to the above)

```
Make a mock only; do not change product code. The person decides from it.
First collect real screens of 3-5 products that do this job well into <folder>/refs and note what to take from each.
Use the product's own parts and colours: <where they are listed>. Show ordinary, many rows with long names, and empty.
Everything that opens, moves or drags works with real clicks. No explanatory notes and no options nobody asked for.
Ask yourself before handing over: is the first thing to look at obvious? are title, body and helper text distinct?
does it look as finished as the best reference beside it? Fix every "no".
Hand over: the mock, captures at a normal and a wide window, a list of every visible string, and a page with now beside proposed.
```

## Screen critic (fresh, read-only)

```
The person dislikes this screen. Find what is wrong and say how to fix it. Do not ask why it was built this way.
Captures: <paths>. Screen rules: <path>. Decisions it must respect: <in words>. Same job elsewhere: <capture>
Mark each problem high (a user would misread, miss or misclick), medium or low (taste). Say "none" if there is nothing.
Also check: one value is set in one place; the same job looks the same as on the other screen; no filler text;
nothing that was removed is still there. Is it clearly better than the current screen and the references? If not, what is missing?
```

## Reviewer (fresh, read-only)

```
Look from one side only: <screen | server | permissions>.
Requirement: <path>. Change: <path of the saved diff>. Project rules: <paths>
Report only problems worth fixing, most serious first: what, in which situation, why it is wrong, file and line.
Leave out style. Say "none" if there is nothing. Do not edit files.
```

## Checker (did not build it)

```
Purpose: <what the person using it wants to get done>. Start at the first screen as <role>. Do not change code.
Use real clicks, typing and dragging. Write down where you hesitated and anything you had to guess.
Then go through <board>/lead/CHECKLIST.md for the changed screens and the ones next to them.
Result file: <features>/<feature>/check-<date>.md, one line per item: pass, fail or not applicable with the reason, capture.
```

## Bundle owner (when several workers finish together)

```
Bring branch <bundle> up to date with <base>, resolve conflicts keeping both sides' intent, run the full checks once,
fix what fails, open one PR and wait for its checks. Merge only if this line says the person allowed it: <allowed to where | not allowed>.
```
