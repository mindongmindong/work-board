#!/usr/bin/env python3
"""Claude Code hook for the lead's project (SessionStart · UserPromptSubmit; install.sh adds it). Two jobs:

- A lead that starts, resumes or was summarized forgets AGENTS.md: SessionStart tells it to read the file again.
- orca: when the recorded lead window is closed (or none is recorded), the window the person now talks to in this
  folder becomes the lead's (lead.txt). A worker's window never does: Orca names its terminal structworker_…, lists it
  as a worker, and its first prompt is a dispatch brief; any one of the three is enough. While the recorded window is
  still open nothing is changed: the new window is told once how to take over.
Never blocks; any failure is silent."""
import json
import os
import re
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
SEEN = os.path.join(HERE, "lead.seen")
BRIEF = re.compile(r"dispatched worker|--dispatch-id|Your task ID is: task_")
READ = f"You are the team lead of the work board. Read {HERE}/AGENTS.md now, before anything else, and keep the board by it."


def out(event, text, shown=""):
    o = {"hookSpecificOutput": {"hookEventName": event, "additionalContext": text}}
    if shown:
        o["systemMessage"] = shown
    print(json.dumps(o, ensure_ascii=False))


def in_worktree(cwd, project):
    """Whether cwd is another checkout inside the project folder (a worker's worktree)."""
    d, top = os.path.realpath(cwd), os.path.realpath(os.path.expanduser(project))
    if d != top and not d.startswith(top + os.sep):
        return True
    while d != top:
        if os.path.exists(os.path.join(d, ".git")):
            return True
        d = os.path.dirname(d)
    return False


def told_before(key):
    try:
        old = open(SEEN).read().split()
    except OSError:
        old = []
    if key in old:
        return True
    open(SEEN, "w").write("\n".join((old + [key])[-50:]) + "\n")
    return False


def main():
    inp = json.load(sys.stdin)
    event = inp.get("hook_event_name") or ""
    import connect
    c = connect.conf()
    if not c:
        return
    if c.get("agents") != "orca":
        # plain has no window ids: the lead is whoever works in the project folder itself, not in a worktree of it
        # and not a script's one-off `claude -p`
        if event == "SessionStart" and not os.environ.get("CLAUDE_CODE_ENTRYPOINT", "").startswith("sdk") \
                and not in_worktree(inp.get("cwd") or os.getcwd(), c.get("project") or inp.get("cwd") or os.getcwd()):
            out(event, READ)
        return
    me, lead = os.environ.get("ORCA_AGENT_SESSION_ID") or "", connect.bare(connect.lead_id(c))
    if me and me == lead:
        if not c.get("run"):
            connect.record_run(c)
        if event == "SessionStart":
            out(event, READ)
        return
    # taking over waits for the first prompt: by then Orca has recorded a worker's dispatch
    if not me or event != "UserPromptSubmit" or os.environ.get("ORCA_TERMINAL_HANDLE", "").startswith("structworker_") \
            or BRIEF.search(str(inp.get("prompt") or "")):
        return
    r = connect.orca(c, "agent", "list", timeout=4)
    ws = connect.windows(c, timeout=4)  # without workers
    if r is None or ws is None or me not in {w["id"] for w in ws}:
        return
    if lead and any(a.get("orcaSessionId") == lead for a in r.get("agents") or []):
        if not told_before(me + ">" + lead[-4:]):
            out(event, f"The work board's lead is another window that is still open (…{lead[-4:]}). If the person says this "
                       f"window is the lead now, run {HERE}/board.sh lead and read {HERE}/AGENTS.md; otherwise ignore this.")
        return
    connect.record_lead(c, me)
    out(event, READ, "현황판이 이 창을 팀장 창으로 적었습니다.")


try:
    main()
except Exception:
    pass
