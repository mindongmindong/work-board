#!/usr/bin/env python3
"""Claude Code hook for the lead's window (plain mode, delivery "hook"): shows the lead the board messages it has not
seen yet. Register it for UserPromptSubmit and Stop (install.sh does).

- UserPromptSubmit: the unread messages are added to the prompt as context.
- Stop: when there are unread messages, the stop is blocked with them as the reason, so the lead goes on and handles them.
A lead that is idle (no turn running) receives nothing until its next prompt; the board shows a macOS notification so a
person can go to the window. inbox.cursor holds how many lines of inbox.jsonl were shown. Never fails loudly."""
import json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
INBOX = os.path.join(HERE, "inbox.jsonl")
CURSOR = os.path.join(HERE, "inbox.cursor")
LAST = os.path.join(HERE, "inbox.last")


def main():
    try:
        event = json.load(sys.stdin).get("hook_event_name") or ""
    except Exception:
        event = ""
    try:
        lines = [l for l in open(INBOX, encoding="utf-8").read().split("\n") if l.strip()]
    except FileNotFoundError:
        return
    try:
        seen = int(open(CURSOR).read().strip() or 0)
    except Exception:
        seen = 0
    new = []
    for l in lines[seen:]:
        try:
            new.append(json.loads(l))
        except Exception:
            pass
    if not new:
        return
    open(CURSOR, "w").write(str(len(lines)))
    # the card the lead's next answer belongs to (mirror-hook.py reads it when the prompt names no card)
    json.dump({"no": new[-1].get("no") or 0, "t": time.time()}, open(LAST, "w"))
    text = "현황판에서 온 말 " + str(len(new)) + "건:\n\n" + "\n\n".join(m.get("subject", "") + "\n" + m.get("body", "") for m in new)
    if event == "Stop":
        print(json.dumps({"decision": "block", "reason": text}, ensure_ascii=False))
    else:
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": text}}, ensure_ascii=False))


try:
    main()
except Exception:
    pass
