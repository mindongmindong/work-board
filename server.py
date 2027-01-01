"""Work board server: serves this folder on 127.0.0.1 and keeps status.json, feed.json and live.json current.

Two ways to learn about agents (config.json "agents"):
- "plain" (default): agents report themselves with board.sh (POST /agent); board words for the lead go to inbox.jsonl
  and reach the lead by tmux or by the lead's Claude Code hooks (inbox-hook.py).
- "orca": workers, their mail and the lead window are read from and sent through the Orca CLI.
"""
import base64
import datetime
import errno
import hashlib
import hmac
import html as _html
import json
import os
import re
import secrets
import shlex
import socket
import subprocess
import tempfile
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

import terminal

HERE = os.path.dirname(os.path.abspath(__file__))
STATUS = os.path.join(HERE, "status.json")
LOG = os.path.join(HERE, "moves.log")
STATES = {"wait", "run", "ready", "user", "todo", "done"}
LOCK = threading.Lock()

# Live work read straight from its sources, so a worker, PR or deploy shows even when the lead forgot a card.
# Written to live.json only when it changes.
LIVE = os.path.join(HERE, "live.json")

# Where a branch lands: the graph's 배포 환경 column. The last entry with "waits" is the staging environment whose
# column waits for the top-level "now" steps.
DEFAULT_ENVS = [{"branch": "develop", "name": "dev"}, {"branch": "release/", "name": "staging", "waits": True}]


# One machine's settings live in config.json beside this file (install.sh writes it; it is never committed).
# A missing file or key falls back to the defaults below.
def load_config():
    try:
        c = json.load(open(os.path.join(HERE, "config.json")))
    except Exception:
        c = {}
    return {
        "agents": c.get("agents") if c.get("agents") in ("orca", "plain") else "plain",
        "deliver": c.get("deliver") if c.get("deliver") in ("tmux", "hook") else "hook",
        "tmux_target": c.get("tmux_target") or "lead",
        "quiet_minutes": int(c.get("quiet_minutes") or 15),
        "notify": c.get("notify", True) is not False,
        # the office's 때리기 · 칭찬하기 buttons; false hides them on this machine's board
        "play": c.get("play", True) is not False,
        # the board page's chime when work ends (sound.js): the start value, the speaker button changes it per browser
        "sound": c.get("sound", True) is not False,
        # the terminal in the board page (terminal.py): off unless this machine turns it on; its address once it runs (another one at each start)
        "terminal": c.get("terminal") is True,
        # the office's 서류함 (2D seat, 3D crate, tag and sheets); false leaves it out and the 3D room shows the pictures painted without it
        "cabinet": c.get("cabinet", True) is not False,
        # the 3D room's stage: the dancing penguin and the island's moving lights (isle-*.mp4); false leaves both out
        "stage": c.get("stage", True) is not False,
        # the office as an igloo village (one igloo per top worktree); false keeps one office with everyone in it (2D and 3D)
        "village": c.get("village", True) is not False,
        "terminal_cwd": os.path.expanduser(c.get("terminal_cwd") or "~"),
        "orca": os.path.expanduser(c.get("orca") or "/Applications/Orca.app/Contents/Resources/bin/orca"),
        "twg": os.path.expanduser(c.get("twg") or "~/.local/bin/twg"),
        # Bitbucket is read with this token file (user:token, never printed); twg only when the file is missing
        "bb_auth": os.path.expanduser(c.get("bb_auth") or "~/.config/bitbucket_auth"),
        "repo": c.get("repo") or "",
        "run": c.get("run") or "",
        "me": c.get("me") or "",
        "lead": c.get("lead") or "",
        "worktrees": os.path.expanduser(c.get("worktrees") or ""),
        "features": os.path.expanduser(c.get("features") or os.path.join(HERE, "features")),
        "envs": c.get("envs") or DEFAULT_ENVS,
        "port": int(c.get("port") or 7050),
        # Claude/Codex rate-limit readings Orca keeps from the statusline (numbers only, no secrets); "" turns it off
        "usage": os.path.expanduser(c.get("usage", "~/Library/Application Support/orca/orca-usage-readings.json") or ""),
        "lead_log": os.path.expanduser(c.get("lead_log") or ""),
        # topic cards made at start (kinds.json "topic"); [] makes none
        "topics": c.get("topics") if isinstance(c.get("topics"), list) else None,
        # the 3D office's 모음 (where work is merged, in order toward a deploy): [{"branch", "name", "shelf", "next"}]
        "groups": [g for g in (c.get("groups") or []) if isinstance(g, dict) and g.get("branch")],
    }


CFG = load_config()
ORCA = CFG["orca"]
TWG = CFG["twg"]
REPO = CFG["repo"]
RUN = CFG["run"]
ME = CFG["me"]
PORT = CFG["port"]
PLAIN = CFG["agents"] == "plain"
FEATURES = os.path.realpath(CFG["features"])
BB_AUTH = CFG["bb_auth"]
LEAD_LOG = CFG["lead_log"]
ENV = dict(os.environ, PATH="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", "/usr/bin:/bin"))


def reload_links():
    """The lead's Run and transcript place change while the server runs (connect.py, lead-hook.py write them)."""
    global RUN, LEAD_LOG
    try:
        json.load(open(os.path.join(HERE, "config.json")))
    except Exception:
        return  # half-written by hand: keep what works
    c = load_config()
    RUN, LEAD_LOG, CFG["lead"] = c["run"], c["lead_log"], c["lead"]


def sh_json(*cmd, wait=60):
    """A command's JSON answer; None when it fails, hangs past wait (seconds) or answers {"ok": false, "error": ...}."""
    try:
        out = json.loads(subprocess.run(cmd, capture_output=True, text=True, timeout=wait, env=ENV).stdout)
    except Exception:
        return None
    return None if isinstance(out, dict) and out.get("ok") is False else out


LAST_FAIL = {}


def log_fail(what):
    """Call in an except block: the traceback goes to server.log, once until that part fails in another way."""
    import traceback
    text = traceback.format_exc()
    if LAST_FAIL.get(what) == text:
        return
    LAST_FAIL[what] = text
    try:
        with open(os.path.join(HERE, "server.log"), "a", encoding="utf-8") as f:
            f.write(f"{now_iso()} {what}\n{text}")
    except OSError:
        pass


def write_json(path, data, indent=1):
    tmp = path + ".tmp"
    json.dump(data, open(tmp, "w"), ensure_ascii=False, indent=indent)
    os.replace(tmp, path)


def now_iso():
    return datetime.datetime.now().isoformat(timespec="seconds")


# ---------- plain mode: agents report themselves ----------

# agents.json: who reported last, on which card, from which folder. Written by POST /agent.
AGENTS = os.path.join(HERE, "agents.json")


def worktree_list():
    """{folder name: (path, branch)} for the git worktrees under config "worktrees" (a repository or a folder of them)."""
    root = CFG["worktrees"]
    out = {}
    if not root or not os.path.isdir(root):
        return out
    repos = [root] if os.path.exists(os.path.join(root, ".git")) else [os.path.join(root, d) for d in sorted(os.listdir(root))
                                                                          if os.path.exists(os.path.join(root, d, ".git"))]
    for r in repos[:40]:
        path = None
        for ln in (git(r, "worktree", "list", "--porcelain") or "").splitlines():
            if ln.startswith("worktree "):
                path = ln[9:]
            elif ln.startswith("branch ") and path:
                out[os.path.basename(path)] = (path, ln[7:].replace("refs/heads/", ""))
    return out


def plain_workers():
    try:
        ag = json.load(open(AGENTS))
    except Exception:
        ag = {}
    try:
        items = {it.get("no"): it for it in json.load(open(STATUS))["items"]}
    except Exception:
        items = {}
    wts = worktree_list()
    quiet = CFG["quiet_minutes"] * 60
    day = time.time() - 86400
    out = []
    for who, a in sorted(ag.items()):
        at = time.mktime(time.strptime(a["at"], "%Y-%m-%dT%H:%M:%S")) if a.get("at") else 0
        it = items.get(a.get("card"))
        # an agent that finished, or whose card is done, or who went quiet a day ago is not on the board's 팀원 list
        if at < day or (it and it.get("state") == "done"):
            continue
        path = a.get("path") or (wts.get(who) or ("", ""))[0]
        out.append({"title": (it or {}).get("title") or who, "folder": who, "path": path,
                    "idle": a.get("done") or time.time() - at > quiet, "dispatch": who, "last": a.get("at")})
    return out


def agent_report(body):
    """POST /agent {card, type: status|done|ask, text, who, path}: the card's talk, step and last report time."""
    no = int(body.get("card") or 0)
    typ = str(body.get("type") or "status")
    text = " ".join(str(body.get("text") or "").split())[:2000]
    who = re.sub(r"[^\w.\-가-힣]", "-", str(body.get("who") or "agent"))[:60]
    path = str(body.get("path") or "")[:400]
    assert typ in ("status", "done", "ask") and text
    stamp = now_iso()
    kind = {"status": "소식", "done": "끝냄", "ask": "질문"}[typ]
    with LOCK:
        data = json.load(open(STATUS))
        it = next((x for x in data["items"] if x.get("no") == no), None)
        if it is None and no:
            return False  # no such card: nothing is recorded, board.sh says so
        moved = False
        if it is not None:
            if who not in (it.get("workers") or []):
                it["workers"] = (it.get("workers") or []) + [who]
                moved = True
            ks = kinds()
            tag = re.match(r"^\[([^\]]{1,12})\]", text)
            if tag and phase_ok(kind_of(it, ks), tag.group(1)) and it.get("state") == "run":
                step_told(it, ks, tag.group(1), stamp)
                moved = True
            if typ == "done" and it.get("state") == "run":
                worker_ended(it, ks, text[:120], stamp)
                moved = True
            if moved:
                data["updated"] = stamp
                write_json(STATUS, data)
        add_feed(no, {"id": f"agent-{stamp}-{os.urandom(3).hex()}", "at": stamp, "dir": "팀원 → 팀장", "kind": kind,
                      "subject": text[:300], "disp": who})
        try:
            ag = json.load(open(AGENTS))
        except Exception:
            ag = {}
        ag[who] = {"card": no, "at": stamp, "path": path or (ag.get(who) or {}).get("path", ""), "done": typ == "done"}
        write_json(AGENTS, ag)
    if typ in ("done", "ask"):  # the lead must act on these: same way as board words
        title = (it or {}).get("title", "")
        where = f"{no}번 「{title}」" if no else "카드 없음"
        to_lead(no, f"[팀원 {kind}] {no}번 · {who}: {text[:200]}",
                f"팀원 {who} 가 {where} 에 {kind}: {text}\n답은 그 팀원의 창에 직접 보내세요.")
    return True


# Board words for the lead (plain): every message is appended to inbox.jsonl; inbox.cursor counts the lines the lead
# has already been shown. "tmux" types the message into the lead's tmux pane at once; "hook" leaves it for
# inbox-hook.py, run by the lead's Claude Code on each prompt and each stop, and shows a macOS notification.
INBOX = os.path.join(HERE, "inbox.jsonl")
CURSOR = os.path.join(HERE, "inbox.cursor")


def to_lead(no, subject, body):
    if not PLAIN:
        return say_orca(subject, body)
    entry = {"id": now_iso() + "-" + os.urandom(3).hex(), "at": now_iso(), "no": no, "subject": subject, "body": body}
    with open(INBOX, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    if CFG["deliver"] == "tmux":
        t = CFG["tmux_target"]
        line = subject + " — " + " ".join(body.split())
        try:
            r = subprocess.run(["tmux", "send-keys", "-t", t, "-l", line], capture_output=True, text=True, env=ENV, timeout=SEND_WAIT or 30)
            if r.returncode != 0:
                return False
            subprocess.run(["tmux", "send-keys", "-t", t, "Enter"], capture_output=True, env=ENV, timeout=SEND_WAIT or 30)
        except subprocess.TimeoutExpired:
            return None  # may be in the pane already (review 207c)
        except (subprocess.SubprocessError, OSError):
            return False
        with LOCK:  # typed into the pane: the hook must not show it again
            n = sum(1 for _ in open(INBOX, encoding="utf-8"))
            open(CURSOR, "w").write(str(n))
        return True
    if CFG["notify"]:
        msg = "팀장에게 말 있음: " + subject[:80]
        try:  # only a notice: the words are in inbox.jsonl already
            subprocess.run(["osascript", "-e", f"display notification {json.dumps(msg)} with title \"작업 현황판\""],
                           capture_output=True, timeout=10)
        except (subprocess.SubprocessError, OSError):
            pass
    return True


# ---------- orca mode: workers, mail and the lead window through the Orca CLI ----------

# a dispatch that sent worker_done (or failed or was cancelled) keeps a live terminal but takes no more mail
FINISHED = {"succeeded", "failed", "cancelled", "canceled", "completed", "done"}


STARTED = {}  # dispatch: when it started; asked for once each


def started(dispatch):
    """When a worker started. Only Orca's full record of it says so; "" when Orca does not answer (asked again later)."""
    if dispatch not in STARTED:
        r = (sh_json(ORCA, "orchestration", "worker-show", "--dispatch", dispatch, "--full", "--json") or {}).get("result") or {}
        at = (r.get("dispatch") or {}).get("dispatchedAt")
        if not at:
            return ""
        STARTED[dispatch] = at
    return STARTED[dispatch]


def orca_workers():
    ws = sh_json(ORCA, "orchestration", "worker-list", "--run", RUN, "--json")
    ts = sh_json(ORCA, "orchestration", "task-list", "--run", RUN, "--json")
    if ws is None or ts is None:
        return None
    out = []
    titles = {t["id"]: t.get("title", "") for t in ts.get("result", {}).get("tasks", [])}
    for w in ws.get("result", {}).get("workers", []):
        if w.get("liveness") == "live":
            folder = w.get("workspace", "").rsplit("/", 1)[-1]
            # a live worker whose turn ended (waiting for a merge or a reply) is not 하는 중
            show = sh_json(ORCA, "orchestration", "worker-show", "--dispatch", w.get("dispatchId", ""), "--json") or {}
            act = (show.get("result") or show).get("activity") or ""
            out.append({"title": titles.get(w.get("taskId"), "") or folder, "folder": folder, "path": w.get("workspace", ""), "idle": act == "idle", "dispatch": w.get("dispatchId"),
                        "finished": w.get("state") in FINISHED, "started": started(w.get("dispatchId") or "")})
    return out


def say_orca(subject, body):
    # lead.txt (the lead rewrites it when its window changes) beats config.json's "lead"
    try:
        lead = open(LEAD).read().strip()
    except Exception:
        lead = ""
    lead = lead or CFG["lead"]
    if not lead:
        return False
    return type_into(lead, subject + "\n" + body)


def type_note(out):
    """What type.log keeps of Orca's answer: whether it went and how far, never the words (review 218 #5)."""
    try:
        j = json.loads(out)
        x = (j.get("result") or {}).get("send") or {}
        return json.dumps({"ok": j.get("ok"), "accepted": x.get("accepted"), "stages": (x.get("prompt") or {}).get("stages"),
                           "error": (j.get("error") or {}).get("code")}, ensure_ascii=False)
    except (ValueError, AttributeError):
        return "(답을 읽지 못함)"


def type_into(term, text):
    """(local, user 12-22) Type the words into the agent's own Orca window and press Enter, the same as the person typing
    there, so its prompt hooks and rules see the person's words. Orca's mail (orchestration send) only woke the agent
    with a 「1 orchestration message」 notice. A window id that is not a terminal handle falls back to Orca mail.
    BOARD_DRY=1 only writes the command to dry.log (a test copy of the board types into no window). True went, False did
    not go, None unknown: the command ran past its limit, and the words may be in the window already (review 207c)."""
    if DRY:
        dry_log(["orca", "terminal", "send", "--terminal", term, "--text", text, "--enter"])
        return True
    try:  # a window that takes longer than the limit, or a command that cannot run, did not get it (review 207b #1)
        if not term.startswith("term_"):
            r = subprocess.run([ORCA, "orchestration", "send", "--from", f"board_{PORT}", "--to", term, "--type", "handoff",
                                "--subject", text.splitlines()[0][:90], "--body", text, "--json"], capture_output=True, text=True, timeout=SEND_WAIT or 30)
            return r.returncode == 0 and '"ok":true' in r.stdout.replace(" ", "")
        r = subprocess.run([ORCA, "terminal", "send", "--terminal", term, "--text", text, "--enter", "--wait-submit", "5", "--json"],
                           capture_output=True, text=True, timeout=SEND_WAIT or 40)
    except subprocess.TimeoutExpired:
        return None
    except (subprocess.SubprocessError, OSError):
        return False
    try:
        open(os.path.join(HERE, "type.log"), "a").write(now_iso() + " " + term + " rc=" + str(r.returncode) + " " + type_note(r.stdout) + "\n")
    except OSError:
        pass
    return r.returncode == 0 and '"ok":true' in r.stdout.replace(" ", "")


# ---------- rooms: every Orca worktree is a room of the office (orca mode) ----------
# The office draws a worktree as an igloo: the lead's own worktree is the lead's room, a card's worker sits in the room of
# its worktree, the other worktrees of the lead's project are 빈방 (with what is still left on in them), and the
# worktrees of other projects are islands. A room lists its Claude sessions (state and title) and how many of its other
# terminals (a stack, an app, a server) are still on.
DRY = os.environ.get("BOARD_DRY") == "1"
SEND_WAIT = float(os.environ.get("BOARD_SEND_WAIT") or 0)  # a test's shorter limit for one delivery (seconds); else 30 · 40
AGENTS_RAW = []


def dry_log(cmd):
    with open(os.path.join(HERE, "dry.log"), "a", encoding="utf-8") as f:
        f.write(now_iso() + " DRY " + " ".join(shlex.quote(str(c)) for c in cmd) + "\n")


def lead_handle():
    try:
        lead = open(LEAD).read().strip()
    except Exception:
        lead = ""
    return lead or CFG["lead"]


def collect_rooms(agents, workers=()):
    wt = sh_json(ORCA, "worktree", "list", "--json")
    ts = sh_json(ORCA, "terminal", "list", "--json")
    if wt is None or ts is None:
        return None
    wts = [w for w in (wt.get("result") or {}).get("worktrees", []) if not w.get("isArchived")]
    # a worker's child worktree belongs to its parent's igloo: follow parentWorktreeId up while the parent is still listed
    par = {w.get("id"): w.get("parentWorktreeId") for w in wts}

    def top_of(wid):
        seen = set()
        while par.get(wid) in par and wid not in seen:
            seen.add(wid)
            wid = par[wid]
        return wid
    terms = (ts.get("result") or {}).get("terminals", [])
    pane = lambda t: f"{t.get('tabId')}:{t.get('leafId')}"
    lead = lead_handle()
    home = next((t.get("worktreeId") for t in terms if t.get("handle") == lead), "")
    if not home:  # the lead is a chat session (lead.txt "orca_session_id:<id>"), not a terminal: its session names the worktree
        home = next((a.get("worktreeId") or "" for a in agents if lead and a.get("orcaSessionId") == lead.split(":")[-1]), "")
    repos = {(a.get("worktreeId") or "").split("::")[0]: a.get("repo") for a in agents if a.get("repo")}
    # the project names Orca's sidebar groups the worktrees under
    rl = sh_json(ORCA, "repo", "list", "--json") or {}
    repos.update({r.get("id"): r.get("displayName") for r in (rl.get("result") or {}).get("repos", []) if r.get("displayName")})
    panes = {a.get("paneKey") for a in agents}
    # whose a session is: the lead's (its window or chat), a card worker's, else someone opened it by hand (""). Orca does
    # not say which chat a worker runs in, so a worktree's N live workers own its N most recently active other sessions.
    lead_pane = next((pane(t) for t in terms if lead and t.get("handle") == lead), "")
    lead_sid = lead.split(":")[-1] if lead and lead.startswith("orca_session_id:") else ""
    is_lead = lambda a: (lead_sid and a.get("orcaSessionId") == lead_sid) or (lead_pane and a.get("paneKey") == lead_pane)
    # each worktree tree's managing session sits at its igloo's lead desk, except in the tree where the ledger's lead is live.
    # The managing session is the one that runs Orca workers: not a worker itself (worker-list of every Run names the
    # workers' terminals), in the tree's top worktree, while the tree has a live worker. A title starting with 🧭 also
    # counts, and settles a tie; then the newest.
    ow = (sh_json(ORCA, "orchestration", "worker-list", "--json") or {}).get("result", {}).get("workers", [])
    lw = [w for w in ow if w.get("liveness") == "live"]
    wh = {w.get("terminal") for w in lw}
    wpanes = {pane(t) for t in terms if t.get("handle") in wh}
    wtops = {top_of(w.get("workspace") or "") for w in lw}
    lt = {top_of(a.get("worktreeId") or "") for a in agents if is_lead(a)}
    mgr = {}
    for a in agents:
        wid = a.get("worktreeId") or ""
        t = top_of(wid)
        if wid not in par or t in lt or is_lead(a) or a.get("paneKey") in wpanes:
            continue
        runs = wid == t and t in wtops
        mark = (a.get("title") or "").startswith("🧭")
        if not runs and not mark:
            continue
        k = (runs, mark, a.get("updatedAt") or 0)
        if t not in mgr or k > mgr[t][0]:
            mgr[t] = (k, a)
    mgr = {t: v[1] for t, v in mgr.items()}
    mids = {id(a) for a in mgr.values()}
    nw = {}
    for w in workers:
        if w.get("path") and not w.get("finished"):
            nw[w["path"]] = nw.get(w["path"], 0) + 1
    out = []
    for w in wts:
        wid, path = w.get("id") or "", w.get("path") or ""
        folder = path.rstrip("/").rsplit("/", 1)[-1]
        mine = [a for a in agents if (a.get("worktreeId") or "") == wid]
        rest = sorted((a for a in mine if not is_lead(a) and id(a) not in mids), key=lambda a: a.get("updatedAt") or 0, reverse=True)
        own = {id(a) for a in rest[:nw.get(wid, 0)]}
        who = lambda a: "lead" if is_lead(a) else "manager" if id(a) in mids else "worker" if id(a) in own else ""
        out.append({"id": wid, "name": w.get("displayName") or folder, "folder": folder,
                    "branch": (w.get("branch") or "").replace("refs/heads/", ""), "lead": bool(home) and wid == home, "top": top_of(wid),
                    "project": repos.get(wid.split("::")[0]) or (folder if w.get("isMainWorktree") else ""),
                    "sessions": [{"title": a.get("title") or "", "state": a.get("state") or "", "who": who(a), "sid": a.get("orcaSessionId") or "",
                                  "term": a.get("kind") == "terminal" and bool(a.get("paneKey"))} for a in mine],
                    "terms": sum(1 for t in terms if t.get("worktreeId") == wid and t.get("verdict") == "live" and pane(t) not in panes)})
    return out


def bb_get(path):
    """GET https://api.bitbucket.org/2.0/<path> with the token file as basic auth; None on any failure."""
    import base64, urllib.request
    try:
        auth = open(BB_AUTH).read().strip()
        req = urllib.request.Request("https://api.bitbucket.org/2.0/" + path,
                                     headers={"Authorization": "Basic " + base64.b64encode(auth.encode()).decode()})
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())
    except Exception:
        return None


def bb_open_prs():
    if not os.path.exists(BB_AUTH):
        return sh_json(TWG, "bb", "prs", "query", "-r", REPO, "--state", "OPEN", "-o", "json")
    d = bb_get(f"repositories/{REPO}/pullrequests?state=OPEN&pagelen=50")
    return None if d is None else d.get("values", [])


def bb_pr_check(p):
    """The newest build status on the PR's head commit: (its state, which run it is, when that run began)."""
    if not os.path.exists(BB_AUTH):
        g = sh_json(TWG, "bb", "prs", "get", "-r", REPO, str(p["id"]), "--statuses", "-o", "json") or {}
        h = ((g.get("source") or {}).get("commit") or {}).get("hash", "")[:10]
        vals = [x for x in g.get("_statuses", []) if ((x.get("commit") or {}).get("hash") or "")[:10] == h]
        return check_of(vals)
    head = ((p.get("source") or {}).get("commit") or {}).get("hash", "")
    d = bb_get(f"repositories/{REPO}/commit/{head}/statuses?pagelen=20") if head else None
    return check_of(sorted((d or {}).get("values", []), key=lambda x: x.get("updated_on") or "", reverse=True))


CHECK_WORD = {"INPROGRESS": "검사 중", "SUCCESSFUL": "검사 통과", "FAILED": "검사 실패", "STOPPED": "검사 멈춤"}


def check_of(vals):
    if not vals:
        return "검사 없음", "", ""
    v = vals[0]
    return CHECK_WORD.get(v.get("state"), "검사 없음"), str(v.get("url") or v.get("key") or ""), local_time(v["created_on"]) if v.get("created_on") else ""


def bb_pipelines():
    if not os.path.exists(BB_AUTH):
        return sh_json(TWG, "bb", "pipeline", "query", "-r", REPO, "--limit", "20", "-o", "json")
    d = bb_get(f"repositories/{REPO}/pipelines/?sort=-created_on&pagelen=20")
    return None if d is None else d.get("values", [])


STATE_WORD = {"working": "일하는 중", "waiting": "내 답 기다림", "blocked": "내 답 기다림", "done": "쉼"}


def collect_chats():
    """(orca mode) every chat on this Orca, old ones too, so the person sees which are idle and can close them."""
    d = sh_json(ORCA, "agent", "list", "--json")
    if d is None:
        return None
    global AGENTS_RAW
    r = d.get("result", d)
    out = []
    AGENTS_RAW = (r.get("agents") if isinstance(r, dict) else r) or []
    for a in AGENTS_RAW:
        last = next((l.strip(" #*-") for l in (a.get("lastAssistantMessage") or "").splitlines() if l.strip(" #*-")), "")
        last = re.sub(r"\*\*|`", "", last)
        out.append({"id": a.get("orcaSessionId", ""), "title": a.get("title") or "", "state": a.get("state") or "",
                    "word": STATE_WORD.get(a.get("state") or "", ""), "branch": a.get("workspace") or "",
                    "folder": (a.get("worktreeId") or "").split("::")[-1].rsplit("/", 1)[-1],
                    "last": last[:160], "at": int(a.get("updatedAt") or 0)})
    out.sort(key=lambda c: -c["at"])
    return out


def chat_name(it):
    """A card's chat is named 「<no> · <title>」, with 「끝 · 」 in front once the card is done."""
    name = f"{it.get('no')} · {it.get('title') or ''}".strip()
    return ("끝 · " + name if it.get("state") == "done" else name)[:60]


def sync_chat_names(chats):
    """Rename the chats a card lists in "chats" when its number, title or doneness changed; never the lead's own chat."""
    if not chats:
        return
    try:
        lead = open(LEAD).read().strip()
    except Exception:
        lead = ""
    lead = (lead or CFG["lead"]).split(":")[-1]
    now = {c["id"]: c["title"] for c in chats}
    with LOCK:
        items = json.load(open(STATUS)).get("items", [])
    for it in items:
        want = chat_name(it)
        for cid in it.get("chats") or []:
            cid = str(cid).split(":")[-1]
            if cid and cid != lead and cid in now and now[cid] != want:
                subprocess.run([ORCA, "chat", "rename", "--session", cid, "--name", want, "--json"],
                               capture_output=True, text=True, timeout=30, env=ENV)


USAGE_HISTORY = os.path.join(HERE, "usage-history.json")


def keep_usage_history(series):
    """Keep one day of readings per tool|account|window in usage-history.json (for the board's line chart):
    {"<tool>|<acct>|<win>": [[epoch, pct], ...]}, merged with what Orca's file still holds, older than 24 h dropped."""
    try:
        hist = json.load(open(USAGE_HISTORY))
    except Exception:
        hist = {}
    cut, changed = time.time() - 86400, False
    for key, v in series.items():
        parts = key.split("|")
        if len(parts) != 4:
            continue
        k = "|".join(parts[1:])
        have = {p[0]: p[1] for p in hist.get(k, [])}
        for p in (v or {}).get("points") or []:
            if len(p) >= 2 and isinstance(p[1], (int, float)) and p[0] >= cut and have.get(p[0]) != p[1]:
                have[p[0]], changed = p[1], True
        pts = sorted([t, have[t]] for t in have if t >= cut)
        if len(pts) != len(hist.get(k, [])):
            changed = True
        hist[k] = pts
    if changed:
        write_json(USAGE_HISTORY, hist, indent=None)


def usage():
    """Latest use per tool · account · window from Orca's readings: [{tool, acct, win, minutes, pct, reset, seen}].
    A window whose reset time has passed is left out (its percent is no longer true)."""
    try:
        series = json.load(open(CFG["usage"])).get("series") or {}
    except Exception:
        return []
    try:
        keep_usage_history(series)
    except Exception:
        pass
    out, now = [], time.time()
    for key, v in series.items():
        parts = key.split("|")
        pts = (v or {}).get("points") or []
        if len(parts) != 4 or not pts:
            continue
        seen, pct, reset = (pts[-1] + [None, None, None])[:3]
        if not isinstance(pct, (int, float)) or (reset and reset < now):
            continue
        out.append({"tool": parts[1], "acct": parts[2], "win": parts[3], "minutes": v.get("windowMinutes"),
                    "pct": round(pct), "reset": reset, "seen": seen})
    return out


# Who works on each card, and one look (a picture set of the office) per worker that stays the same everywhere:
# GET /people -> {"cards": {"<no>": "<worker>"}, "looks": {"<worker>": <look index>}, "n": <looks there are>}.
# A worker is the card's worker name (plain "workers", else "who" without 「팀원」 and 「(N번과 같은 일꾼)」); cards that
# share an Orca dispatch id are one worker. A worker seen for the first time takes the first look no live worker
# wears; people.json (this machine's data) keeps the choice so the look never changes.
PEOPLE = os.path.join(HERE, "people.json")
SAME_WORKER = re.compile(r"\s*\(\d+번과 같은 일꾼\)")


def worker_name(it):
    w = ((it.get("workers") or [""])[0] or it.get("who") or "").strip()
    if w.startswith("(일꾼 없음)"):
        return ""
    w = SAME_WORKER.sub("", re.sub(r"^팀원\s*", "", w)).strip()
    return "" if w in ("", "팀장") else w


SOUND_NAME = re.compile(r"(start|done|decide|error)(-[^/]*)?\.(mp3|m4a|wav|ogg)$", re.I)


def sound_files():
    """This computer's own sounds for the board (sound.js), by kind: sounds/<kind>.mp3, <kind>-<name>.mp3 ... (never
    committed), with their time so a changed file is read again."""
    out = {}
    try:
        for n in sorted(os.listdir(os.path.join(HERE, "sounds"))):
            m = SOUND_NAME.match(n)
            if m:
                out.setdefault(m.group(1).lower(), []).append(
                    f"sounds/{urllib.parse.quote(n)}?v={int(os.path.getmtime(os.path.join(HERE, 'sounds', n)))}")
    except OSError:
        pass
    return out


def music_files():
    """This computer's own background music (sound.js), music/*.mp3 ... in name order. music/ is never committed."""
    try:
        return [f"music/{urllib.parse.quote(n)}?v={int(os.path.getmtime(os.path.join(HERE, 'music', n)))}"
                for n in sorted(os.listdir(os.path.join(HERE, "music")))
                if n.lower().endswith((".mp3", ".m4a", ".wav", ".ogg", ".flac")) and not n.startswith(".")]
    except OSError:
        return []


def look_count():
    for d in ("art/local", "art/penguin"):
        try:
            n = len(json.load(open(os.path.join(HERE, d, "manifest.json"))).get("workers") or [])
            if n:
                return n
        except Exception:
            pass
    return 5


def people():
    try:
        items = [it for it in json.load(open(STATUS)).get("items", []) if isinstance(it.get("no"), int) and it["no"] > 0]
    except Exception:
        items = []
    items.sort(key=lambda it: it["no"])
    by_dispatch = {}
    for it in items:
        n = worker_name(it)
        for d in it.get("dispatch") or []:
            if n:
                by_dispatch.setdefault(d, n)
    cards = {}
    for it in items:
        n = next((by_dispatch[d] for d in it.get("dispatch") or [] if d in by_dispatch), "") or worker_name(it)
        if n:
            cards[str(it["no"])] = n
    try:
        looks = json.load(open(PEOPLE))
        assert isinstance(looks, dict)
    except Exception:
        looks = {}
    live = []
    for it in items:
        n = cards.get(str(it["no"]))
        if n and it.get("state") != "done" and n not in live:
            live.append(n)
    count, changed = look_count(), False
    for n in live:
        if n in looks:
            continue
        used = {looks[x] % count for x in live if x in looks}
        free = [i for i in range(count) if i not in used]
        looks[n] = free[0] if free else len(looks) % count
        changed = True
    if changed:
        write_json(PEOPLE, looks)
    return {"cards": cards, "looks": looks, "n": count}


# ---------- the 3D office's branches (orca mode, config "groups") ----------
# Each desk (a worktree of the lead's project) says where its work goes: the target of its open PR (dest), else the
# group it grew from (base, a guess shown as such), else nowhere (none). Each group's shelf lists what was merged into it
# but has not gone on to the next place yet. Every git call has a short timeout; anything that fails leaves "git" out
# and the office draws as before.
GIT_CACHE = {}  # (path, head, target) → count · ("merged", branch, head) → pr · "fetch" → time
GIT_LOCK = threading.Lock()


def git(path, *args, timeout=15):
    try:
        p = subprocess.run(["git", "-C", path, *args], capture_output=True, text=True, timeout=timeout, env=ENV)
        return p.stdout if p.returncode == 0 else None
    except Exception:
        return None


def git_count(path, base, head="HEAD"):
    out = git(path, "rev-list", "--count", f"{base}..{head}")
    return int(out.strip()) if out and out.strip().isdigit() else None


def git_group_ref(path, branch):
    """origin/<branch>; a prefix (release/) is its newest version not yet all in main, else its newest."""
    if not branch.endswith("/"):
        return f"origin/{branch}", branch
    out = git(path, "for-each-ref", "--format=%(refname:short)", f"refs/remotes/origin/{branch}") or ""
    refs = [r.strip() for r in out.splitlines() if r.strip()]
    key = lambda r: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", r)]
    refs.sort(key=key)
    if not refs:
        return None, None
    open_ = [r for r in refs if (git_count(path, "origin/main", r) or 0) > 0]
    r = (open_ or refs)[-1]
    return r, r[len("origin/"):]


def git_merged_pr(branch, head):
    """The merged PR of a desk with no open PR (one Bitbucket call per branch head, kept)."""
    k = ("merged", branch, head)
    if k in GIT_CACHE:
        return GIT_CACHE[k]
    q = urllib.parse.quote(f'source.branch.name="{branch}" AND state="MERGED"')
    d = bb_get(f"repositories/{REPO}/pullrequests?q={q}&pagelen=1") if REPO and os.path.exists(BB_AUTH) else None
    v = ((d or {}).get("values") or [None])[0]
    GIT_CACHE[k] = {"id": v["id"], "dest": v["destination"]["branch"]["name"]} if v else None
    return GIT_CACHE[k]


SHELF_SRC = re.compile(r"^(?:Merged in (\S+)|(\S+) → )")


def git_shelf(path, ref, nxt, items, desk_of=None):
    """What was merged into ref but is not in nxt yet, newest first: one squash commit per PR. Merges back from main or
    a release are not new work and are left out."""
    out = git(path, "log", "--first-parent", "--format=%H%x1f%cI%x1f%B%x1e", f"{nxt}..{ref}", timeout=20)
    if out is None:
        return None
    by_pr = {}
    for it in items:
        for n in re.findall(r"\d+", " ".join(str(x) for x in (it.get("pr") if isinstance(it.get("pr"), list) else [it.get("pr") or ""]))):
            by_pr.setdefault(int(n), it)
    res = []
    for rec in out.split("\x1e"):
        f = rec.strip("\n").split("\x1f")
        if len(f) < 3:
            continue
        lines = [x.strip() for x in f[2].splitlines() if x.strip()]
        if not lines:
            continue
        m = SHELF_SRC.match(lines[0])
        src = (m.group(1) or m.group(2)) if m else ""
        if re.match(r"(main|master|release/)", src) or "되합치기" in lines[0] or re.match(r"Merge (remote-tracking )?branch '(origin/)?(main|release/)", lines[0]):
            continue
        pm = re.search(r"pull request #(\d+)", lines[0])
        pr = int(pm.group(1)) if pm else None
        it = by_pr.get(pr) if pr else None
        # the PR's own title (Bitbucket writes it under "Merged in …"), so two PRs of one card do not read the same
        title = (lines[1] if lines[0].startswith("Merged in") and len(lines) > 1 else re.sub(r"\s*\(pull request #\d+\)", "", lines[0])) or (it or {}).get("title") or ""
        # without the commit-type prefix (feat(x): …) and the card number at the end: the person reads the work
        title = re.sub(r"\s*\(\d+\)\s*$", "", re.sub(r"^(\S+ → \S+:\s*)?(\w+(\([^)]*\))?!?:\s*)?(\[[^\]]*\]\s*)*", "", title)).strip() or title
        # the desk it came from when that worktree is still here, else the card's worker
        who = (desk_of or {}).get(src) or re.sub(r"^팀원\s*", "", str((it or {}).get("who") or "")).strip()
        res.append({"pr": pr, "title": title[:120], "who": who, "src": src, "at": f[1]})
    return res


def collect_git(rooms, prs, items):
    groups = CFG["groups"]
    lead = next((r for r in rooms if r.get("lead")), None)
    if not groups or not lead:
        return None
    root = lead["id"].split("::", 1)[-1]
    with GIT_LOCK:
        if time.time() - GIT_CACHE.get("fetch", 0) > 60:
            GIT_CACHE["fetch"] = time.time()
            git(root, "fetch", "-q", "--prune", "origin", timeout=40)
    refs = []
    for g in groups:
        ref, name = git_group_ref(root, g["branch"])
        refs.append((g, ref, name))
    by_src = {p.get("src"): p for p in prs if p.get("src")}
    desks = {}
    for r in rooms:
        if r.get("lead") or r.get("project") != lead.get("project") or not r.get("branch") or not r.get("folder"):
            continue
        path = r["id"].split("::", 1)[-1]
        head = (git(path, "rev-parse", "HEAD") or "").strip()
        if not head:
            continue
        d = {"folder": r["folder"], "branch": r["branch"], "commits": 0, "check": ""}
        p = by_src.get(r["branch"])
        target = None
        if p:
            d["dest"], d["pr"], d["check"], target = p["dest"], p["id"], p.get("check") or "", p["dest"]
        else:
            m = git_merged_pr(r["branch"], head)
            if m:
                d["dest"], d["pr"], d["merged"], target = m["dest"], m["id"], True, m["dest"]
        if not target:
            best = None
            for g, ref, name in refs:
                if not ref:
                    continue
                k = (path, head, ref)
                n = GIT_CACHE.get(k)
                if n is None:
                    n = GIT_CACHE[k] = git_count(path, ref)
                if n is not None and (best is None or n < best[0]):
                    best = (n, name)
            if best and best[0] > 0:
                d["base"], target = best[1], best[1]
            else:
                title = ""
                for it in items:
                    if re.sub(r"^팀원\s*", "", str(it.get("who") or "")).strip() == r["folder"] and it.get("state") != "done":
                        title = it.get("title") or ""
                d["none"] = "시안" if "시안" in title else "조사" if "조사" in title else ""
        if target and not d.get("merged"):
            k = (path, head, f"origin/{target}")
            if GIT_CACHE.get(k) is None:
                GIT_CACHE[k] = git_count(path, f"origin/{target}")
            d["commits"] = GIT_CACHE[k] or 0
        desks[r["folder"]] = d
    shelf, nexts = {}, []
    for i, (g, ref, name) in enumerate(refs):
        nxt = g.get("next") or (refs[i + 1][0]["branch"] if i + 1 < len(refs) else "")
        nexts.append(nxt)
        nref = git_group_ref(root, nxt)[0] if nxt else None
        if ref and nref:
            lst = git_shelf(root, ref, nref, items, {r["branch"]: r["folder"] for r in rooms if r.get("branch") and r.get("folder") and not r.get("lead")})
            if lst is not None:
                shelf[g["branch"]] = lst
    return {"groups": [{"branch": g["branch"], "name": g.get("name") or "", "shelf": g.get("shelf") or "", "next": n} for g, n in zip(groups, nexts)],
            "desks": desks, "shelf": shelf}


def collect():
    live = {"workers": [], "prs": [], "pipes": [], "chats": [], "ok": True, "envs": CFG["envs"], "agents": CFG["agents"], "play": CFG["play"], "sound": CFG["sound"], "terminal": CFG["terminal"], "cabinet": CFG["cabinet"], "stage": CFG["stage"], "village": CFG["village"], "sound_files": sound_files(), "music_files": music_files()}
    if CFG["usage"]:
        live["usage"] = usage()
    if not PLAIN:
        chats = collect_chats()
        if chats is not None:  # an Orca that did not list its agents is not asked again this round
            read_automations()
            if accounts_on():
                accounts_get(fresh=True)
        if chats is not None:
            live["chats"] = [{k: v for k, v in c.items() if k != "at"} for c in chats]
            try:
                sync_chat_names(chats)
            except Exception:
                pass
    ws = plain_workers() if PLAIN else orca_workers()
    if ws is None:
        live["ok"] = False
    else:
        live["workers"] = ws
    if not PLAIN:
        try:
            rooms = collect_rooms(AGENTS_RAW if chats is not None else [], ws or [])
        except Exception:
            rooms = None
        if rooms is not None:
            live["rooms"] = rooms
    if REPO:  # no Bitbucket repository set: PRs and pipelines are not read
        try:
            collect_bb(live)
        except Exception:  # an answer of another shape: the workers and rooms read above still go out
            live["ok"] = False
            log_fail("collect_bb")
    return live


def collect_bb(live):
    prs, pl = bb_open_prs(), bb_pipelines()
    # a check run again keeps its address and its first time: only its pipeline says so
    again = {str(p.get("build_number")): p for p in pl or [] if (p.get("run_number") or 1) > 1}
    if prs is None:
        live["ok"] = False
    else:
        for p in prs:
            if not ME or (p.get("author") or {}).get("display_name") != ME:
                continue
            check, run, began = bb_pr_check(p)
            r = again.get(run.rsplit("/", 1)[-1])
            if r:
                run, began = f"{run}#{r['run_number']}", local_time(r["run_creation_date"]) if r.get("run_creation_date") else began
            live["prs"].append({"id": p["id"], "title": p.get("title", ""), "dest": p["destination"]["branch"]["name"], "check": check, "run": run, "began": began, "src": ((p.get("source") or {}).get("branch") or {}).get("name", "")})
    if not PLAIN and live.get("rooms") and CFG["groups"]:
        try:  # the 3D office's desks and shelves; the office draws as before when this fails
            branches = {r.get("branch") for r in live["rooms"] if r.get("branch")}
            mine, desk_prs = {x["src"]: x for x in live["prs"]}, []
            for p in prs or []:
                src = ((p.get("source") or {}).get("branch") or {}).get("name", "")
                if src in branches:
                    desk_prs.append(mine.get(src) or {"id": p["id"], "dest": p["destination"]["branch"]["name"], "src": src,
                                                      "check": bb_pr_check(p)[0]})
            try:
                items = json.load(open(STATUS)).get("items", [])
            except Exception:
                items = []
            g = collect_git(live["rooms"], desk_prs, items)
            if g:
                live["git"] = g
        except Exception:
            pass
    if pl is None:
        live["ok"] = False
    else:
        for p in pl:
            if p.get("state", {}).get("name") in ("IN_PROGRESS", "PENDING"):
                t = p.get("target") or {}
                name = (t.get("selector") or {}).get("pattern") or ""
                if name in ("", "**"):
                    continue  # PR checks show on their PR line
                live["pipes"].append({"no": p.get("build_number"), "name": name, "branch": t.get("ref_name") or ""})


# Mail between lead and workers lands on the card it is about (orca mode): a card lists its workers in "dispatch";
# each message to or from one is kept in feed.json, and a worker_done moves a 하는 중 card to ready (「팀장 확인 중」).
FEED = os.path.join(HERE, "feed.json")
KEEP = 100  # messages kept per card: the chat panel shows the whole talk


def local_time(z):
    try:
        z = re.sub(r"(\.\d{6})\d+", r"\1", z)  # Bitbucket's pipelines count in nanoseconds
        return datetime.datetime.fromisoformat(z.replace("Z", "+00:00")).astimezone().replace(tzinfo=None).isoformat(timespec="seconds")
    except Exception:
        return now_iso()


# Orca writes some mail itself, in English (a worker that stopped without a report, mail that found no one). The board
# shows them in Korean; the subject is matched whole (or by its start where Orca adds a name).
ORCA_NOTICE = [
    ("Worker stopped on an error without reporting", "팀원이 오류로 보고 없이 멈춤"),
    ("Worker stopped without reporting", "팀원이 보고 없이 멈춤"),
    ("Worker exited without reporting", "팀원이 보고 없이 꺼짐"),
    ("Worker lost without reporting", "팀원과 연결이 끊김 (보고 없음)"),
    ("The agent exited without reporting completion", "팀원이 끝냈다는 보고 없이 꺼짐"),
    ("Mail did not reach the finished worker", "끝난 팀원이라 메일이 가지 않음"),
    ("Worker unreachable", "팀원에게 닿지 않음 (그 서버가 답하지 않음)"),
    ("Setup failed for worker", "팀원 준비 실패"),
    ("Your background task finished", "뒤에서 돌던 일이 끝남"),
    ("New messages", "새 메일"),
]


def orca_words(subj):
    t = (subj or "").strip().rstrip(".")
    for en, ko in ORCA_NOTICE:
        if t == en or t.startswith(en + " ") or t.startswith(en + ":"):
            return ko
    return subj


def korean_notices():
    """Once at start: Orca notices the feed kept from before, in Korean too."""
    with LOCK:
        try:
            feed = json.load(open(FEED))
        except Exception:
            return
        n = 0
        for lst in feed.values():
            for x in lst if isinstance(lst, list) else []:
                ko = orca_words(x.get("subject"))
                if ko != x.get("subject"):
                    x["subject"] = ko
                    n += 1
        if n:
            write_json(FEED, feed)


def note_line(text):
    """A worker's note as one short line for the card: no [step] tag, no 「지금:」, the first sentence or two."""
    t = re.sub(r"^\[[^\]]{1,12}\]\s*", "", " ".join((text or "").split()))
    t = re.sub(r"^지금:\s*", "", t)
    out = ""
    for part in re.split(r"(?<=[^\d\s])\.\s", t):  # a bare 「조사 끝」 says little: take the next sentence too
        out = (out + ". " if out else "") + part.rstrip(".")
        if len(out) >= 20:
            break
    return out if len(out) <= 80 else out[:79].rstrip() + "…"


def sync_notes():
    """Orca keeps a worker's progress as a note on its own task (task-update --note, and status mail to its lead), not as
    mail: read it for each running card, so the card's step, its line and its talk follow the worker by themselves."""
    if PLAIN:
        return
    with LOCK:
        items = json.load(open(STATUS))["items"]
    want = []
    for it in items:
        ds = it.get("dispatch") or []
        ds = [ds] if isinstance(ds, str) else ds
        if it.get("state") == "run" and ds:
            want.append((it["no"], ds[-1]))
    if not want:
        return
    with ThreadPoolExecutor(max_workers=4) as pool:
        shown = list(pool.map(lambda w: sh_json(ORCA, "orchestration", "worker-show", "--dispatch", w[1], "--json"), want))
    notes = {}
    for (no, disp), r in zip(want, shown):
        r = (r or {}).get("result") or {}
        if r.get("progress") and r.get("progressUpdatedAt"):
            notes[no] = (disp, r["progress"], r["progressUpdatedAt"])
    with LOCK:
        data = json.load(open(STATUS))
        try:
            feed = json.load(open(FEED))
        except Exception:
            feed = {}
        ks = kinds()
        moved, added = see_phases(data["items"], ks), False
        for it in data["items"]:
            if it.get("no") not in notes or it.get("state") != "run":
                continue
            disp, text, at = notes[it["no"]]
            mid = "note-" + disp + "-" + at
            lst = feed.setdefault(str(it["no"]), [])
            if any(x.get("id") == mid for x in lst):
                continue
            when = local_time(at)
            lst.append({"id": mid, "at": when, "dir": "팀원 → 팀장", "kind": "소식", "subject": " ".join(text.split()), "disp": disp})
            lst.sort(key=lambda x: x.get("at", ""))
            del lst[:-KEEP]
            added = True
            tag = re.match(r"^\[([^\]]{1,12})\]", text)
            if tag and phase_ok(kind_of(it, ks), tag.group(1)) and when > phase_since(it):
                step_told(it, ks, tag.group(1), when)
                moved = True
            if note_line(text):
                worker_line(it, ks, note_line(text))
                moved = True
        if moved:
            data["updated"] = now_iso()
            write_json(STATUS, data)
        if added:
            write_json(FEED, feed)


MAIL_KIND = {"worker_done": "끝냄", "escalation": "알림", "handoff": "지시", "status": "소식", "question": "질문"}


def sync_mail():
    if PLAIN:
        return  # plain agents write their reports straight onto the card (POST /agent)
    ws = sh_json(ORCA, "orchestration", "worker-list", "--run", RUN, "--json")
    box = sh_json(ORCA, "orchestration", "inbox", "--run", RUN, "--json", "--full", "--limit", "80")
    if ws is None or box is None:
        return
    term = {w.get("terminal"): w.get("dispatchId") for w in ws.get("result", {}).get("workers", []) if w.get("terminal")}
    try:
        feed = json.load(open(FEED))
    except Exception:
        feed = {}
    with LOCK:
        data = json.load(open(STATUS))
        cards = {}
        ks = kinds()
        moved = see_phases(data["items"], ks)
        for it in data["items"]:
            ds = it.get("dispatch") or []
            for d in [ds] if isinstance(ds, str) else ds:
                cards[d] = it
        added = False
        for m in sorted(box.get("result", {}).get("messages", []), key=lambda m: m.get("sequence", 0)):
            frm, to = m.get("from_handle") or "", m.get("to_handle") or ""
            payload = m.get("payload") or {}
            if isinstance(payload, str):
                try:
                    payload = json.loads(payload)
                except Exception:
                    payload = {}
            if frm.startswith("board_"):
                continue  # the board's own mail (a card room's word to its worker) is on the feed already
            worker = frm.startswith("structworker_") or frm.startswith("dispatch:")
            mine = not worker
            disp = (frm[9:] if frm.startswith("dispatch:") else None) or (to[9:] if to.startswith("dispatch:") else None) or payload.get("dispatchId") or term.get(frm)
            it = cards.get(disp)
            if not it:
                continue
            lst = feed.setdefault(str(it["no"]), [])
            if any(x["id"] == m["id"] for x in lst):
                continue
            kind = MAIL_KIND.get(m.get("type"), m.get("type"))
            subj = orca_words(m.get("subject") or "")
            if subj.lower() in ("question", "re: question") or subj.startswith("Re:"):  # a bare 「Question」 says nothing: show the words
                subj = " ".join((m.get("body") or "").split())[:80]
            lst.append({"id": m["id"], "at": local_time(m.get("created_at") or ""), "dir": "팀장 → 팀원" if mine else "팀원 → 팀장", "kind": kind, "subject": subj, "disp": disp})
            del lst[:-KEEP]
            added = True
            # only a report newer than the card's last move counts (an old worker_done must not move a card again)
            tag = re.match(r"^\[([^\]]{1,12})\]", m.get("subject") or "")
            # a worker names its step in the subject ([조사] · [고치기] · [검사]); only a step its card's kind has
            if tag and phase_ok(kind_of(it, ks), tag.group(1)) and not mine and it.get("state") == "run" and local_time(m.get("created_at") or "") > phase_since(it):
                step_told(it, ks, tag.group(1), local_time(m.get("created_at") or ""))
                moved = True
            # an order from the lead does not move the step: whether it follows an approval or asks for another mock, only
            # the lead (on the card) or the worker's next report can say
            if m.get("type") == "worker_done" and it.get("state") == "run" and not mine and local_time(m.get("created_at") or "") > (it.get("since") or ""):
                worker_ended(it, ks, orca_words(m.get("subject") or ""), now_iso())
                moved = True
        if moved:
            data["updated"] = now_iso()
            write_json(STATUS, data)
    if added:
        with LOCK:  # merge by id: board talk (/say, /reply) may have landed since feed was read
            try:
                cur = json.load(open(FEED))
            except Exception:
                cur = {}
            for k, lst in feed.items():
                have = {x["id"] for x in cur.get(k, [])}
                c = cur.setdefault(k, [])
                c.extend(x for x in lst if x["id"] not in have)
                c.sort(key=lambda x: x.get("at", ""))
                del c[:-KEEP]
            write_json(FEED, cur)


# 「지금 상황」: status.json "now" holds the steps before a staging deploy; a step with "pr" is done once that PR is
# merged, one with "dispatch" (or "worker") once that worker reported it finished.
def sync_now():
    with LOCK:
        data = json.load(open(STATUS))
    now = data.get("now") or {}
    steps = now.get("steps") or []
    try:
        feed = json.load(open(FEED))
    except Exception:
        feed = {}
    done_disp = set()
    for lst in feed.values():
        for x in lst:
            if x.get("kind") == "끝냄" and x.get("disp"):
                done_disp.add(x["disp"])
    done = []
    for st in steps:
        if st.get("done"):
            continue
        ok = False
        if st.get("pr") and REPO:
            g = sh_json(TWG, "bb", "prs", "get", "-r", REPO, str(st["pr"]), "-o", "json") or {}
            ok = g.get("state") == "MERGED"
        w = st.get("dispatch") or st.get("worker")
        if w and w in done_disp:
            ok = True
        if ok:
            done.append(dict(st))
    if done:
        with LOCK:  # onto the list as it is now: the lead may have changed it while the PRs were asked about
            fresh = json.load(open(STATUS))
            for st in (fresh.get("now") or {}).get("steps") or []:
                if st in done:
                    st["done"] = now_iso()
            write_json(STATUS, fresh)


def env_of(branch):
    for e in CFG["envs"]:
        b = e.get("branch") or ""
        if (b.endswith("/") and branch.startswith(b)) or branch == b:
            return e
    return None


# A card's step follows its own PRs. A check that began after the card was last put on a step (by its worker or the lead)
# puts a 조사 · 고치기 card on 검사, each run once ("checked": {PR: run}), so an old check does not undo a step back. A PR
# that ended is kept in "merged": {PR: {into: its branch, "" when it was given up, at: when}}; stage_of reads 합침 from it.
# A merge is also written at the front of the card's short line for the reader: 「<branch> 합침(#N)」 (a waiting
# environment's branch: 「release 합침(#N) · <env> 전」). Only cards with "pr": [N, ...] are touched.
def sync_cards(live):
    open_prs = {p["id"]: p for p in live.get("prs", [])}
    stamp = now_iso()
    # a card's worker opened a PR: its worktree's branch is the PR's source branch, so the card learns its PR by itself
    by_src = {p.get("src"): p["id"] for p in live.get("prs", []) if p.get("src")}
    ks = kinds()
    follows = lambda it: it.get("state") in ("run", "ready") and kind_of(it, ks).get("pr")  # only kinds that go through a PR (code · screen) follow one
    with LOCK:
        items = json.load(open(STATUS))["items"]
    # a folder several workers used in turn: its PR belongs to one still at work before an ended one, and to the one that
    # started last (without every start time: the first in Orca's list; plain workers by their last report). Only workers
    # of cards that follow PRs count.
    ours = {d for it in items if follows(it) for d in card_workers(it)}
    disp_branch, ended_worker, folders = {}, set(), {}
    for w in sorted(live.get("workers", []), key=lambda w: w.get("last") or "", reverse=True):
        if w.get("dispatch") in ours:
            path = (w.get("path") or "").split("::")[-1]  # Orca writes 「<repo id>::<folder>」
            folders.setdefault(path if os.path.isabs(path) else os.path.join(CFG["worktrees"], w.get("folder", "")), []).append(w)
    for path, ws in folders.items():
        ws = [w for w in ws if not w.get("finished")] or ws
        w = max(ws, key=lambda w: w["started"]) if all(w.get("started") for w in ws) else ws[0]
        head = git(path, "rev-parse", "--abbrev-ref", "HEAD")
        if head is not None:
            disp_branch[w["dispatch"]] = head.strip()
            if w.get("finished"):
                ended_worker.add(w["dispatch"])
    # Bitbucket is asked first, which may take minutes; the cards are then read and written at once, so nothing the lead
    # writes meanwhile is lost
    ask = {n for it in items if follows(it) for n in pr_numbers(it) if n not in open_prs and not pr_end(it, n)}
    told = {n: sh_json(TWG, "bb", "prs", "get", "-r", REPO, str(n), "-o", "json") or {} for n in sorted(ask)}
    with LOCK:
        data = json.load(open(STATUS))
        moved = see_phases(data["items"], ks)

        def follow(it):
            nonlocal moved
            if not follows(it):
                return
            if not isinstance(it.get("pr"), list):  # written by hand as one value ("#2939"): keep its numbers
                it["pr"] = pr_numbers(it)
            for k in ("dispatch", "workers"):
                if it.get(k) and not isinstance(it[k], list):
                    it[k] = [it[k]]
            k = kind_of(it, ks)
            over = merged(it, k) or it["pr"] and not any(n in open_prs for n in it["pr"])
            for d in card_workers(it):
                n = by_src.get(disp_branch.get(d))
                # an ended worker brings its card the PR it opened last, not one that comes after that card's PRs ended
                # and a PR that is on a card, finished or not, comes to no other by itself (the lead writes a shared one)
                if n and not any(n in pr_numbers(x) for x in data["items"]) and not (d in ended_worker and over):
                    it["pr"] = (it.get("pr") or []) + [n]
                    moved = True
            ended = ""  # when the PR that ended this time did
            for n in it.get("pr") or []:
                if not isinstance(n, int):
                    continue
                if n in open_prs:
                    p = open_prs[n]
                    if not p.get("run") or as_dict(it.get("checked")).get(str(n)) == p["run"]:
                        continue
                    it["checked"] = {**as_dict(it.get("checked")), str(n): p["run"]}
                    moved = True
                    # code: 조사 · 고치기 → 검사; screen also from 시안 · 허락
                    if p.get("check") in ("검사 중", "검사 통과") and (p.get("began") or stamp) > phase_since(it) and "검사" in k["steps"] and stage_of(it, ks) in k["steps"][1:k["steps"].index("검사")]:
                        set_phase(it, "검사", p.get("began") or stamp)  # a report sent since it began still counts
                    continue
                if not pr_end(it, n):
                    g = told.get(n) or {}  # written on the card just now: asked about next time
                    if g.get("state") not in ("MERGED", "DECLINED", "SUPERSEDED"):
                        continue
                    dest = ((g.get("destination") or {}).get("branch") or {}).get("name") or ""
                    at = local_time(g["updated_on"]) if g.get("updated_on") else stamp
                    it["merged"] = {**as_dict(it.get("merged")), str(n): {"into": dest if g["state"] == "MERGED" else "", "at": at}}
                    ended = max(ended, at)
                    moved = True
                dest = it["merged"][str(n)].get("into")
                if dest and f"합침(#{n})" not in (it.get("short") or ""):
                    e = env_of(dest)
                    head = f"{dest.split('/')[0]} 합침(#{n}) · {e['name']} 전" if e and e.get("waits") else f"{dest} 합침(#{n})"
                    it["short"] = head + " · " + (it.get("short") or "")
                    moved = True
            if ended and merged(it, k):
                # a kind without 합침 (tool: developer-only, nothing to deploy) is finished once its PRs are merged; a
                # worker's end the lead has not looked at yet (ready since after the merge) stays 「팀장 확인 중」
                state = "done" if "합침" not in k["steps"] else "run" if ended > (it.get("since") or "") else it["state"]
                if state != it["state"]:
                    it["state"], it["since"] = state, stamp
                    moved = True

        for it in data["items"]:
            try:
                follow(it)
            except Exception:  # a card written in a way nobody thought of: the others go on
                log_fail(f"sync_cards {it.get('no')}")
        if moved:
            data["updated"] = stamp
            write_json(STATUS, data)


# An answer typed (or pasted) in the lead's own window settles the card's question as a board answer does
# (user 12-22: a card kept its red 「결정」 desk after the answer went into the Orca window). The decision pages give a
# 「답 복사」 line 「[<page or card title>] 답: …」; a lead prompt with one marks the card whose title or decision page
# (compare / links) has that title, once, and only when the prompt came after the question was last written.
ANS_LINE = re.compile(r"\[([^\]\n]{2,200})\]\s*답:\s*([^\n]*)")
TITLE_TAG = re.compile(rb"<title>(.*?)</title>", re.S | re.I)
ANS_DONE = set()


def decide_text(d):
    """The question line of a card's "decide"; a card written as {q, compare} (not the AGENTS.md §1 form) gives its q,
    the same line kinds.js tidy shows, so feed answers match it on both sides."""
    if isinstance(d, dict):
        return str(d.get("q") or d.get("question") or d.get("text") or "정해 주세요")
    return d or ""


def decided_page(h):
    """(mtime) of a question's decision page (its compare) when decision-retag.py has tagged it 「decided」 (the user
    answered it in the lead window), else None. Only the question's compare page counts, not the card's other links."""
    p = urllib.parse.unquote(str(h).split("#")[0].split("?")[0])
    if p.startswith("file://"):
        p = p[7:]
    elif p.startswith("/file/"):
        p = p[5:]
    real = file_ok(p) if p.lower().endswith((".html", ".htm")) else None
    if not real:
        return None
    try:
        with open(real, "rb") as fh:
            head = fh.read(8192)
        if re.search(rb'name=["\']jy-kind["\']\s+content=["\']decided', head):
            return os.path.getmtime(real)
    except Exception:
        pass
    return None


def page_title(h):
    p = urllib.parse.unquote(str(h).split("#")[0].split("?")[0])
    if p.startswith("file://"):
        p = p[7:]
    if p.startswith("/f/") and CFG.get("features"):
        p = os.path.join(CFG["features"], p[3:])
    elif p.startswith("/file/"):
        p = p[5:]
    real = file_ok(p) if p.lower().endswith((".html", ".htm")) else None
    if not real:
        return ""
    try:
        with open(real, "rb") as fh:
            m = TITLE_TAG.search(fh.read(8192))
    except Exception:
        return ""
    return " ".join(_html.unescape(m.group(1).decode("utf-8", "replace")).split()) if m else ""


def window_answers():
    """(time, title, answer) of the user's prompts in the lead transcript's tail that carry a 「[제목] 답:」 line."""
    f = lead_file()
    if not f:
        return []
    out = []
    for line in lead_tail(f, os.stat(f)).splitlines():
        if b'"user"' not in line or "답:".encode() not in line:
            continue
        try:
            o = json.loads(line)
        except Exception:
            continue
        if o.get("type") != "user" or o.get("uuid") in ANS_DONE:
            continue
        c = (o.get("message") or {}).get("content")
        text = c if isinstance(c, str) else " ".join(x.get("text", "") for x in c or [] if isinstance(x, dict) and x.get("type") == "text")
        for m in ANS_LINE.finditer(text):
            try:
                at = datetime.datetime.fromisoformat(o["timestamp"].replace("Z", "+00:00")).astimezone().replace(tzinfo=None)
            except Exception:
                continue
            out.append((o.get("uuid"), at.isoformat(timespec="seconds"), " ".join(m.group(1).split()), m.group(2).strip()))
    return out


def sync_window_answers():
    sync_decided_pages()
    answers = window_answers()
    if not answers:
        return
    with LOCK:
        data = json.load(open(STATUS))
        try:
            feed = json.load(open(FEED))
        except Exception:
            feed = {}
        try:
            touched = json.load(open(TOUCHED))
        except Exception:
            touched = {}
        for uid, at, title, answer in answers:
            ANS_DONE.add(uid)
            for it in data["items"]:
                qs = open_asks(it, feed.get(str(it["no"])) or [])  # every question on the card (asks, or the older decide)
                if not qs:
                    continue  # nothing open, or already answered from the board
                if at < str((touched.get(str(it["no"])) or {}).get("at") or ""):
                    continue  # the question was written again after this answer
                # the answer names a question's own page, or the card (its title, a link) when it holds one question only
                q = next((x for x in qs if x["compare"] and page_title(x["compare"]) == title), None)
                if not q and len(qs) == 1:
                    hrefs = [l.get("href", "") for l in it.get("links") or [] if isinstance(l, dict)]
                    if title == " ".join(str(it.get("title") or "").split()) or title in {page_title(h) for h in hrefs if h}:
                        q = qs[0]
                if not q:
                    continue
                e = {"id": "win-" + str(uid), "at": at, "dir": "사용자 → 팀장", "kind": "결정",
                     "subject": (answer or "답함")[:160] + " (팀장 창에서 답함)", "decide": q["q"]}
                if q["id"] and not q["auto"]:
                    e["ask"] = q["id"]
                add_feed(it["no"], e)


def sync_decided_pages():
    """A card whose decision page is tagged 「decided」 is answered (user 12-24: the board still showed a question the user
    had answered in the lead window, because the lead never cleared the card's decide). Marks it answered in the feed,
    like an answer from the board, so every view puts it away; a question written again after the answer stays."""
    with LOCK:
        data = json.load(open(STATUS))
        try:
            feed = json.load(open(FEED))
        except Exception:
            feed = {}
        try:
            touched = json.load(open(TOUCHED))
        except Exception:
            touched = {}
        for it in data["items"]:
            for q in open_asks(it, feed.get(str(it["no"])) or []):
                mt = decided_page(q["compare"]) if q["compare"] else None
                if mt is None:
                    continue
                at = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(mt))
                if at < str((touched.get(str(it["no"])) or {}).get("at") or ""):
                    continue  # the question was written again after the page was answered
                e = {"id": "page-" + str(it["no"]) + "-" + str(int(mt)) + ("-" + q["id"] if q["id"] else ""), "at": at, "dir": "사용자 → 팀장", "kind": "결정",
                     "subject": "결정 페이지에서 답함 (팀장 창)", "decide": q["q"]}
                if q["id"] and not q["auto"]:
                    e["ask"] = q["id"]
                add_feed(it["no"], e)


WAKE = threading.Event()  # a card got another worker: the workers and rooms are read again now, not at the next half minute


def collect_once():
    for job in (reload_links, sync_mail, sync_notes, sync_now, sync_window_answers):
        try:
            job()
        except Exception:
            log_fail(job.__name__)
    live = collect()
    try:
        sync_cards(live)
    except Exception:
        log_fail("sync_cards")
    try:
        old = json.load(open(LIVE))
    except Exception:
        old = None
    if old is None or {k: v for k, v in old.items() if k != "at"} != live:
        live["at"] = now_iso()
        write_json(LIVE, live)


def collector():
    while True:
        WAKE.clear()
        try:
            collect_once()
        except Exception:  # one bad round must not end the thread: live.json would stay as it is until a restart
            log_fail("collect")
        WAKE.wait(30)


# Per card, when its words last changed (the board's 「마지막 기록 N분 전」). Edits come straight into status.json from
# the lead, not through this server, so a watcher compares each card with what it saw before.
TOUCHED = os.path.join(HERE, "touched.json")
STAGES = os.path.join(HERE, "stages.json")
# Per card, how long it has been in 「하는 중」: {"sec": time of the finished stretches, "on": start of the running one}.
# Waiting for the person or a merge does not count. Written only when a card starts or stops running.
WORKTIME = os.path.join(HERE, "worktime.json")


def note_worktime(items, stages, now):
    try:
        wt = json.load(open(WORKTIME))
    except Exception:
        wt = {}
    first = not wt
    changed = False
    for it in items:
        k, w = str(it.get("no")), wt.get(str(it.get("no")))
        run = it.get("state") == "run"
        if run and not (w and w.get("on")):
            # cards already running when this file is first made: count from their first step
            begun = sorted(v for s, v in (stages.get(k) or {}).items() if s != "접수") if first else []
            wt[k] = {"sec": (w or {}).get("sec", 0), "on": begun[0] if begun else now}
            changed = True
        elif not run and w and w.get("on"):
            try:
                gone = (datetime.datetime.fromisoformat(now[:19]) - datetime.datetime.fromisoformat(w["on"][:19])).total_seconds()
            except ValueError:
                gone = 0
            wt[k] = {"sec": int(w.get("sec", 0) + max(0, gone)), "on": None}
            changed = True
    if changed or first:
        write_json(WORKTIME, wt, None)

# The kinds of work and their steps live in kinds.json beside this file; the pages read the same file (kinds.js).
# A card without "kind" is "code".
KINDS_FILE = os.path.join(HERE, "kinds.json")
CODE_KIND = {"steps": ["접수", "조사", "고치기", "검사", "합침", "끝남"], "run": "고치기", "wait": [], "pr": True}


def kinds():
    try:
        k = json.load(open(KINDS_FILE))
        return k if "code" in k else {"code": CODE_KIND, **k}
    except Exception:
        return {"code": CODE_KIND}


def kind_of(it, ks=None):
    ks = ks or kinds()
    return ks.get(str(it.get("kind") or "code")) or ks["code"]


def phase_ok(k, phase):
    """A step a card can be put on by its phase or a worker's [step] report: one of its kind's steps between the first
    and the last, except the one the PR decides (합침)."""
    s = k["steps"]
    return phase in s[1:-1] and phase != "합침"


# The lead edits status.json by hand and may change a card's phase without its phase_at, or drop it: a step the server did
# not set itself gets the time the file was written. {card: (phase, phase_at) when last seen}; empty after a start.
PHASE_SEEN = {}


def see_phases(items, ks):
    """Dates the steps changed by hand on the cards just read from status.json (under LOCK). True: a card changed."""
    at, first, moved = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(os.path.getmtime(STATUS))), not PHASE_SEEN, False
    for it in items:
        try:
            moved = see_phase(it, ks, at, first) or moved
        except Exception:  # one card written in a way nobody thought of
            log_fail(f"see_phases {it.get('no')}")
    return moved


def see_phase(it, ks, at, first):
    moved = False
    no, phase, when = it.get("no"), it.get("phase"), it.get("phase_at")
    was = PHASE_SEEN.get(no)
    if not first and phase and (was is None or phase != was[0]):
        if not when or was and when == was[1]:
            it["phase_at"], moved = at, True
        if was:
            works_again(it, ks, phase, phase_since(it))
            moved = True
    elif was and was[1] and not when and phase == was[0]:
        it["phase_at"], moved = was[1], True
    PHASE_SEEN[no] = (phase, it.get("phase_at"))
    if phase == "합침" and it.pop("again", None):  # only the lead writes this step: the new work is over
        moved = True
    return moved


def phase_since(it):
    return str(it.get("phase_at") or "").replace(" ", "T")


def works_again(it, ks, phase, at):
    """A step before 검사 told after the merge is new work on the card: it shows, without waiting for its PR ("again", which
    merged compares with the merge). 검사 alone may be a look at what was merged."""
    s = kind_of(it, ks)["steps"]
    if "검사" in s and phase in s[:s.index("검사")]:
        it["again"] = at
        if not it.get("pr"):
            it["noted"] = it.get("short")  # the lead's 「develop 합침」 there is past


def step_told(it, ks, phase, at):
    """A worker's report names its step. The same step again keeps its time: the check that began since then still counts."""
    set_phase(it, phase, None if phase == stage_of(it, ks) else at)
    works_again(it, ks, phase, at)


def set_phase(it, phase, at=None):
    """The server's own change of a step (at: when it was reported)."""
    it["phase"] = phase
    if at:
        it["phase_at"] = at
    PHASE_SEEN[it.get("no")] = (phase, it.get("phase_at"))


def worker_line(it, ks, words):
    """A worker's words as the card's short line. "noted" keeps them, so that 「dev 배포」 in them is not taken for the lead's
    word that the work is merged; and where that word is all there is (a card without a PR), it stays."""
    if not it.get("pr") and merged(it, kind_of(it, ks)):
        return
    it["short"] = it["noted"] = words


def worker_ended(it, ks, words, stamp):
    """A worker of a card at work reported its end: the card keeps its step and reads 「팀장 확인 중」, whatever kind of work it is."""
    if phase_ok(kind_of(it, ks), stage_of(it, ks)):
        set_phase(it, stage_of(it, ks))
    it["state"] = "ready"
    it["since"] = stamp
    worker_line(it, ks, "팀원 끝냄: " + words)


# Whether a PR kind's card is merged. With PRs: what Bitbucket says of them ("merged", kept by sync_cards), never words:
# all of them ended and the one merged last went into a branch that is deployed (a feature's own work branch is not).
# Without a PR: the lead's short line says so at the start of one of its parts: 「<env> 배포」 for an environment a branch
# reaches at once, 「<env> 전」 for the waiting one, 「develop 합침」 or 「운영」, or the lead wrote it as the phase. kinds.js
# has the same test.
SHIPPED = re.compile(r"(?:^|[·,.→]\s*)(?:" + "|".join(["운영", "develop 합침"] + [re.escape(e["name"]) + (" 전" if e.get("waits") else " 배포") for e in CFG["envs"] if e.get("name")]) + ")")


def pr_numbers(it):
    p = it.get("pr")
    return [n for n in p if isinstance(n, int)] if isinstance(p, list) else [int(x) for x in re.findall(r"\d+", str(p or ""))]


def as_dict(x):
    return x if isinstance(x, dict) else {}


def pr_end(it, n):
    """How a PR of the card ended ({"into", "at"}), None when that is not known. Written in any other way (an older board,
    the lead's hand) it is not known: sync_cards asks again."""
    x = as_dict(as_dict(it.get("merged")).get(str(n)))
    return x if isinstance(x.get("into"), str) and isinstance(x.get("at"), str) else None


def card_workers(it):
    """The workers a card names: Orca's dispatch ids and plain names; one written by hand need not be a list."""
    return [d for k in ("dispatch", "workers") for d in (it[k] if isinstance(it.get(k), list) else [it.get(k)]) if d and isinstance(d, str)]


def merged(it, k):
    if not k.get("pr"):
        return False
    prs = pr_numbers(it)
    if not prs:
        return it.get("phase") == "합침" or it.get("short") != it.get("noted") and bool(SHIPPED.search(it.get("short") or ""))
    ended = [pr_end(it, n) for n in prs]
    if not all(ended):
        return False
    last = max((x for x in ended if x.get("into")), key=lambda x: x["at"], default=None)
    if last is None or str(it.get("again") or "") > last["at"]:
        return False  # every one was given up, or the card is worked on again
    return "합침" not in k["steps"] or last["into"] == "develop" or bool(env_of(last["into"]))


def stage_of(it, ks=None):
    """The step a card is at, as the graph draws it (code: 접수 → 조사 → 고치기 → 검사 → 합침 → 끝남).
    ready (its worker ended, the lead looks at it) stays at the step the work was on."""
    k = kind_of(it, ks)
    s = k["steps"]
    st = it.get("state")
    if st == "done":
        return s[-1]
    if st in ("run", "ready") and merged(it, k):
        return "합침" if "합침" in s else s[-1]  # a kind without 합침 ends at its merge
    if st in ("run", "ready"):
        p = it.get("phase")
        if p in ("병합 대기", "합침") and "검사" in s:  # no step any more, or a merge nobody confirmed: such a card is at 검사
            p = "검사"
        return p if phase_ok(k, p) else k["run"]
    return s[0]


# The 서류함 (office view): a card's links are its outputs (시안, 문서, 캡처). Links carry no time, so this file keeps
# when the server first saw each href and on which card; a link's own "at" wins on the page. The first run dates the
# links already there by their card's time, so they don't all look new.
OUTPUTS = os.path.join(HERE, "outputs.json")


JY_KIND = re.compile(rb"""<meta[^>]+name=["']jy-kind["'][^>]+content=["']([a-z]+)["']|<meta[^>]+content=["']([a-z]+)["'][^>]+name=["']jy-kind["']""", re.I)


def page_kind(h):
    """A page's own kind mark, <meta name="jy-kind" content="decision|decided|report|plan|explain"> in its first 4 KB
    (the decision-page rule many agents already follow); "" when it has none or is not a page on this Mac."""
    p = urllib.parse.unquote(str(h).split("#")[0].split("?")[0])
    if p.startswith("file://"):
        p = p[7:]
    if p.startswith("/f/") and CFG.get("features"):
        p = os.path.join(CFG["features"], p[3:])
    elif p.startswith("/file/"):
        p = p[5:]
    if not p.lower().endswith((".html", ".htm")):
        return ""
    real = file_ok(p)
    if not real:
        return ""
    try:
        with open(real, "rb") as fh:
            m = JY_KIND.search(fh.read(4096))
    except Exception:
        return ""
    return (m.group(1) or m.group(2)).decode().lower() if m else ""


# Decision pages (the 결정함 counts them as the person's own page viewer does): an .html file directly in the features
# folder whose own <meta name="jy-kind"> is "decision". Read only. The scan is cached on each file's mtime, so
# /events can ask every second and a page retagged 「decided」 (or deleted) leaves the board within that second.
TITLE_RE = re.compile(rb"<title[^>]*>(.*?)</title>", re.I | re.S)
_DPAGES = {"sig": None, "pages": [], "ver": 0}  # ver: bumped when the list changes (/events sends "changed")
_DPAGES_LOCK = threading.Lock()


def decision_pages_all():
    """[{title, name, mtime, href}] of every decision page, newest first; the cached list while no file changed."""
    root = CFG.get("features")
    sig = []
    try:
        for ent in os.scandir(root) if root else ():
            if ent.name.startswith(".") or not ent.name.lower().endswith((".html", ".htm")) or not ent.is_file():
                continue
            try:
                sig.append((ent.name, ent.stat().st_mtime))
            except OSError:
                pass
    except OSError:
        sig = []
    sig = tuple(sorted(sig))
    with _DPAGES_LOCK:
        if sig == _DPAGES["sig"]:
            return _DPAGES["pages"]
    pages = []
    for name, mt in sig:
        path = os.path.join(root, name)
        try:
            with open(path, "rb") as fh:
                head = fh.read(65536)
        except OSError:
            continue
        m = JY_KIND.search(head[:4096])
        if not m or (m.group(1) or m.group(2)).decode().lower() != "decision":
            continue
        t = TITLE_RE.search(head)
        title = " ".join(_html.unescape(t.group(1).decode("utf-8", "replace")).split()) if t else ""
        pages.append({"title": title or re.sub(r"\.html?$", "", name, flags=re.I), "name": name, "mtime": mt,
                      "href": "/file" + urllib.parse.quote(path)})
    pages.sort(key=lambda p: -p["mtime"])
    with _DPAGES_LOCK:
        if pages != _DPAGES["pages"]:
            _DPAGES["ver"] += 1
        _DPAGES["sig"], _DPAGES["pages"] = sig, pages
    return pages


def decision_pages_ver():
    decision_pages_all()
    return _DPAGES["ver"]


def decision_pages():
    """The decision pages the board shows on their own: not one that is already a card's question page (the compare
    link of any question on a card, `asks` or the older `decide`, answered or not: the question is counted, or was
    answered, on the card), so nothing is counted twice (review 218 #4)."""
    pages = decision_pages_all()
    if not pages:
        return []
    try:
        items = json.load(open(STATUS)).get("items") or []
    except Exception:
        items = []
    taken = set()
    for it in items:
        for q in card_asks(it) if isinstance(it, dict) else []:
            h = str(q["compare"] or "")
            if h.startswith("/f/"):  # the features folder's own address: the page list names the file itself
                h = "/file" + os.path.join(CFG.get("features") or FEATURES, urllib.parse.unquote(h[3:].split("?")[0].split("#")[0]))
            if h:
                taken.add(open_key(h))
    return [p for p in pages if open_key(p["href"]) not in taken]


# Which card links the person has really opened: a press on the board (POST /opened), or the page itself, on screen for
# two seconds in a browser window of its own (SEEN_JS, put into a /file/ page). The board counts the rest as 「안 본 것」.
OPENED = os.path.join(HERE, "opened.json")
# Both the address the page was opened with and the one it shows now: a page may rewrite its own ?query.
SEEN_JS = b"""<script>(function(){var e=performance.getEntriesByType("navigation")[0],u=e?new URL(e.name):location,n=0,t=setInterval(function(){if(document.visibilityState==="visible"&&document.hasFocus()&&++n>=4){clearInterval(t);fetch("/opened",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({hrefs:[u.pathname+u.search,location.pathname+location.search]})})}},500)})()</script>"""
# The board's viewer shows a /file/ page in a sandbox without an origin, where reading document.cookie or localStorage
# throws and a page built from the product's own code stays blank. There they get a stand-in that lives with the page.
BOX_JS = b"""<script>(function(){try{void document.cookie}catch(e){var c={};Object.defineProperty(document,"cookie",{configurable:true,get:function(){return Object.keys(c).map(function(k){return k+"="+c[k]}).join("; ")},set:function(v){var p=String(v).split(";")[0],i=p.indexOf("="),k=p.slice(0,i).trim();if(/max-age=(0|-)/i.test(v))delete c[k];else c[k]=p.slice(i+1).trim()}})}
["localStorage","sessionStorage"].forEach(function(n){try{void window[n]}catch(e){var m=new Map();Object.defineProperty(window,n,{configurable:true,value:{getItem:function(k){k=String(k);return m.has(k)?m.get(k):null},setItem:function(k,v){m.set(String(k),String(v))},removeItem:function(k){m.delete(String(k))},clear:function(){m.clear()},key:function(i){return Array.from(m.keys())[i]||null},get length(){return m.size}}})}})})()</script>"""


def open_key(h):
    """One name for a link however it is written: /file/…, file:///…, with or without this board's own address."""
    h = urllib.parse.unquote(str(h)).split("#")[0]
    h = re.sub(r"^http://(127\.0\.0\.1|localhost):%d(?=/)" % PORT, "", h)
    h = re.sub(r"^file://(localhost)?", "/file", h, flags=re.I)
    return "/file" + h if re.match(r"/(Users|Volumes|private|tmp)/", h) else h


def note_opened(hrefs):
    with LOCK:
        try:
            got = json.load(open(OPENED))
        except Exception:
            got = {}
        new = [k for k in map(open_key, hrefs) if k and k not in got]
        if new or not os.path.exists(OPENED):  # the first run writes it even when empty, or the first link would count as opened
            got.update({k: now_iso() for k in new})
            write_json(OPENED, got, None)


def note_outputs(items, now):
    if not os.path.exists(OPENED):  # the first run: what was there before this was kept counts as opened
        note_opened([ln["href"] for it in items for ln in it.get("links") or [] if isinstance(ln, dict) and ln.get("href")])
    try:
        seen = json.load(open(OUTPUTS))
        fresh = False
    except Exception:
        seen, fresh = {}, True
    changed = fresh
    for it in items:
        for ln in it.get("links") or []:
            h = isinstance(ln, dict) and ln.get("href")
            if h and h not in seen:
                seen[h] = {"first": (it.get("since") or it.get("added") or now) if fresh else now, "card": it.get("no")}
                changed = True
            if h and "kind" not in seen[h]:  # read once; a page that gains its mark later keeps the first answer
                seen[h]["kind"] = page_kind(h)
                changed = True
    if changed:
        write_json(OUTPUTS, seen, None)


def toucher():
    last = crew = None
    while True:
        try:
            m = os.path.getmtime(STATUS)
            if m != last:
                with LOCK:
                    data = json.load(open(STATUS))
                    if see_phases(data["items"], kinds()):
                        write_json(STATUS, data)
                last = m  # only now: a file caught half written is read again
                items = data["items"]
                now_crew = {str(d) for it in items for d in it.get("dispatch") or []}
                if crew is not None and now_crew - crew:
                    WAKE.set()
                crew = now_crew
                try:
                    seen = json.load(open(TOUCHED))
                except Exception:
                    seen = {}
                now = now_iso()
                changed = False
                for it in items:
                    h = hashlib.sha1(json.dumps([it.get(k) for k in ("title", "state", "short", "stage", "decide")], ensure_ascii=False).encode()).hexdigest()[:12]
                    k = str(it.get("no"))
                    if seen.get(k, {}).get("h") != h:
                        first = it.get("since") or it.get("added") or now  # first sight: no edit seen yet, so the card's own time
                        seen[k] = {"h": h, "at": now if k in seen else first}
                        changed = True
                try:
                    stages = json.load(open(STAGES))
                except Exception:
                    stages = {}
                sch = False
                ks = kinds()
                for it in items:
                    h = stages.setdefault(str(it.get("no")), {})
                    sg = stage_of(it, ks)
                    if sg not in h:
                        h[sg] = now if h else (it.get("since") or it.get("added") or now)
                        sch = True
                if sch:
                    write_json(STAGES, stages, None)
                note_worktime(items, stages, now)
                if changed:
                    write_json(TOUCHED, seen, None)
                note_outputs(items, now)
        except Exception:
            pass
        time.sleep(2)


def column(items, state):
    """Items of one column in board order: explicit order first, then number."""
    return sorted((it for it in items if it.get("state") == state), key=lambda it: (it.get("order", 10_000), it["no"]))


# Talk from the board: POST /say sends the person's words (or a decision button) to the lead and keeps them on the
# card's feed; POST /reply is how the lead answers on the same feed (reply.sh, mirror-hook.py). Board words are the
# person's instructions, except deploys to staging or production, production databases and merges to main, which the
# lead confirms again in its own window. In orca mode the lead window's handle is in lead.txt.
LEAD = os.path.join(HERE, "lead.txt")
RECENT = {}
# answers on their way (review 207, measured: two pages that took over one dead page's held answer both sent it while the
# lead's window was slow): a cid is taken before the delivery, and so is the question it answers; a failed delivery lets
# both go again (다시 보내기 keeps the cid). CIDS: cid → when taken. BUSY: (card, question id, words) → the cid on its way.
CIDS, BUSY = {}, {}
# Pictures and HTML pages put into the chat panel: saved here so the lead can open the file the message names
# (127.0.0.1 only; png/jpg/webp < 10 MB, .html < 5 MB). An uploaded page may be someone else's: it is only ever served
# with "Content-Security-Policy: sandbox", so its scripts run in an origin of their own and cannot call /say or /reply.
UPLOADS = os.path.join(HERE, "uploads")
UPLOAD_NAME = r"uploads/[0-9]{8}-[0-9]{6}-[0-9a-f]{8}\.(png|jpg|webp|html)"
HTML_MAX = 50 * 1024 * 1024
SANDBOX_CSP = "sandbox allow-scripts allow-forms allow-modals allow-popups"


def upload_line(p):
    return ("HTML: " if p.endswith(".html") else "그림: ") + os.path.join(HERE, p) + "\n"


def upload_words(pics):
    """What a message with only files says: 그림 2장 · HTML 1개."""
    h = sum(1 for p in pics if p.endswith(".html"))
    return " · ".join(w for w in (f"그림 {len(pics) - h}장" if len(pics) > h else "", f"HTML {h}개" if h else "") if w)
PICS = {b"\x89PNG\r\n\x1a\n": "png", b"\xff\xd8\xff": "jpg"}
RULE = ("현황판 말은 사용자 지시로 받습니다. 단 스테이징 · 운영 배포, 운영 DB, main 합치기는 팀장 창에서 다시 확인합니다. "
        f"답은 {os.path.join(HERE, 'reply.sh')} <번호> \"<답>\" 로 그 카드에(전체면 0).")


# ---------- the lead's live progress (GET /lead-live) ----------
# The lead is one Claude Code session whose transcript (JSONL) keeps growing. config.json "lead_log" names it: a folder
# (its newest *.jsonl) or a glob (newest match). Only the tail is read, and only again when the file changed.
# What leaves this server: Bash descriptions, file names of Read/Edit/Write, the lead's own words, mail subjects and
# pictures the lead looked at. Never a command, a tool result or file contents.
import glob as _glob

LEAD_TAIL = 2 * 1024 * 1024
LIVE_CACHE = {}  # file → ((file, mtime, size), progress, picture paths)
IMG_EXT = (".png", ".jpg", ".jpeg", ".gif", ".webp")
# tool name → (noun with counter, done verb, running verb)
TOOL_WORD = {"Bash": ("명령", "개", "실행함", "실행 중"), "Read": ("파일", "개", "읽음", "읽는 중"),
             "Edit": ("파일", "개", "고침", "고치는 중"), "MultiEdit": ("파일", "개", "고침", "고치는 중"),
             "Write": ("파일", "개", "만듦", "만드는 중"), "Grep": ("검색", "번", "함", "하는 중"),
             "Glob": ("검색", "번", "함", "하는 중")}


LEAD_MARK = "현황판 말은 사용자 지시로 받습니다".encode()  # say_to_lead's rule line: only mail to the lead carries it (a worker in the same folder also gets 「현황판에서 사용자가 보냄」 mail since 12-21)
LEAD_SEEN = {}  # (file, mtime, size) → whether its tail holds a board word


def lead_tail(f, st):
    with open(f, "rb") as fh:
        fh.seek(max(0, st.st_size - LEAD_TAIL))
        return fh.read()


def lead_file():
    """The newest transcript that holds a board word (workers started in the lead's folder write beside it), else the newest."""
    if not LEAD_LOG:
        return None
    pat = os.path.join(LEAD_LOG, "*.jsonl") if os.path.isdir(LEAD_LOG) else LEAD_LOG
    try:  # (local) the managing session named in the ledger header, kept in lead_session.txt by work-board-serve
        sid = open(os.path.join(HERE, "lead_session.txt")).read().strip()
        own = [f for f in _glob.glob(pat) if sid and os.path.basename(f) == sid + ".jsonl"]
        if own:
            return max(own, key=os.path.getmtime)
    except OSError:
        pass
    try:
        newest = {}
        for f in _glob.glob(pat):
            st = os.stat(f)
            b = os.path.basename(f)  # the same session can sit under several profiles: keep its newest copy
            if os.path.isfile(f) and time.time() - st.st_mtime < 86400 and (b not in newest or st.st_mtime > newest[b][1].st_mtime):
                newest[b] = (f, st)
    except OSError:
        return None
    files = sorted(newest.values(), key=lambda x: -x[1].st_mtime)[:6]
    for f, st in files:
        key = (f, st.st_mtime, st.st_size)
        if key not in LEAD_SEEN:
            try:
                LEAD_SEEN[key] = LEAD_MARK in lead_tail(f, st)
            except OSError:
                LEAD_SEEN[key] = False
            if len(LEAD_SEEN) > 200:
                LEAD_SEEN.clear()
        if LEAD_SEEN.get(key) and os.path.basename(f) not in WORKER_FILE.values():
            return f
    return files[0][0] if files else None


def mail_head(text):
    """「──── From: NAME (addr) (kind) ────\\nSubject: S」 → (name, subject); None when it is not agent mail."""
    m = re.match(r"\s*─+\s*From:\s*(.+?)\s*─+\s*\n(?:Subject:\s*(.*))?", text)
    if not m:
        return None
    frm = re.sub(r"\s*\((handoff|message|question|status|worker_done|escalation|[a-z_]+)\)\s*$", "", m.group(1))
    frm = re.sub(r"^.*\((.+?)\)$", r"\1", frm).strip()  # 「BOARD_7050 (board_7050)」 → 「board_7050」
    return frm[:60], (m.group(2) or "").strip()[:160]


def is_prompt(o):
    """A user line that starts a turn: words from a person, the board or an agent, not a tool result or a local echo."""
    if o.get("type") != "user" or o.get("isMeta") or o.get("isSidechain") or o.get("isCompactSummary"):
        return False
    c = (o.get("message") or {}).get("content")
    if isinstance(c, str):
        return not re.match(r"\s*<(local-command|command-|artifact-content|system-reminder)", c)
    return any(b.get("type") == "text" for b in c or []) and not any(b.get("type") == "tool_result" for b in c or [])


def tool_line(name, inp):
    base = lambda k: os.path.basename(str(inp.get(k) or "")) or "파일"
    if name == "Bash":
        return str(inp.get("description") or "명령 실행")[:140]
    if name in ("Read", "Edit", "MultiEdit", "Write"):
        return base("file_path")
    if name == "NotebookEdit":
        return base("notebook_path")
    if name in ("Grep", "Glob"):
        return "검색"
    return name.split("__")[-1][:60]  # an MCP tool or Agent/Skill: its name only, never its input


def short_model(m):
    """claude-opus-5-5 → Opus 5.5; anything else as it is."""
    x = re.match(r"claude-([a-z]+)-(\d+)-(\d+)", str(m or ""))
    return f"{x.group(1).capitalize()} {x.group(2)}.{x.group(3)}" if x else str(m or "")[:30]


def plan_of(rows):
    """The agent's own step list: its last TodoWrite, or the tasks it made with TaskCreate / TaskUpdate.
    [{"text", "status": pending|in_progress|completed}] or None."""
    plan, tasks, made = None, {}, {}
    for o in rows:
        content = (o.get("message") or {}).get("content") or []
        if not isinstance(content, list):
            continue
        for b in content:
            if not isinstance(b, dict):
                continue
            if b.get("type") == "tool_use":
                n, inp = b.get("name"), b.get("input") or {}
                if n == "TodoWrite" and isinstance(inp.get("todos"), list):
                    plan = [{"text": str(t.get("content") or "")[:120], "status": t.get("status") or "pending"} for t in inp["todos"] if isinstance(t, dict)]
                    tasks = {}
                elif n == "TaskCreate":
                    made[b.get("id")] = str(inp.get("subject") or inp.get("description") or "")[:120]
                elif n == "TaskUpdate" and str(inp.get("taskId") or "") in tasks:
                    t = tasks[str(inp["taskId"])]
                    if inp.get("status") == "deleted":
                        del tasks[str(inp["taskId"])]
                    else:
                        t["status"] = inp.get("status") or t["status"]
                        t["text"] = str(inp.get("subject") or t["text"])[:120]
            elif b.get("type") == "tool_result" and b.get("tool_use_id") in made:
                txt = b.get("content")
                txt = txt if isinstance(txt, str) else " ".join(c.get("text", "") for c in txt or [] if isinstance(c, dict))
                m = re.search(r"#(\d+)", txt or "")
                if m:
                    tasks[m.group(1)] = {"text": made.pop(b["tool_use_id"]), "status": "pending"}
                    plan = None
    if tasks:
        plan = [tasks[k] for k in sorted(tasks, key=int)]
    return plan or None


def tools_of(rows, n=3):
    """The model of the last answer, the tool count and the last n tools (name and the same safe line as the live view)."""
    model, count, recent = "", 0, []
    for o in rows:
        msg = o.get("message") or {}
        if o.get("type") != "assistant":
            continue
        if msg.get("model") != "<synthetic>":  # an error line the client wrote, not a model
            model = msg.get("model") or model
        for b in msg.get("content") or []:
            if isinstance(b, dict) and b.get("type") == "tool_use":
                count += 1
                recent.append({"name": b.get("name") or "", "line": tool_line(b.get("name") or "", b.get("input") or {})})
    return short_model(model), count, recent[-n:][::-1]


SUBS = {}  # helper's record file → what was read of it so far (sub_read)
SUB_LOCK = threading.Lock()
SUB_BACK = 32 * 1024 * 1024
SUB_QUIET = 600  # a helper silent for this long without its last answer counts as stopped


def sub_read(log, st):
    """One helper's record, read on from the last place. Kept per tool call as in the worker's record (wlog_item): never a
    command, a tool result, a file's contents, the words it was given or its own."""
    ep = lambda o: datetime.datetime.strptime(o["timestamp"][:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=datetime.timezone.utc).timestamp()
    s = SUBS.get(log)
    if not s or s["pos"] > st.st_size:
        s = SUBS[log] = {"pos": max(0, st.st_size - SUB_BACK), "items": [], "n": 0, "model": "", "start": 0, "sec": 0, "on": 0, "end": "", "text": False}
    s["used"] = time.time()
    if st.st_size == s["pos"]:
        return s
    with open(log, "rb") as fh:
        fh.seek(s["pos"])
        data = fh.read()
    data = data[:data.rfind(b"\n") + 1]
    s["pos"] += len(data)

    def over(how, at):
        s["sec"] += max(0, at - s["on"]) if s["on"] else 0
        s["on"], s["end"] = 0, how

    for l in data.split(b"\n"):
        if b'"type":"user"' in l and b'"type":"tool_result"' in l:  # only that it came: what it holds is never read
            s["text"] = False
            continue
        if b'"type":"assistant"' not in l and b'"type":"user"' not in l:
            continue
        try:
            o = json.loads(l)
            at = ep(o)
        except (ValueError, KeyError, TypeError):
            continue
        msg = o.get("message") or {}
        c = msg.get("content")
        if o.get("type") == "user" and not o.get("isMeta"):
            words = c if isinstance(c, str) else " ".join(str(b.get("text") or "") for b in c or [] if isinstance(b, dict))
            if words.startswith("[Request interrupted"):
                over("stopped", at)
                continue
            s["start"] = s["start"] or at
            s["on"], s["end"], s["text"] = s["on"] or at, "", False
        elif o.get("type") == "assistant" and isinstance(c, list):
            made_up = msg.get("model") == "<synthetic>"  # an error line the client wrote, not the model
            s["model"] = s["model"] if made_up else msg.get("model") or s["model"]
            s["start"] = s["start"] or at
            s["on"], s["end"] = s["on"] or at, ""
            kinds_ = [b.get("type") for b in c if isinstance(b, dict)]
            s["text"] = "text" in kinds_ and "tool_use" not in kinds_
            for i, b in enumerate(c):
                if isinstance(b, dict) and b.get("type") == "tool_use":
                    s["n"] += 1
                    s["items"].append(wlog_item(o.get("uuid") or s["n"], i, at * 1000, b))
            if s["text"] and msg.get("stop_reason") in ("end_turn", "stop_sequence"):
                over("stopped" if made_up else "done", at)
    del s["items"][:-WLOG_MAX]
    return s


def sub_view(log):
    """What the board shows of one helper, or None: the work it was given (the description of its call), what it does now,
    how long it has worked, 하는 중 · 끝남 · 멈춤."""
    try:
        st = os.stat(log)
        info = json.load(open(log[:-6] + ".meta.json"))
        with SUB_LOCK:
            s = sub_read(log, st)
            xs = s["items"][-40:]
            s = {k: v for k, v in s.items() if k != "items"}
    except Exception:
        return None
    age = time.time() - st.st_mtime
    state = s["end"] or ("run" if age < (60 if info.get("finished") else SUB_QUIET) else "done" if s["text"] else "stopped")
    sec, on = s["sec"], s["on"]
    if state != "run" and on:
        sec, on = sec + max(0, st.st_mtime - on), 0
    desc = str(info.get("description") or "").strip()
    said = next((x for x in reversed(xs) if x.get("x")), xs[-1] if xs else None)
    return {"id": os.path.basename(log)[:-6], "type": str(info.get("agentType") or "")[:40], "desc": desc[:200] if HANGUL.search(desc) else "",
            "model": short_model(s["model"]) or str(info.get("model") or "").capitalize(), "tools": s["n"],
            "recent": [{"name": WLOG_WORD.get(x.get("t"), "도구 사용").split()[0], "line": wlog_line(x)} for x in xs[-3:][::-1]],
            "run": state == "run", "state": state, "now": wlog_line(said) if said and state == "run" else "",
            "sec": int(sec), "on": int(on), "start": int(s["start"]), "ago": int(age)}


def subagents_of(f):
    """The helpers this session called that wrote in the last 30 minutes (Claude Code keeps them in <session>/subagents).
    The running ones first, in the order they were called, so a card keeps its place; then the newest that ended."""
    out = []
    for meta in _glob.glob(_glob.escape(f[:-6]) + "/subagents/*.meta.json"):
        log = meta[:-10] + ".jsonl"
        try:
            if time.time() - os.path.getmtime(log) > 1800:
                continue
        except OSError:
            continue
        v = sub_view(log)
        if v:
            out.append(v)
    with SUB_LOCK:
        for k in [k for k, v in SUBS.items() if time.time() - v["used"] > 3600]:
            del SUBS[k]
    out.sort(key=lambda a: (not a["run"], a["start"] if a["run"] else a["ago"], a["id"]))
    return out[:40]


def helper_log(of, hid):
    """GET /helper-log?of=lead|<dispatch>&id=<helper>: what one helper did, or None. Only the helpers of the
    lead's session and of the workers on the board."""
    if not re.fullmatch(r"agent-[A-Za-z0-9_-]{1,80}", hid or "") or not re.fullmatch(r"[\w.:-]{1,80}", of or ""):
        return None
    f = lead_file() if of == "lead" else worker_file(of) if PLAIN else brief_file(of)
    log = f and os.path.join(f[:-6], "subagents", hid + ".jsonl")
    v = sub_view(log) if log else None
    if not v:
        return None
    with SUB_LOCK:
        return dict(v, ok=True, items=list(SUBS[log]["items"]))


MACHINES = {}  # transcript → {"pos": read up to here, "run": {tool use id: [what, start, end at the latest, task id]}}
MACHINE_BACK = 64 * 1024 * 1024


def machines_of(f):
    """Commands this session left running in the background (a server, a wait for a check): what each does and since when.
    Read on from the last place; one ends with its task notification, when the session stops it itself (no notification then),
    or at its own time limit (a restart tells nothing)."""
    ep = lambda t: datetime.datetime.strptime(t[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=datetime.timezone.utc).timestamp()
    try:
        with LOCK:
            size = os.path.getsize(f)
            m = MACHINES.get(f)
            if not m or m["pos"] > size:
                m = MACHINES[f] = {"pos": max(0, size - MACHINE_BACK), "run": {}}
            with open(f, "rb") as fh:
                fh.seek(m["pos"])
                data = fh.read()
            data = data[:data.rfind(b"\n") + 1]
            m["pos"] += len(data)
            for l in data.split(b"\n"):
                begun, over = b'"run_in_background"' in l, b"<tool-use-id>" in l
                told = b"running in background with ID: " in l or b"Successfully stopped task: " in l
                if not (begun or over or told) or b'"type":"api-request' in l[:80]:
                    continue
                try:
                    r = json.loads(l)
                except ValueError:
                    continue
                c = (r.get("message") or {}).get("content")
                if r.get("type") == "assistant" and isinstance(c, list):
                    for x in c:
                        i = x.get("input") if isinstance(x, dict) and x.get("type") == "tool_use" and x.get("name") == "Bash" else None
                        if i and i.get("run_in_background") is True:
                            t = ep(r["timestamp"])
                            m["run"][x["id"]] = [str(i.get("description") or "명령 실행")[:80], t, t + min(float(i.get("timeout") or 1800000) / 1000, 7200), ""]
                elif r.get("type") in ("user", "queue-operation"):
                    for x in c if told and isinstance(c, list) else []:
                        if not (isinstance(x, dict) and x.get("type") == "tool_result"):
                            continue
                        s = x["content"] if isinstance(x.get("content"), str) else json.dumps(x.get("content"), ensure_ascii=False)
                        k = re.search(r"running in background with ID: (\w+)", s)
                        if k and x.get("tool_use_id") in m["run"]:
                            m["run"][x["tool_use_id"]][3] = k.group(1)
                        k = re.search(r"Successfully stopped task: (\w+)", s)
                        if k:
                            m["run"] = {i: v for i, v in m["run"].items() if v[3] != k.group(1)}
                    s = l.decode("utf-8", "replace")
                    for n in re.findall(r"<task-notification>.*?</task-notification>", s, re.S):
                        k = re.search(r"<tool-use-id>([^<]+)<", n)
                        if k and "<status>" in n:
                            m["run"].pop(k.group(1), None)
            now = time.time()
            m["run"] = {k: v for k, v in m["run"].items() if v[2] > now}
            return [{"desc": v[0], "ago": int(now - v[1])} for v in sorted(m["run"].values(), key=lambda v: v[1])][:6]
    except Exception:
        return []


def lead_parse(lines):
    rows = []
    for ln in lines:
        try:
            rows.append(json.loads(ln))
        except Exception:
            continue
    rows = [o for o in rows if not o.get("isSidechain")]
    plan = plan_of(rows)
    model, _, recent = tools_of(rows)
    start = next((i for i in range(len(rows) - 1, -1, -1) if is_prompt(rows[i])), None)
    seg = rows[start + 1:] if start is not None else rows
    t0 = rows[start].get("timestamp") if start is not None else next((o.get("timestamp") for o in rows if o.get("timestamp")), None)
    steps, imgs, pending, last_end = [], [], {}, False
    group = None

    def close():
        nonlocal group
        group = None

    for o in seg:
        t = o.get("type")
        if t == "attachment":
            a = o.get("attachment") or {}
            if a.get("type") == "queued_command":
                pr = a.get("prompt")
                txt = pr if isinstance(pr, str) else " ".join(b.get("text", "") for b in pr or [] if isinstance(b, dict))
                h = mail_head(txt)
                if h:
                    close()
                    steps.append({"k": "mail", "from": h[0], "subject": h[1]})
            continue
        if t == "user":
            for b in (o.get("message") or {}).get("content") or []:
                if isinstance(b, dict) and b.get("type") == "tool_result":
                    pending.pop(b.get("tool_use_id"), None)
            continue
        if t != "assistant":
            continue
        msg = o.get("message") or {}
        for b in msg.get("content") or []:
            bt = b.get("type")
            if bt == "text" and b.get("text", "").strip():
                close()
                steps.append({"k": "text", "text": b["text"].strip()[:3000]})
            elif bt == "tool_use":
                name, inp = b.get("name") or "", b.get("input") or {}
                if group is None:
                    group = {"k": "tools", "count": {}, "order": [], "items": [], "imgs": [], "ids": []}
                    steps.append(group)
                word = TOOL_WORD.get(name, ("도구", "개", "씀", "쓰는 중"))
                key = word[0] + word[2]
                if key not in group["count"]:
                    group["order"].append((key, word))
                group["count"][key] = group["count"].get(key, 0) + 1
                group["items"].append({"name": name, "line": tool_line(name, inp)})
                group["ids"].append(b.get("id"))
                pending[b.get("id")] = (group, len(group["items"]) - 1)
                fp = str(inp.get("file_path") or "")
                if name == "Read" and fp.lower().endswith(IMG_EXT):
                    imgs.append(fp)
                    group["imgs"].append(len(imgs) - 1)
        last_end = msg.get("stop_reason") == "end_turn" and not pending
    done = bool(last_end)
    if done and steps and steps[-1]["k"] == "text":
        steps.pop()  # the last words are the answer itself; the chat shows it from the feed
    run_id = next(reversed(pending), None) if pending and not done else None
    out_steps, now = [], ""
    for s in steps:
        if s["k"] != "tools":
            out_steps.append(s)
            continue
        run_ix = pending[run_id][1] if run_id and pending[run_id][0] is s else None
        run_key = None
        if run_ix is not None:
            w = TOOL_WORD.get(s["items"][run_ix]["name"], ("도구", "개", "씀", "쓰는 중"))
            run_key = w[0] + w[2]
        parts = [f"{w[0]} {s['count'][k]}{w[1]} {w[3] if k == run_key else w[2]}" for k, w in s["order"]]
        g = {"k": "tools", "label": " 및 ".join(parts), "run": run_ix is not None,
             "items": [i["line"] for i in s["items"]], "imgs": s["imgs"],
             "imgn": [os.path.basename(imgs[n]) for n in s["imgs"]]}  # file names, shown when a picture cannot be opened
        if run_ix is not None:
            g["now"] = s["items"][run_ix]["line"]
        out_steps.append(g)
    if not done and out_steps:
        z = out_steps[-1]
        now = z.get("now") or (z["text"].splitlines()[0][:120] if z["k"] == "text" else (z.get("items") or [""])[-1])
    at = next((o.get("timestamp") for o in reversed(seg) if o.get("timestamp")), t0)
    return {"ok": True, "start": t0, "at": at, "done": done, "steps": out_steps[-60:], "now": now,
            "plan": plan, "model": model, "recent": recent}, imgs


def live_of(f):
    """The progress of one transcript, parsed again only when the file changed. None when unreadable."""
    try:
        st = os.stat(f)
    except OSError:
        return None
    key = (f, st.st_mtime, st.st_size)
    with LOCK:
        hit = LIVE_CACHE.get(f)
        if hit and hit[0] == key:
            return hit[1], hit[2]
    try:
        lines = lead_tail(f, st).decode("utf-8", "replace").splitlines()
        if st.st_size > LEAD_TAIL:
            lines = lines[1:]  # the first line is cut in half
        out, imgs = lead_parse(lines)
        out["plan"] = out.get("plan") or jy_plan(f)
    except Exception:
        return None
    with LOCK:
        if len(LIVE_CACHE) > 20:
            LIVE_CACHE.clear()
        LIVE_CACHE[f] = (key, out, imgs)
    return out, imgs


def lead_live():
    try:  # workers started in the lead's own folder write beside it: learn their files first, so they are not taken for the lead
        for w in json.load(open(LIVE)).get("workers") or []:
            if w.get("dispatch") and w["dispatch"] not in WORKER_FILE:
                worker_file(w["dispatch"])
    except Exception:
        pass
    f = lead_file()
    r = live_of(f) if f else None
    if not r:
        return {"ok": False}, []
    return dict(r[0], subagents=subagents_of(f), machines=machines_of(f)), r[1]


# ---------- a worker's live progress (GET /worker-live?d=<dispatch>) ----------
# Claude Code keeps a session under projects/<its folder with every other character turned into "-">. A worker's
# folder comes from live.json (orca mode); its transcript there is the one that holds its dispatch id (the brief).
WORKER_FILE = {}  # dispatch → transcript file name (the session can sit under several profiles)


def projects_roots():
    if not LEAD_LOG:
        return []
    base = LEAD_LOG.rstrip("/")
    root = os.path.dirname(base if os.path.isdir(base) else os.path.dirname(base))
    return [r for r in _glob.glob(root) if os.path.isdir(r)]


def holds(f, needle, st):
    """Whether the transcript names needle: its head and tail first, the whole file only when they do not."""
    try:
        with open(f, "rb") as fh:
            if needle in fh.read(512 * 1024) or needle in lead_tail(f, st):
                return True
            fh.seek(0)
            prev = b""
            while True:
                chunk = fh.read(4 * 1024 * 1024)
                if not chunk:
                    return False
                if needle in prev + chunk:
                    return True
                prev = chunk[-len(needle):]
    except OSError:
        return False


def worker_file(dispatch):
    try:
        live = json.load(open(LIVE))
    except Exception:
        return None
    w = next((x for x in live.get("workers") or [] if x.get("dispatch") == dispatch), None)
    if not w or not w.get("path"):
        return None
    folder = w["path"].split("::")[-1]
    enc = re.sub(r"[^A-Za-z0-9]", "-", folder)
    newest = {}
    for r in projects_roots():
        for f in _glob.glob(os.path.join(_glob.escape(os.path.join(r, enc)), "*.jsonl")):
            try:
                st = os.stat(f)
            except OSError:
                continue
            b = os.path.basename(f)
            if time.time() - st.st_mtime < 86400 and (b not in newest or st.st_mtime > newest[b][1].st_mtime):
                newest[b] = (f, st)
    known = WORKER_FILE.get(dispatch)
    if known in newest:
        return newest[known][0]
    needle = dispatch.encode()
    for b, (f, st) in sorted(newest.items(), key=lambda x: -x[1][1].st_mtime)[:30]:
        if holds(f, needle, st):
            WORKER_FILE[dispatch] = b
            return f
    return None


def brief_file(dispatch):
    """(local) The worker's own transcript: the one whose first 256 KB (its brief) names the dispatch id. Other sessions
    in the same folder can name the id later (the lead reading worker lists), so a whole-file match is not enough."""
    try:
        w = next((x for x in json.load(open(LIVE)).get("workers") or [] if x.get("dispatch") == dispatch), None)
    except Exception:
        return None
    if not w or not w.get("path"):
        return None
    enc = re.sub(r"[^A-Za-z0-9]", "-", w["path"].split("::")[-1])
    hit = BRIEF_FILE.get(dispatch)
    if hit and os.path.exists(hit):
        return hit
    if time.time() - BRIEF_MISS.get(dispatch, 0) < 60:  # not found a moment ago: the folder is read again once a minute, not on every poll
        return None
    needle, best = dispatch.encode(), None
    for r in projects_roots():
        for f in _glob.glob(os.path.join(_glob.escape(os.path.join(r, enc)), "*.jsonl")):
            try:
                st = os.stat(f)
                if time.time() - st.st_mtime > 86400 or (best and st.st_mtime <= best[1]):
                    continue
                with open(f, "rb") as fh:
                    for ln in fh:
                        if needle in ln and is_brief(ln):
                            best = (f, st.st_mtime)
                            break
            except OSError:
                continue
    if best:
        BRIEF_FILE[dispatch] = best[0]
    else:
        BRIEF_MISS[dispatch] = time.time()
    return best[0] if best else None


BRIEF_FILE = {}
BRIEF_MISS = {}


def is_brief(ln):
    """A prompt the session was given (its brief or a follow-up), not a tool result that only shows the id."""
    try:
        o = json.loads(ln)
    except Exception:
        return False
    if o.get("type") != "user" or o.get("isMeta"):
        return False
    c = (o.get("message") or {}).get("content")
    return isinstance(c, str) or (isinstance(c, list) and not any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c))


def jy_plan(f):
    """(local) The jy-mods plan board of the session behind transcript f (~/.claude/state/jy-plan-<session>.json):
    this user's agents draw their steps there (through a REPL script), not with TodoWrite."""
    if not f:
        return None
    try:
        s = json.load(open(os.path.expanduser("~/.claude/state/jy-plan-" + os.path.basename(f)[:-6] + ".json")))
    except Exception:
        return None
    return [{"text": str(x.get("text") or "")[:120], "status": x.get("status") or "pending"} for x in s.get("steps") or [] if isinstance(x, dict)] or None


def worker_live(dispatch):
    if not re.fullmatch(r"[A-Za-z0-9_:-]{1,80}", dispatch or ""):
        return {"ok": False}, []
    if not PLAIN:  # Orca knows the worker's own transcript; a worker in the lead's folder made the file search find the lead's
        return worker_live_log(dispatch), []
    f = worker_file(dispatch)
    r = live_of(f) if f else None
    if not r:
        return {"ok": False}, []
    return dict(r[0], subagents=subagents_of(f), machines=machines_of(f)), r[1]



# ---------- a session's own talk for its room in the chat (GET /session-talk?id=<orca session id>, POST /session-say) ----------
# (local, user 12-31) A penguin that is an Orca session without a card (an igloo's guest, an igloo's 관리 세션) opens a room
# of its own: its recent words and the person's, read from Orca (`orca agent read`: a chat's history and a terminal agent's
# own transcript alike; a chat session leaves no transcript Orca links to it, 01-01), and a box that types into its Orca
# window. Only a session `orca agent list` names now is typed into, and only on the person's press (do_POST: local, the
# board page's own origin, JSON); what it said is read for the board page of this account only (do_GET).
SESS_N = 30  # the words a room shows
SESS_READ_N = 100  # the entries asked of Orca (its most): a tool call is an entry too, and a busy session makes many
SESS_WAIT = 8  # seconds a room waits for Orca: a slow Orca stops that room only, never the board
SESS_FRESH = 2  # a read this young answers a room that asked while it ran
SESS_READS = {}  # orca session id → [lock, (read at, (messages or None, why, entries read))]: memory only, the words go in no file
SESS_HUNG = f"Orca 가 {SESS_WAIT}초 안에 답하지 않아 대화를 읽지 못했습니다 · Orca 가 켜져 있는지 확인하세요"
SESS_REFUSED = "Orca 가 이 세션의 대화를 주지 않았습니다 · Orca 에서 이 세션을 직접 여세요"
SESS_MAX = 4000  # the longest words a session room types into a window


def listed_agent(oid):
    if not re.fullmatch(r"[0-9a-f-]{8,64}", oid or ""):
        return None
    return next((a for a in AGENTS_RAW if a.get("orcaSessionId") == oid), None)


# A user line that no person typed: Orca's mail notice, a worker brief from the coordinator, Claude Code's own notices.
NOT_HUMAN = re.compile(r"\s*(You have \d+ orchestration messages?\b|Please carry out this task from my Orca coordinator|"
                       r"You are working inside Orca\b|Caveat: The messages below were generated|\[Request interrupted by user|"
                       r"Stop hook feedback:|Base directory for this skill:|This session is being continued from a previous)")


def human_part(p):
    """A person's words without what was injected into them (<system-reminder> blocks); a paste keeps its words, not its tag."""
    p = re.sub(r"<(system-reminder|local-command-[a-z]+|command-[a-z]+)>.*?</\1>", "", p, flags=re.S)
    return re.sub(r"</?pasted_content[^>]*>", "", p).strip()


def session_read(oid):
    """(messages oldest first, "", entries read) of what the session said, as its room draws them ({r, t, at}; Orca gives
    an entry no time); (None, why, 0) when Orca cannot tell. Orca gives the last SESS_READ_N entries at most and no way
    further back, so a session busy with tools for that long shows no words (the room says so: noWords). Tools, errors and what no person typed stay out. One read of a session at a
    time: a room asking while Orca is still on it waits for that read and gets its answer."""
    with LOCK:
        if len(SESS_READS) > 50:
            SESS_READS.clear()
        box = SESS_READS.setdefault(oid, [threading.Lock(), None])
    if not box[0].acquire(timeout=SESS_WAIT + 1):
        return box[1][1] if box[1] else (None, SESS_HUNG, 0)
    try:
        if box[1] and time.time() - box[1][0] < SESS_FRESH:
            return box[1][1]
        try:
            out = subprocess.run([ORCA, "agent", "read", oid, "--limit", str(SESS_READ_N), "--json"], capture_output=True, text=True, timeout=SESS_WAIT, env=ENV)
            d = json.loads(out.stdout)
            entries = d["result"]["entries"] if d.get("ok") is not False else None
            ans = (talk_of(entries)[-SESS_N:], "", len(entries)) if isinstance(entries, list) else (None, SESS_REFUSED, 0)
        except subprocess.TimeoutExpired:
            ans = (None, SESS_HUNG, 0)
        except Exception:
            ans = (None, SESS_REFUSED, 0)
        box[1] = (time.time(), ans)
        return ans
    finally:
        box[0].release()


def talk_of(entries):
    """The room's lines: the person's ("u"), the session's ("a"), Orca mail to the session ("m", one line a mail) and an
    automation's prompt ("auto"); neither of the last two is the person's though Orca records them as a user's line."""
    out, sender, autos = [], mail_sender(), dict(AUTOS["v"])
    for e in entries:
        if not isinstance(e, dict) or e.get("kind") != "message" or e.get("role") not in ("user", "assistant"):
            continue
        t = str(e.get("text") or "")
        if e["role"] == "user":
            t = human_part(t)
            mail = mail_lines(t, sender)
            if mail is not None:
                out += mail
                continue
            if NOT_HUMAN.match(t):
                continue
            name = autos.get(" ".join(t.split()))
            if name is not None:
                out.append({"r": "auto", "name": name[:80], "t": t.strip()[:8000], "at": ""})
                continue
        t = t.strip()
        if t:
            out.append({"r": "u" if e["role"] == "user" else "a", "t": t[:8000], "at": ""})
    return out


# Orca mail as it lands in an agent's talk: 「──── From: <HANDLE> (<handle>) [URGENT] (<type>) ────」 (a priority or
# another mark in brackets, or none, before the type), 「Subject: …」, the words, 「[Payload: {…}]」 and 「[Reply: …]」
# lines, a rule of 60, then Orca's notices for the agent ([Agent mail. …], [Orca: …]). The words may hold a rule of their
# own, so a mail ends at its last rule of 60; what follows besides Orca's notices a person wrote.
MAIL_HEAD = re.compile(r"^─{2,} From: (.*?) \(([^()\n]*)\)(?: \[[^\]\n]*\])* \(([\w-]+)\) ─{2,}[ \t]*$", re.M)
MAIL_RULE = re.compile(r"^─{60}[ \t]*$", re.M)
MAIL_NOTE = re.compile(r"\[(Payload|Reply|To give this worker|To answer|Agent mail)\b")
MAIL_AFTER = re.compile(r"\[(Agent mail\.|Orca: )")
BOARD_SAID = re.compile(r"^말: ", re.M)


def mail_lines(t, sender):
    """The lines of a user's line that holds Orca mail, a mail each; None when it holds none."""
    heads = list(MAIL_HEAD.finditer(t))
    if not heads:
        return None
    out = []

    def person(words):
        words = words.strip()
        if words and not NOT_HUMAN.match(words):
            out.append({"r": "u", "t": words[:8000], "at": ""})
    person(t[:heads[0].start()])
    for i, h in enumerate(heads):
        block = t[h.end():heads[i + 1].start() if i + 1 < len(heads) else len(t)]
        rule = ([None] + list(MAIL_RULE.finditer(block)))[-1]
        after = block[rule.end():] if rule else ""
        lines = (block[:rule.start()] if rule else block).strip("\n").split("\n")
        subj = lines.pop(0)[8:].strip() if lines and lines[0].startswith("Subject:") else ""
        if h.group(2).lower().startswith("board_"):  # the board's own mail: what the person said there
            person(board_said("\n".join(lines), subj))
        else:
            out.append(mail_line(h, lines, subj, sender))
        person("\n".join(ln for ln in after.split("\n") if not MAIL_AFTER.match(ln)))
    return out


def mail_line(h, lines, subj, sender):
    payload, words = {}, []
    for ln in lines:
        if ln.startswith("[Payload: "):
            try:
                payload = json.loads(ln[10:].rstrip()[:-1])
            except Exception:
                pass
        elif not MAIL_NOTE.match(ln):
            words.append(ln)
    body = "\n".join(words).strip()
    return dict(sender(h.group(2), payload if isinstance(payload, dict) else {}), r="m", kind=MAIL_KIND.get(h.group(3), "메일"),
                subject=orca_words(subj)[:300], t=(body or subj)[:8000], at="")


def board_said(body, subj):
    """What the person said in a mail the board sent for them (say_to_lead · say_to_worker · pick_to_lead): the 「말:」
    words, without the pictures' lines and the rule for the agent after them; a pick without words is its subject."""
    m = BOARD_SAID.search(body)
    if not m:
        return re.sub(r"^\[현황판\][^:]*: ?", "", subj)
    words = body[m.end():].rsplit("\n\n", 1)[0].split("\n")
    while words and re.match(r"(그림|HTML): ", words[-1]):
        words.pop()
    return "\n".join(words)


def mail_sender():
    """Who sent a mail, from its handle and payload: {"who", "no", "lead"}: the lead, a card's worker (by its dispatch),
    else 「팀원」."""
    lead = lead_handle().split(":")[-1].lower()
    try:
        items = json.load(open(STATUS)).get("items") or []
    except Exception:
        items = []
    cards = {}
    for it in items:
        ds = it.get("dispatch") or []
        for d in [ds] if isinstance(ds, str) else ds:
            cards[d] = it

    def who(handle, payload):
        h = handle.lower()
        if lead and lead in h:
            return {"who": "팀장", "no": 0, "lead": True}
        it = cards.get(payload.get("dispatchId") or (h[9:] if h.startswith("dispatch:") else ""))
        name = worker_name(it) if it else ""
        return {"who": "팀원 " + name if name else f"{it['no']}번 팀원" if it else "팀원", "no": it["no"] if it else 0, "lead": False}
    return who


AUTOS = {"v": []}  # (prompt with its spaces made one, name) of Orca's automations, read with the agents


def read_automations():
    d = sh_json(ORCA, "automations", "list", "--json", wait=8)
    if d is not None:
        r = d.get("result") or {}
        AUTOS["v"] = [(" ".join(str(a.get("prompt")).split()), str(a.get("name") or "자동 실행")) for a in r.get("automations") or []
                      if isinstance(a, dict) and len(str(a.get("prompt") or "").strip()) >= 8]


# ---------- Claude accounts ----------
# The top bar names the Claude account the lead and the workers use, and picks another (orca account list · select). Of
# Orca's answer only each account's id, the part of its address before "@", its organization's name (「개인」 for one
# named after an address), whether it must sign in again and which one is in use reach the page; none of it is written
# to a file. On a switch, from here or in Orca, Orca lets each idle Claude chat go and starts it under the account in use
# at its next turn; one amid a turn (or waiting on an answer, or with work in the background) goes on under the account
# before until it is done. So at a switch the board notes, in memory, the chats amid a turn with the account before
# (ACCT_SEEN), and forgets each when its turn ends. A terminal's Claude follows Orca's setting for a switch (keep it,
# restart it, or ask), which the board cannot read: it is not counted.
ACCT_WAIT = 8
ACCT_PICK_WAIT = float(os.environ.get("BOARD_ACCT_WAIT") or 30)  # a test's shorter limit for a switch (seconds)
ACCT_BUSY = ("working", "waiting", "blocked")
ACCT_KEY = secrets.token_hex(16)  # the board page gets it with GET /accounts; a pick sends it back (X-Board-Key)
ACCT = {"t": 0, "v": None}
ACCT_SEEN = {}
ACCT_READ, ACCT_PICK = threading.Lock(), threading.Lock()
ACCT_ID = re.compile(r"[\w-]{1,80}")
ACCT_HUNG = "Orca 가 답하지 않아 바꾸지 못했습니다. Orca 가 켜져 있는지 확인하세요."
ACCT_REFUSED = "Orca 가 이 계정으로 바꾸지 않았습니다. Orca 의 계정 설정에서 이 계정을 확인하세요."
ACCT_GONE = "이 계정은 Orca 의 계정 목록에 없습니다. 창을 닫고 다시 여세요."
ACCT_SIGN = "이 계정은 로그인이 풀려 바꾸지 못합니다. Orca 의 계정 설정에서 다시 로그인하세요."


def accounts_on():
    return not PLAIN and os.path.isfile(ORCA) and os.access(ORCA, os.X_OK)


def accounts_get(fresh=False):
    """{"cur": id or "system", "rows": [{id, name, org, sign}]} of Orca's Claude accounts; None when Orca cannot tell. A
    read that finds another account in use than the last one (a pick here or in Orca) notes the chats amid a turn with
    the account before."""
    with ACCT_READ:
        if not fresh and ACCT["v"] and time.time() - ACCT["t"] < 15:
            return ACCT["v"]
        try:
            out = subprocess.run([ORCA, "account", "list", "--agent", "claude", "--json"], capture_output=True, text=True, timeout=ACCT_WAIT, env=ENV)
            r = json.loads(out.stdout)["result"]
            rows = [{"id": a["id"], "name": str(a.get("email") or "").split("@")[0][:60], "org": acct_org(a.get("organizationName")), "sign": a.get("needsSignIn") is True}
                    for a in r.get("accounts") or [] if isinstance(a, dict) and isinstance(a.get("id"), str) and ACCT_ID.fullmatch(a["id"]) and a["id"] != "system"]
            act = r.get("activeAccountId")
        except Exception:
            return None
        v = {"cur": act if any(x["id"] == act for x in rows) else "system", "rows": rows}
        was = ACCT["v"]["cur"] if ACCT["v"] else None
        acct_note(was if was and was != v["cur"] else None)
        ACCT.update(t=time.time(), v=v)
        return v


def acct_org(name):
    """An organization's name for the page: Claude names a personal one after its address (「<address>'s Organization」),
    which stays in Orca."""
    name = str(name or "")
    return "개인" if "@" in name else name[:80]


def acct_note(was):
    """At a switch (was: the account before), each Claude chat amid a turn goes on under was; a noted one whose turn has
    ended, or that is gone, is under the account in use."""
    agents = list(AGENTS_RAW)
    if not agents:
        return  # Orca did not answer: nothing is known to have ended
    busy = {a.get("orcaSessionId") for a in agents
            if a.get("agent") == "claude" and a.get("kind") == "chat" and a.get("state") in ACCT_BUSY and a.get("orcaSessionId")}
    if was:
        for sid in busy:
            ACCT_SEEN.setdefault(sid, was)
    for sid in [x for x in list(ACCT_SEEN) if x not in busy]:
        del ACCT_SEEN[sid]


def acct_usage():
    """{account id: {"seen", "win": {window: {"pct", "reset"}}}} of Claude from Orca's readings, a window whose reset has
    passed too (the page says so); the Mac's own login is "default" there."""
    try:
        series = json.load(open(CFG["usage"])).get("series") or {}
    except Exception:
        return {}
    out = {}
    for key, v in series.items():
        parts, pts = key.split("|"), (v or {}).get("points") or []
        if len(parts) != 4 or parts[1] != "claude" or not pts:
            continue
        seen, pct, reset = (list(pts[-1]) + [None, None, None])[:3]
        if not isinstance(pct, (int, float)):
            continue
        a = out.setdefault("system" if parts[2] == "default" else parts[2], {"seen": 0, "win": {}})
        a["seen"] = max(a["seen"], seen or 0)
        a["win"][parts[3]] = {"pct": round(pct), "reset": reset}
    return out


def accounts_view():
    """What the page shows of the accounts: {"ok": False} on a board without them (plain, no Orca), {"ok": False,
    "later": True} when Orca gave no list this time (late or stuck), which leaves the page as it was."""
    if not accounts_on():
        return {"ok": False}
    v = accounts_get()
    if not v:
        return {"ok": False, "later": True}
    lead, before = lead_handle().split(":")[-1], {}
    for sid, acc in list(ACCT_SEEN.items()):
        if acc != v["cur"]:
            g = before.setdefault(acc, {"id": acc, "n": 0, "lead": False})
            g["n"] += 1
            g["lead"] = g["lead"] or sid == lead
    use = acct_usage()
    ids = {r["id"] for r in v["rows"]} | {"system"}
    return {"ok": True, "key": ACCT_KEY, "cur": v["cur"], "rows": v["rows"] + [{"id": "system", "name": "", "org": "", "sign": False, "sys": True}],
            "use": {k: u for k, u in use.items() if k in ids}, "before": sorted((g for g in before.values() if g["id"] in ids), key=lambda g: -g["n"])}


def account_pick(aid):
    """(status, answer) of picking the Claude account the lead and the workers use (an idle chat from its next turn,
    one amid a turn after it)."""
    with ACCT_PICK:
        v = accounts_get(fresh=True)
        if not v:
            return 200, {"ok": False, "why": ACCT_HUNG}
        row = next((r for r in v["rows"] if r["id"] == aid), None)
        if aid != "system" and not row:
            return 404, {"ok": False, "why": ACCT_GONE}
        if row and row["sign"]:
            return 200, {"ok": False, "why": ACCT_SIGN}
        if aid != v["cur"]:
            try:
                subprocess.run([ORCA, "account", "select", "--agent", "claude", "--account", aid, "--json"], capture_output=True, text=True, timeout=ACCT_PICK_WAIT, env=ENV)
            except OSError:
                return 200, {"ok": False, "why": ACCT_HUNG}
            except subprocess.TimeoutExpired:
                pass  # Orca may have switched and answered late: the list tells
            v = accounts_get(fresh=True)
            if not v:
                return 200, {"ok": False, "why": ACCT_HUNG}
            if v["cur"] != aid:
                return 200, {"ok": False, "why": ACCT_REFUSED}
        return 200, accounts_view()


def session_place(oid):
    """(worktree name, igloo name) of the room that lists this session in live.json."""
    try:
        rooms = json.load(open(LIVE)).get("rooms") or []
    except Exception:
        return "", ""
    r = next((r for r in rooms if any(s.get("sid") == oid for s in r.get("sessions") or [])), None)
    if not r:
        return "", ""
    top = next((x for x in rooms if x.get("id") == r.get("top")), r)
    label = lambda x: x.get("folder") if "/" in (x.get("name") or "") else x.get("name") or x.get("folder") or ""
    return label(r), label(top)


SESS_SEEN = {}  # orca session id → its last title while it was listed (a session gone from the list keeps its name)


def session_talk(oid):
    a = listed_agent(oid)
    if not a:
        # gone from the list: its past talk stays readable, nothing is typed into it
        msgs = session_read(oid)[0] if re.fullmatch(r"[0-9a-f-]{8,64}", oid or "") else None
        if msgs is None:
            return {"ok": False, "why": "지금 목록에 없는 세션입니다"}
        return {"ok": True, "listed": False, "id": oid, "title": SESS_SEEN.get(oid, ""), "state": "", "room": "", "igloo": "",
                "can": False, "why": "지금 목록에 없는 세션입니다 · 지난 대화만 볼 수 있고 보낼 수는 없습니다", "msgs": msgs, "read": True}
    SESS_SEEN[oid] = a.get("title") or SESS_SEEN.get(oid, "")
    room, igloo = session_place(oid)
    can = a.get("kind") == "terminal" and bool(a.get("paneKey"))  # the window itself is found when words go (session_term)
    out = {"ok": True, "listed": True, "id": oid, "title": a.get("title") or "", "state": a.get("state") or "", "room": room, "igloo": igloo,
           "can": can, "why": "" if can else "Orca 창이 없는 세션이라 보낼 수 없습니다", "msgs": [], "read": False}
    msgs, why, n = session_read(oid)
    if msgs is not None:
        out["msgs"], out["read"], out["noWords"] = msgs, True, not msgs and n > 0
    else:
        # the room says why where its talk would be, under the talk it showed; the box stays as it was (words being
        # written keep their place): sending asks Orca itself and says when it did not go
        out["readWhy"] = why
    return out


def session_say(oid, text):
    """Type the person's words into the session's own Orca window and press Enter (type_into): only into the window
    Orca shows the session's agent in right now (session_term)."""
    a = listed_agent(oid)
    if not a or a.get("kind") != "terminal":
        return False
    term = session_term(oid)
    # a window named in the list (a later Orca may name it) must be that same window
    if not term or (a.get("terminalHandle") and a.get("terminalHandle") != term):
        return False
    return type_into(term, text)


def term_panes():
    """{"<tab id>:<leaf id>": terminal handle} of every Orca terminal now (Orca names an agent's window by that pane key,
    not by its handle: `orca agent list` and `agent show` carry no terminalHandle, 12-31); None when Orca cannot tell."""
    d = sh_json(ORCA, "terminal", "list", "--json")
    if d is None:
        return None
    r = d.get("result", d)
    ts = r.get("terminals") if isinstance(r, dict) else r
    return {f"{t.get('tabId')}:{t.get('leafId')}": t["handle"] for t in ts or [] if isinstance(t, dict) and str(t.get("handle") or "").startswith("term_")}


def session_term(oid):
    """The handle of the one window the session's agent runs in now, "" when there is none or Orca cannot tell. The list
    is read every round; a session that ended since leaves a shell in its window, and one resumed elsewhere leaves its
    old window a shell: words typed there and Enter would run as a command (tried 12-31 in a test window, review 218).
    Orca shows an ended session no place within a second. The window checked is the window typed into."""
    j = sh_json(ORCA, "agent", "show", oid, "--json")
    places = (j.get("result") or {}).get("places") if isinstance(j, dict) else None
    keys = {x.get("paneKey") for x in places or [] if isinstance(x, dict) and x.get("kind") == "terminal" and x.get("paneKey")}
    if len(keys) != 1:  # none, or the session open in two windows: which one is not ours to guess
        return ""
    return (term_panes() or {}).get(keys.pop(), "")


def agent_in_term(term):
    """Whether Orca shows an agent running in this terminal now (a worker's window can outlive its agent, review 218)."""
    pane = next((k for k, h in (term_panes() or {}).items() if h == term), None)
    if not pane:
        return False
    d = sh_json(ORCA, "agent", "list", "--json")
    r = (d or {}).get("result", d) or {}
    agents = (r.get("agents") if isinstance(r, dict) else r) or []
    return any(isinstance(a, dict) and a.get("kind") == "terminal" and a.get("paneKey") == pane for a in agents)

# ---------- a worker's work record for its card room (GET /worker-log?d=<dispatch>, orca mode) ----------
# What the worker actually did, read through `orca orchestration worker-read` (Orca knows the worker's own transcript;
# a worker in the lead's folder made /worker-live find the lead's file). Only while a room asks: at most one read per
# dispatch every WLOG_GAP seconds, and only the new part (the cursor Orca returns). Kept in worker-log/<dispatch>.json
# (machine data, not tracked) so the record stays after the worker is gone. Kept per tool call: its kind and one safe
# line — a command's description only when it is Korean, a file's name, a search's words. Never a command, a tool
# result, the model's own thinking or text (English), or a mail (the room has the mail already).
WLOG_DIR = os.path.join(HERE, "worker-log")
WLOG_GAP = 3
WLOG_MAX = 800
WLOG_LOCKS = {}
IMG_EXT = (".png", ".jpg", ".jpeg", ".gif", ".webp")
HANGUL = re.compile(r"[가-힣]")


def wlog_item(mid, i, ts, b):
    name, inp = str(b.get("name") or ""), b.get("input") or {}
    if not isinstance(inp, dict):
        inp = {}
    base = lambda k: os.path.basename(str(inp.get(k) or ""))[:80]
    it = {"id": f"{mid}#{i}", "at": int(ts or 0)}
    if name == "Bash":
        d = str(inp.get("description") or "")
        d = re.sub(r"\s*\(truncated\)$", "", d)
        return dict(it, t="cmd", x=d[:120] if HANGUL.search(d) else "")
    if name == "Read":
        p = str(inp.get("file_path") or "")
        if p.lower().endswith(IMG_EXT):
            return dict(it, t="img", x=base("file_path"), p=p)
        return dict(it, t="read", x=base("file_path"))
    if name in ("Edit", "MultiEdit", "Write", "NotebookEdit"):
        return dict(it, t="edit", x=base("file_path") or base("notebook_path"))
    if name in ("Grep", "Glob"):
        return dict(it, t="find", x="")
    if name == "WebSearch":
        return dict(it, t="web", x=str(inp.get("query") or "")[:100])
    if name == "WebFetch":
        return dict(it, t="web", x=urllib.parse.urlsplit(str(inp.get("url") or "")).netloc[:80])
    words = {"Skill": "기술 불러옴", "Agent": "보조 일꾼 부름", "Task": "보조 일꾼 부름", "TodoWrite": "할 일 목록 고침",
             "TaskCreate": "할 일 목록 고침", "TaskUpdate": "할 일 목록 고침", "ToolSearch": "도구 찾음"}
    return dict(it, t="tool", x=words.get(name, "연결 도구" if name.startswith("mcp__") else ""))


def wlog_read(d, cursor):
    """One worker-read page set: (items, next cursor, running, ok). Starts at the tail when there is no cursor."""
    items, pev, run, ok, model = [], [], None, False, ""
    for _ in range(6):
        cmd = [ORCA, "orchestration", "worker-read", "--dispatch", d, "--json", "--limit", "200" if cursor else "300"]
        if cursor:
            cmd += ["--cursor", cursor]
        j = sh_json(*cmd)
        r = (j or {}).get("result") if isinstance(j, dict) else None
        if not isinstance(r, dict):
            break
        ok = True
        st = (r.get("projection") or {}).get("stage") or {}
        run = (r.get("status") or {}).get("liveness") == "live" and st.get("activity") == "working"
        model = ((r.get("projection") or {}).get("provider") or {}).get("model") or model
        t = r.get("transcript") or {}
        msgs = t.get("messages") or []
        for m in msgs:
            if m.get("role") != "assistant":
                continue  # thinking, mail and the worker's own words stay out
            bs = [b for b in m.get("blocks") or [] if isinstance(b, dict)]
            for i, b in enumerate(bs):
                if b.get("type") == "tool-call":
                    items.append(wlog_item(m.get("id") or "", i, m.get("timestamp"), b))
                    if b.get("name") in ("TodoWrite", "TaskCreate", "TaskUpdate") and isinstance(b.get("input"), dict):
                        # the worker's own step list: kept as Claude transcript rows, so plan_of reads them as for /worker-live
                        res = next((x.get("output") for x in bs if x.get("type") == "tool-result" and (not b.get("callId") or x.get("callId") in (None, b.get("callId")))), "")
                        cid = b.get("callId") or f"{m.get('id')}#{i}"
                        pev.append({"id": f"{m.get('id')}#{i}", "at": int(m.get("timestamp") or 0), "row": {"message": {"content": [
                            {"type": "tool_use", "id": cid, "name": b["name"], "input": b["input"]},
                            {"type": "tool_result", "tool_use_id": cid, "content": str(res or "")[:200]}]}}})
        cursor = t.get("nextCursor") or cursor
        if len(msgs) < 200:
            break
    return items, pev, cursor, run, ok, model


def worker_log(d):
    if PLAIN or not re.fullmatch(r"ctx_[A-Za-z0-9_-]{1,60}", d or ""):
        return None
    with LOCK:
        cards = json.load(open(STATUS)).get("items", [])
    if not any(d in ([x] if isinstance(x, str) else x) for x in (it.get("dispatch") or [] for it in cards)):
        return None  # only the workers of a card on this board
    f = os.path.join(WLOG_DIR, d + ".json")
    try:
        rec = json.load(open(f))
    except Exception:
        rec = {"cursor": "", "items": [], "run": True, "read": 0}
    try:
        w = next((x for x in json.load(open(LIVE)).get("workers") or [] if x.get("dispatch") == d), None)
    except Exception:
        w = None
    alive = bool(w and not w.get("finished"))
    lk = WLOG_LOCKS.setdefault(d, threading.Lock())
    # a gone worker is read once more (its last steps), then only from the file
    if (alive or rec.get("run")) and time.time() - rec.get("read", 0) >= WLOG_GAP and lk.acquire(blocking=False):
        try:
            new, pev, cur, run, ok, model = wlog_read(d, rec.get("cursor"))
            if not ok and rec.get("cursor"):  # the cursor went stale (a new source): read the tail again
                new, pev, cur, run, ok, model = wlog_read(d, "")
            if ok:
                for key, add, keep in (("items", new, WLOG_MAX), ("pev", pev, 300)):
                    have = {x["id"]: n for n, x in enumerate(rec.setdefault(key, []))}
                    for x in add:
                        if x["id"] in have:
                            rec[key][have[x["id"]]] = x
                        else:
                            rec[key].append(x)
                    rec[key] = sorted(rec[key], key=lambda x: x["at"])[-keep:]
                rec.update(cursor=cur, run=bool(run and alive), model=model or rec.get("model", ""))
            elif not alive:
                rec["run"] = False
            rec["read"] = time.time()
            os.makedirs(WLOG_DIR, exist_ok=True)
            write_json(f, rec, indent=None)
        finally:
            lk.release()
    return rec


WLOG_WORD = {"cmd": "명령 실행", "read": "파일 읽음", "edit": "파일 고침", "find": "코드 찾기", "web": "웹 찾기", "tool": "도구 사용", "img": "그림 봄"}


def wlog_line(x):
    w = WLOG_WORD.get(x.get("t"), "도구 사용")
    return x.get("x") if x.get("t") == "cmd" and x.get("x") else w + (" · " + x["x"] if x.get("x") else "")


def worker_live_log(d):
    """(orca mode) /worker-live from the worker's own record: what the card's 자세히 step bar and the office bubble read.
    The same fields as the transcript view, without its steps (the card room draws the record itself)."""
    rec = worker_log(d)
    # the helpers and machines of the worker's room: read from its own transcript on this Mac the same way as the lead's
    # (Orca's record has neither); none when that file is not found
    f = brief_file(d)
    room = {"subagents": subagents_of(f), "machines": machines_of(f)} if f else {"subagents": [], "machines": []}
    if rec is None or not rec.get("items"):
        p = jy_plan(f)  # (local) no record read yet: the worker's own plan board still shows its step
        if not p:
            return dict(room, ok=False)
        t = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        return dict(room, ok=True, done=False, start=t, at=t, steps=[], now="", plan=p, model="", tools=0, recent=[])
    xs = rec["items"]
    iso = lambda ms: datetime.datetime.fromtimestamp(ms / 1000, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    run = bool(rec.get("run"))
    return {"ok": True, "done": not run, "start": iso(xs[0]["at"]), "at": iso(xs[-1]["at"]), "steps": [],
            "now": wlog_line(xs[-1]) if run else "", "plan": plan_of([e["row"] for e in rec.get("pev") or []]) or jy_plan(f),
            "model": short_model(rec.get("model")), "tools": len(xs),
            "recent": [{"name": WLOG_WORD.get(x.get("t"), "도구 사용").split()[0], "line": wlog_line(x)} for x in xs[-3:][::-1]],
            **room}


def worker_log_view(d):
    rec = worker_log(d)
    if rec is None:
        return {"ok": False}
    return {"ok": True, "run": bool(rec.get("run")),
            "items": [{k: v for k, v in x.items() if k != "p"} for x in rec.get("items", [])]}


def worker_log_img(d, iid):
    rec = worker_log(d) or {}
    x = next((x for x in rec.get("items", []) if x.get("id") == iid and x.get("t") == "img"), None)
    return x and x.get("p")

# ---------- this Mac's work files over http (GET /file/<absolute path>) ----------
# Card links often name a file on this Mac (file:///Users/… or /Users/…); a page on http://127.0.0.1 may not open
# file:// addresses, so the board serves them itself. The path stays in the address, so a page's own pictures, styles
# and scripts (relative links) come the same way. Only files under the work folders: config "worktrees", the
# features folder and ~/orca/workspaces; never a ".." step, a hidden folder other than .dev (and not .dev/capture),
# .env files, secrets or other credentials.
FILE_ROOTS = [r for r in {os.path.realpath(x) for x in (CFG["worktrees"], CFG["features"], os.path.expanduser("~/orca/workspaces")) if x}
              if os.path.isdir(r)]
FILE_DENY = re.compile(r"(^\.env|secret|credential|password|passwd|token|cookie|\.pem$|\.key$|\.p12$|\.keystore$|\.jks$|id_rsa|id_ed25519)", re.I)


def file_ok(raw):
    """The real path of /file/<raw> when the board may serve it, else None."""
    parts = raw.split("/")
    if not raw.startswith("/") or ".." in parts:
        return None
    for i, seg in enumerate(parts):
        if seg.startswith(".") and not (seg == ".dev" and (i + 1 >= len(parts) or parts[i + 1] != "capture")):
            return None
    if FILE_DENY.search(os.path.basename(raw)):
        return None
    real = os.path.realpath(raw)
    if not os.path.isfile(real) or FILE_DENY.search(os.path.basename(real)):
        return None
    if not any(real == r or real.startswith(r + os.sep) for r in FILE_ROOTS):
        return None
    if any(seg.startswith(".") and seg != ".dev" for seg in real.split(os.sep)) or (os.sep + ".dev" + os.sep + "capture" + os.sep) in real:
        return None
    return real


def pic_kind(head):
    for magic, ext in PICS.items():
        if head.startswith(magic):
            return ext
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    return None


def add_feed(no, entry):
    try:
        feed = json.load(open(FEED))
    except Exception:
        feed = {}
    lst = feed.setdefault(str(no), [])
    if entry.get("cid"):  # a resend of the same chat message replaces its failed try
        lst[:] = [x for x in lst if x.get("cid") != entry["cid"]]
    lst.append(entry)
    del lst[:-KEEP]
    write_json(FEED, feed)


# Talk routed to a card. The lead answers words that came to 전체 (no card) with a mark on its first line,
# 「[[93]]」, 「[[93,96]]」 or 「[[현황판]]」 (a topic card's name): the answer then lands in those cards' rooms, and the
# person's words it answers (the ones in 전체 since the lead's last answer there) move along to the first of them.
# The chat panel draws a moved run in 전체 as one line that opens the room. No mark: the answer stays where it came.
MARK = re.compile(r"^\s*\[\[([^\[\]\n]{1,80})\]\]\s*")
# Topic cards: long-lived rooms for talk that has no work card (kinds.json "topic"). Never on the kanban · office ·
# graph, only in the chat list. These are made at start when missing; the lead's mark makes a new one by its name.
# They take numbers below 0 (-1, -2, …), so the lead's next card number does not move.
DEFAULT_TOPICS = ["현황판", "미리보기", "배포"]


def split_mark(full):
    """(the mark's tokens, the answer without the mark)."""
    m = MARK.match(full or "")
    if not m:
        return [], full
    toks = [t.strip() for t in re.split(r"[,·/]", m.group(1)) if t.strip()]
    return toks, full[m.end():].lstrip("\n")


def topic_key(s):
    return re.sub(r"\s+", "", str(s or "")).lower()


def ensure_topics(names, data):
    """Topic cards for these names (made when missing) → their numbers. data is status.json, changed in place."""
    have = {topic_key(it.get("title")): it["no"] for it in data["items"] if it.get("kind") == "topic"}
    out = []
    for n in names:
        k = topic_key(n)
        if not k:
            continue
        if k not in have:
            no = min([it.get("no", 0) for it in data["items"]] + [0]) - 1  # below 0: card numbers stay the lead's
            data["items"].append({"no": no, "title": str(n).strip()[:40], "kind": "topic", "state": "todo", "added": now_iso()})
            have[k] = no
        out.append(have[k])
    return out


def mark_targets(toks):
    """Card numbers a mark names: a number of a card the board has, or a topic name (a new one is made)."""
    if not toks:
        return []
    with LOCK:
        data = json.load(open(STATUS))
        nos = {it.get("no") for it in data["items"]}
        out, names = [], []
        for t in toks:
            d = re.fullmatch(r"(-?\d+)\s*번?", t)
            if d:
                if int(d.group(1)) in nos:
                    out.append(int(d.group(1)))
            elif len(t) <= 20:
                names.append(t)
        if names:
            before = len(data["items"])
            out += ensure_topics(names, data)
            if len(data["items"]) != before:
                write_json(STATUS, data, 2)
    return list(dict.fromkeys(out))


def route_reply(no, entry, targets):
    """Puts the lead's answer on its card(s); answered words from 전체 move with it. Under LOCK."""
    try:
        feed = json.load(open(FEED))
    except Exception:
        feed = {}
    rid = entry["id"]
    for k in list(feed):  # the same turn answered again: its earlier copies go, wherever they landed
        feed[k] = [x for x in feed[k] if x.get("id") != rid and not str(x.get("id", "")).startswith(rid + "@")]
    if not targets:
        feed.setdefault(str(no), []).append(entry)
        del feed[str(no)][:-KEEP]
        write_json(FEED, feed)
        return
    moved = []
    if no == 0:
        all0 = feed.get("0", [])
        last = max([i for i, x in enumerate(all0) if x.get("dir") == "팀장 → 사용자"] + [-1])
        moved = [x for x in all0[last + 1:] if str(x.get("dir", "")).startswith("사용자")]
        if moved:
            ids = {id(x) for x in moved}
            feed["0"] = [x for x in all0 if id(x) not in ids]
    for i, t in enumerate(targets):
        lst = feed.setdefault(str(t), [])
        for x in moved:
            y = dict(x, moved=True)
            if i:  # a copy in a second room keeps its own id
                y["id"] = str(x.get("id")) + "@" + str(t)
                y.pop("cid", None)
            lst.append(y)
        y = dict(entry)
        if i:
            y["id"] = rid + "@" + str(t)
        if len(targets) > 1:
            y["rooms"] = targets
        lst.append(y)
        lst.sort(key=lambda x: str(x.get("at", "")))
        del lst[:-KEEP]
    write_json(FEED, feed)


def feed_of(no):
    """The room's entries in feed.json (empty when it cannot be read)."""
    with LOCK:
        try:
            return json.load(open(FEED)).get(str(no)) or []
        except Exception:
            return []


def same_words(a, b):
    return " ".join(str(a or "").split()) == " ".join(str(b or "").split())


def card_ask(card, ask, words=None):
    """The card's question an answer is for: {id, q, auto}. "asks" holds a card's questions ([{id, q, …}], several to a
    card); a card in the older form has one, its "decide" (id ""). A page names the words it showed (review 207 #1): the
    question must still be on the card with those words, else None (the lead changed or dropped it since the press). A
    question without an id of its own is found by its words alone, since its q1 · q2 move when one before it goes. Without
    words (an older page) the id decides; without either, the older form's question (none of a card's asks)."""
    qs = card_asks(card)
    if words is not None:
        return next((x for x in qs if same_words(x["q"], words) and (x["auto"] or ask is None or x["id"] == str(ask))), None)
    if ask is not None:
        return next((x for x in qs if x["id"] == str(ask)), None)
    # neither (a page from before asks): the older form's one question; a card with asks gets the words, no question settled (review 207b, later 4)
    return qs[0] if qs and qs[0]["id"] == "" else None


def card_asks(card):
    """Every question on the card, [{id, q, auto, compare}] (kinds.js normAsks reads them the same way). An empty "asks"
    leaves the older "decide" in force."""
    qs = []
    for i, x in enumerate(card.get("asks") if isinstance(card.get("asks"), list) else []):
        if isinstance(x, dict) and (x.get("q") or x.get("question")):
            own = x.get("id") not in (None, "")
            qs.append({"id": str(x["id"]) if own else f"q{i + 1}", "q": str(x.get("q") or x.get("question")), "auto": not own, "compare": x.get("compare") or ""})
    d = card.get("decide")
    if not qs and d:
        qs = [{"id": "", "q": decide_text(d) if isinstance(d, dict) else str(d), "auto": False,
               "compare": card.get("compare") or (d.get("compare") if isinstance(d, dict) else "") or ""}]
    return qs


def answered(q, entries):
    """A delivered answer in the room names this question: its words, and its id unless the id was made from the order."""
    return any(not x.get("fail") and x.get("decide") == q["q"] and (q["auto"] or x.get("ask") is None or str(x.get("ask")) == q["id"]) for x in entries)


def open_asks(card, entries):
    """The card's questions not answered yet in its room (kinds.js settle: an answer keeps its question's words and id)."""
    return [q for q in card_asks(card) if not answered(q, entries)]


# a line that is only the heading 「정할 것」: the same expression as the board's md.js ASKH (and lead/guard.py)
ASK_HEAD = re.compile(r"^[ \t>]*(?:#{1,6}[ \t]+)?(?:\*\*)?[ \t]*(?:(?:아침에|오늘|지금|내일|먼저)[ \t]+)?정할 것(?:[ \t]*\d+[ \t]*(?:개|건|가지)?)?[ \t]*[:：]?(?:\*\*)?[ \t]*(?:\([^()\n]*\))?[ \t]*[:：]?(?:\*\*)?[ \t]*[:：]?[ \t]*\r?$", re.M)


# a line that starts the next part of an answer: a heading, or an unindented line of bold words only (md.js NEXTH, lead/guard.py)
NEXT_HEAD = re.compile(r"^(?:[ \t]{0,3}#{1,6}[ \t]+\S|\*\*(?!추천|근거)[^*\n]+\*\*[ \t]*[:：]?[ \t]*\r?$)", re.M)


def answer_asks(text):
    """How many questions an answer lists under a line that is only 「정할 것」 (md.js asks, code boxes left out)."""
    t = re.sub(r"^[ \t]*```.*?^[ \t]*```", lambda m: re.sub(r"[^\n]", " ", m.group(0)), str(text or ""), flags=re.M | re.S)
    h = ASK_HEAD.search(t)
    if not h:
        return 0
    rest = t[h.end():]
    end = NEXT_HEAD.search(rest)  # another heading starts another list (review 207 #7)
    return len(re.findall(r"^\s*\d+[.)]\s+", rest[:end.start()] if end else rest, re.M))


def missing_asks(no, targets, text):
    """The answer lists N questions under 「정할 것」 but the card(s) it is about hold fewer open ones: the person sees no
    buttons for them. Returns N minus what the cards hold (0 when nothing is missing). targets: the cards the answer
    marked, whether or not it was shown there. An answer about no card (the lead's own window) is measured against every
    open card's questions. Under LOCK."""
    n = answer_asks(text)
    if not n:
        return 0
    try:
        items = json.load(open(STATUS)).get("items") or []
        feed = json.load(open(FEED))
    except Exception:
        return 0
    nos = [t for t in (targets or [no]) if t] or [it.get("no") for it in items if it.get("state") != "done" and not it.get("hidden")]
    held = sum(len(open_asks(next((it for it in items if it.get("no") == t), {}), feed.get(str(t)) or [])) for t in nos)
    return max(0, n - held)


AGAIN_LINE = "다시 보냄: 앞서 보낸 것이 갔는지 확인하지 못해 다시 보냅니다. 이미 받았으면 이것은 넘기세요.\n"


def pick_to_lead(no, title, question, pick, other="", pics=(), again=False):
    """A decision answered on the board (the 결정함 or a card room's 정할 것), always to the lead, who wrote the question.
    Subject 「[현황판] 112번: 결정 A(할 일 먼저)」 (or 「결정 다르게: <words>」); the body's 고름 / 이름 lines are what the
    lead records as the pick (README 「결정 답 메일」). Words written as the answer (other) go whole, lines and all, with
    their pictures (review 207 #5); a picture alone is an answer too."""
    v, label = str(pick.get("v") or "")[:20], " ".join(str(pick.get("label") or "").split())[:80]
    free = bool(other or pics) and not v
    said = (f"결정 다르게: {' '.join(other.split()) or upload_words(pics)}" if free else f"결정 {v}" + (f"({label})" if label else ""))[:2000]
    body = (f"현황판에서 사용자가 결정함 · {no}번 「{title}」\n" + (AGAIN_LINE if again else "") + f"정할 것: {question}\n"
            + ("고름: 다르게\n" + (f"말: {other}\n" if other else "") + "".join(upload_line(p) for p in pics) if free
               else f"고름: {v}\n이름: {label}\n추천과 같음: {'예' if pick.get('rec') else '아니오'}\n")
            + "\n" + RULE)
    return to_lead(no, f"[현황판] {no}번{' (다시 보냄)' if again else ''}: {said}"[:200], body), said


def say_to_lead(no, title, text, act, full="", pics=(), about="", again=False):
    where = (f"주제 「{title}」({no}번)" if no < 0 else f"{no}번 「{title}」") if no else "카드 없음(전체)"
    said = full or text  # whole: lines and length as written (review 207 #5)
    body = (f"현황판에서 사용자가 보냄 · {where}\n" + (AGAIN_LINE if again else "") + (f"정할 것: {about}\n" if about else "") + (f"단추: {act}\n" if act else "") + f"말: {said}\n"
            + "".join(upload_line(p) for p in pics) + "\n" + RULE)
    subj = (f"[현황판] {no}번" if no else "[현황판]") + (" (다시 보냄)" if again else "") + (": " if no else " ") + text
    return to_lead(no, subj[:200], body)


# A card room whose card has a live worker talks to that worker, not the lead (orca mode): the words go to the newest
# live dispatch of the card's "dispatch" list, and the worker answers on the room with reply.sh … --as <name>. The lead
# is not woken; the talk stays in feed.json. A card without a live worker, a topic room and 전체 still go to the lead.
WORKER_RULE = ("현황판 카드 방에서 사용자가 이 카드 팀원에게 직접 보낸 말입니다. 사용자 지시로 받습니다. "
               "단 스테이징 · 운영 배포, 운영 DB, main 합치기 이야기는 팀장 창에서 다시 확인 — 팀장에게 orca question 으로 넘기세요.")


def card_worker(no):
    """(dispatch id, name) of the card's newest live worker, or None. Orca mode and work cards only."""
    if PLAIN or no <= 0:
        return None
    with LOCK:
        data = json.load(open(STATUS))
    it = next((x for x in data["items"] if x.get("no") == no), None)
    if not it or it.get("kind") == "topic":
        return None
    ds = it.get("dispatch") or []
    ds = [ds] if isinstance(ds, str) else ds
    if not ds:
        return None
    ws = sh_json(ORCA, "orchestration", "worker-list", "--run", RUN, "--json")
    if ws is None:
        return None
    live = {w.get("dispatchId") for w in ws.get("result", {}).get("workers", []) if w.get("liveness") == "live" and w.get("state") not in FINISHED}
    d = next((x for x in reversed(ds) if x in live), None)
    return (d, f"{no}번 팀원") if d else None


def say_to_worker(no, title, text, act, full, pics, disp, name, again=False):
    said = full or text
    how = f"답은 {os.path.join(HERE, 'reply.sh')} {no} \"<답>\" --as \"{name}\" 로 이 카드 방에(사용자에게 {name} 이름으로 보임)."
    body = (f"현황판에서 사용자가 보냄 · {no}번 「{title}」 방 → {name}\n" + (AGAIN_LINE if again else "") + (f"단추: {act}\n" if act else "") + f"말: {said}\n"
            + "".join(upload_line(p) for p in pics) + "\n" + WORKER_RULE + " " + how)
    ws = sh_json(ORCA, "orchestration", "worker-list", "--json") or {}
    term = next((w.get("terminal") or "" for w in ws.get("result", {}).get("workers", []) if w.get("dispatchId") == disp), "")
    # a window whose agent is gone (or that Orca cannot tell about) is a shell: nothing typed, the lead gets the words
    if term.startswith("term_") and not DRY and not agent_in_term(term):
        return False
    return type_into(term or f"dispatch:{disp}", f"[현황판] {no}번{' (다시 보냄)' if again else ''}: {text}"[:90] + "\n" + body)


BOARD = f"127.0.0.1:{PORT}"
SELF_HOSTS = {BOARD, f"localhost:{PORT}"}
# http://127.0.0.1 is the board's own pages only: what runs there can write to the lead (/say) and ask the terminal to put
# a command. Any other page (a work file, a page under features) is sent to http://localhost, another origin to the
# browser that may write nothing but /opened; a board page asked for there is sent back.
BOARD_PAGES = {os.path.join(HERE, n) for n in ("index.html", "graph.html", "office.html", "doc.html", "shots.html", "org-layout.html")}


PRIVATE = ("config.json", "lead.txt", "inbox.jsonl", "inbox.cursor", "agents.json", "lead.seen", "floor-targets.json", "dry.log", "type.log")


def same_file(a, b):
    """The same file or folder on disk: a Mac's disk opens "Uploads" for "uploads", so names are not compared."""
    try:
        return os.path.samefile(a, b)
    except (OSError, ValueError):
        return False


def page_scripts(fp, host):
    """Content-Security-Policy of a board page: only the board's own script files and the scripts written in that page
    run. A script that came in with a card, a talk, an address or a file name (an onerror, a javascript: link) does not."""
    own = sorted(n for d in ("", "3d") for n in _glob.glob(os.path.join(HERE, d, "*.js")))
    srcs = [f"http://{host}/" + urllib.parse.quote(os.path.relpath(n, HERE)) for n in own]
    inline = re.findall(rb"<script>(.*?)</script>", open(fp, "rb").read().replace(b"\r\n", b"\n"), re.S)
    srcs += ["'sha256-" + base64.b64encode(hashlib.sha256(x).digest()).decode() + "'" for x in inline]
    return "script-src " + " ".join(srcs) + "; object-src 'none'; base-uri 'none'"


NO_WORKER = b"""self.oninstall=function(){self.skipWaiting()};
self.onactivate=function(e){e.waitUntil(self.registration.unregister().then(function(){return self.clients.matchAll({type:"window",includeUncontrolled:true})})
  .then(function(l){return Promise.all(l.map(function(c){return c.navigate(c.url).catch(function(){})}))}))};
"""


class Handler(SimpleHTTPRequestHandler):
    # Markdown and text as UTF-8 text, so a browser shows them instead of downloading
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8"}
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=HERE, **kw)

    def host_ok(self):
        # another site's name pointed at 127.0.0.1 (DNS rebinding) must not read the cards, the talk or /f/
        return (self.headers.get("Host") or "") in SELF_HOSTS

    def write_ok(self):
        """Every web page the person has open is also 127.0.0.1, so the address alone lets any site post here and
        reach the lead. A write must come from the board page (a browser always sends Origin on a POST) or from a
        local tool (board.sh, reply.sh, the hooks: no Origin, JSON body, which a page cannot send cross-site without
        a preflight this server never answers). It must also come from a program of this account: another account on
        this Mac reaches 127.0.0.1 too, and can write any header."""
        hosts = SELF_HOSTS if self.path == "/opened" else {BOARD}  # a work file says that it was read (SEEN_JS)
        if self.client_address[0] not in terminal.LOOPBACK or self.headers.get("Host") not in hosts:
            return False
        origin = self.headers.get("Origin")
        if origin is not None and origin not in {"http://" + h for h in hosts}:
            return False
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        fits = origin is not None and ctype in ("image/png", "image/jpeg", "image/webp", "text/html") if self.path == "/upload" else ctype == "application/json"
        return fits and bool(terminal.caller(self.client_address, PORT))

    def log_message(self, *a):
        pass

    def end_headers(self):
        # the browser asks again each load, so a board page change shows on the next refresh
        if "Cache-Control" not in "".join(getattr(self, "_headers_buffer", [b""])[i].decode("latin-1") for i in range(len(getattr(self, "_headers_buffer", [])))):
            self.send_header("Cache-Control", "no-cache")
        csp = [page_scripts(self.own_page, self.headers["Host"])] if getattr(self, "own_page", "") else []
        if self.on_board_origin():
            # no other site's page may frame the board; a page that is not the board's own and still came this far runs in a box
            csp += ["frame-ancestors 'self'"] + ["sandbox"] * getattr(self, "strange", False)
        if csp:
            self.send_header("Content-Security-Policy", "; ".join(csp))
        self.strange = False
        super().end_headers()

    def send_header(self, k, v):
        if k.lower() == "content-type" and re.search(r"html|xml|svg", v) and not getattr(self, "own_page", ""):
            self.strange = True
        super().send_header(k, v)

    def on_board_origin(self):
        return (getattr(self, "headers", None) or {}).get("Host") == BOARD

    def opened(self):
        """The file this address opens, whatever way it is written (%2e, .., another case, a link); "" when it is none."""
        bare = self.path.partition("?")[0]
        if bare.startswith("/file/"):
            return file_ok(urllib.parse.unquote(bare[len("/file"):])) or ""
        at, self.directory = self.directory, FEATURES if bare.startswith("/f/") else HERE
        real = self.translate_path(self.path[2:] if bare.startswith("/f/") else self.path)
        self.directory = at
        if os.path.isdir(real):
            real = next((os.path.join(real, n) for n in ("index.html", "index.htm") if os.path.exists(os.path.join(real, n))), real)
        return os.path.realpath(real)

    def board_page(self):
        """The file of the board page this address opens, "" when it is something else."""
        real = self.opened()
        return next((p for p in BOARD_PAGES if os.path.isfile(p) and same_file(p, real)), "")

    def is_private(self):
        """This machine's settings, the lead's inbox and the server's code are not pages."""
        real = self.opened()
        return real.casefold().endswith((".py", ".sh")) or any(same_file(real, os.path.join(HERE, n)) for n in PRIVATE)

    def sent_away(self):
        """The board's own pages live at 127.0.0.1, every other page at localhost (BOARD_PAGES). True when it was sent there."""
        real = self.opened()
        if self.own_page:
            if self.on_board_origin():
                return False
            to = BOARD
        elif not self.on_board_origin() or self.is_upload_page() or not re.search(r"html|xml|svg", self.guess_type(real)) or self.headers.get("Sec-Fetch-Dest") == "image":
            return False
        else:
            to = f"localhost:{PORT}"
        self.send_response(302)
        self.send_header("Location", f"http://{to}/" + self.path.lstrip("/"))
        self.end_headers()
        return True

    def do_GET(self):
        if not self.host_ok():
            self.send_error(403)
            return
        if self.headers.get("Service-Worker") == "script":
            # the board has none: one is there only when someone else held this port while the board was off and left it in
            # the browser, where it would go on writing to the lead. The browser asks for its file again; this one ends it
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.send_header("Service-Worker-Allowed", "/")  # it may have been left for more than its own folder
            self.send_header("Content-Length", str(len(NO_WORKER)))
            self.end_headers()
            self.wfile.write(NO_WORKER)
            return
        self.own_page = self.board_page()
        if self.sent_away():
            return
        name = self.path.split("?")[0].lstrip("/")
        if self.is_private():
            self.send_error(404)
            return
        if name in ("lead-live", "lead-live/img", "worker-live", "worker-live/img", "worker-log", "worker-log/img", "helper-log", "helper-log/img"):
            q = {k: urllib.parse.unquote(v) for k, v in (x.partition("=")[::2] for x in self.path.partition("?")[2].split("&") if x)}
            if name == "worker-log":
                return self.reply_json(200, worker_log_view(q.get("d", "")))
            if name.startswith("helper-log"):
                rec = helper_log(q.get("of", ""), q.get("id", "")) or {"ok": False, "items": []}
                if name == "helper-log":
                    return self.reply_json(200, dict(rec, items=[{k: v for k, v in x.items() if k != "p"} for x in rec["items"]]))
                imgs = [x.get("p") for x in rec["items"] if x.get("id") == q.get("i") and x.get("t") == "img"]
                q["i"] = "0"
            elif name == "worker-log/img":
                imgs = [worker_log_img(q.get("d", ""), q.get("i", ""))]
                q["i"] = "0"
            else:
                out, imgs = worker_live(q.get("d", "")) if name.startswith("worker") else lead_live()
                if not name.endswith("/img"):
                    return self.reply_json(200, out)
            try:  # only a picture the current turn read (or the worker's record names), by its number
                fp = imgs[int(q.get("i", ""))]
                data = open(fp, "rb").read()
                kind = pic_kind(data[:16])
                assert kind
            except Exception:
                self.send_error(404)
                return
            self.send_response(200)
            self.send_header("Content-Type", "image/" + ("jpeg" if kind == "jpg" else kind))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if name == "session-talk":
            # its words are the person's own: the board page only, a program of this account (review 218 #3)
            if not self.on_board_origin() or self.client_address[0] not in terminal.LOOPBACK or not terminal.caller(self.client_address, PORT):
                self.send_error(403)
                return
            q = {k: urllib.parse.unquote(v) for k, v in (x.partition("=")[::2] for x in self.path.partition("?")[2].split("&") if x)}
            return self.reply_json(200, session_talk(q.get("id", "")))
        if name == "accounts":
            # which Claude account the agents use: the board page only, a program of this account (as session-talk)
            if not self.on_board_origin() or self.client_address[0] not in terminal.LOOPBACK or not terminal.caller(self.client_address, PORT):
                self.send_error(403)
                return
            return self.reply_json(200, accounts_view())
        if name == "people":
            return self.reply_json(200, people())
        if name == "decisions":  # the decision pages of the features folder (decision_pages), for the 결정함
            return self.reply_json(200, {"pages": decision_pages()})
        if self.path == "/events":  # one line each time status.json changes, so the board redraws at once
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            last = None
            try:
                while True:
                    m = (os.path.getmtime(STATUS), os.path.getmtime(LIVE) if os.path.exists(LIVE) else 0, os.path.getmtime(TOUCHED) if os.path.exists(TOUCHED) else 0, os.path.getmtime(FEED) if os.path.exists(FEED) else 0, os.path.getmtime(OUTPUTS) if os.path.exists(OUTPUTS) else 0, os.path.getmtime(OPENED) if os.path.exists(OPENED) else 0, decision_pages_ver())
                    if m != last:
                        last = m
                        self.wfile.write(b"data: changed\n\n")
                        self.wfile.flush()
                    time.sleep(1)
            except (BrokenPipeError, ConnectionResetError, OSError):
                return
        if self.is_upload_page():
            return self.send_upload_page()
        if self.path.startswith("/file/"):
            # a work file on this Mac (file_ok decides which); Markdown opens in the document viewer like /f/
            bare, _, query = self.path.partition("?")
            raw = urllib.parse.unquote(bare[len("/file"):])
            real = file_ok(raw) if self.client_address[0] in terminal.LOOPBACK else None
            if not real:
                self.send_error(404)
                return
            if real.endswith(".md") and "raw=1" not in query.split("&"):
                self.send_response(302)
                self.send_header("Location", "/doc.html?f=" + bare)
                self.end_headers()
                return
            try:
                data = open(real, "rb").read()
            except OSError:
                self.send_error(404)
                return
            if real.lower().endswith((".html", ".htm")) and self.headers.get("Sec-Fetch-Dest") == "document":
                data += SEEN_JS
            elif real.lower().endswith((".html", ".htm")) and self.headers.get("Sec-Fetch-Dest") == "iframe":
                m = re.search(rb"<head(?:\s[^>]*)?>", data[:4096], re.I) or re.search(rb"<!doctype[^>]*>", data[:4096], re.I)
                at = m.end() if m else 0
                data = data[:at] + BOX_JS + data[at:]
            self.send_response(200)
            ctype = self.guess_type(real)
            self.send_header("Content-Type", ctype + ("; charset=utf-8" if (ctype.startswith("text/") or ctype.endswith("javascript")) and "charset" not in ctype else ""))
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
            return
        if self.path.startswith("/f/"):
            # a Markdown file opens in the document viewer; the viewer itself asks for ?raw=1 (plain text)
            bare, _, query = self.path.partition("?")
            if bare.endswith(".md") and "raw=1" not in query.split("&"):
                self.send_response(302)
                self.send_header("Location", "/doc.html?f=" + bare)
                self.end_headers()
                return
            self.directory = FEATURES  # translate_path drops ".." parts, so nothing outside FEATURES is served
            self.path = self.path[2:]
        return super().do_GET()

    def is_upload_page(self):
        """Any address that lands on a file in uploads/ other than a picture (./uploads, Uploads, /file/…): served by send_upload_page."""
        real = at = self.opened()
        while at not in ("", "/") and not same_file(at, UPLOADS):
            at = os.path.dirname(at)
        return at not in ("", "/") and not real.lower().endswith((".png", ".jpg", ".webp"))

    def send_upload_page(self, head=False):
        """An HTML page from the chat panel: its own sandboxed origin (no cookies, storage or board API), never sniffed."""
        real = os.path.join(UPLOADS, os.path.basename(self.opened()))
        if not re.fullmatch(UPLOAD_NAME, "uploads/" + os.path.basename(real)) or not os.path.isfile(real) or not same_file(real, self.opened()):
            self.send_error(404)
            return
        data = open(real, "rb").read()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Security-Policy", SANDBOX_CSP)
        self.strange = False  # already in its box
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if not head:
            self.wfile.write(data)

    def do_HEAD(self):
        if not self.host_ok():
            self.send_error(403)
            return
        self.own_page = self.board_page()
        if self.sent_away():
            return
        if self.is_private():
            self.send_error(404)
            return
        if self.is_upload_page():
            return self.send_upload_page(head=True)
        if self.path.startswith("/f/"):
            self.directory = FEATURES
            self.path = self.path[2:]
        return super().do_HEAD()

    def reply_json(self, code, obj):
        out = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def say_post(self, body, no, title, q, text, full, act, cid, pics, words, stamp):
        """/say once the answer is known to be for a question still there and not on its way already: delivers it and keeps it in the feed."""
        key = (no, words, tuple(pics), str(body.get("ask")), q["q"] if q else None)  # the same choice on another question (or one written again) is not a double press
        if time.time() - RECENT.get(key, 0) < 20:  # a double press sends once
            self.send_response(204)
            self.end_headers()
            return
        # an answer to the card's question (a pick, 다르게 말하기 there, 보류 · 추천대로 해) goes to the lead, who wrote it,
        # even from a room whose worker takes the talk (user 12-22: a press in a worker's room was the lead's answer)
        to_lead_only = body.get("to") == "lead"
        pick = body.get("pick") if isinstance(body.get("pick"), dict) else None
        wk = None if to_lead_only else card_worker(no)
        again = bool(cid) and any(x.get("cid") == cid and x.get("fail") for x in feed_of(no))  # 다시 보내기: the mail says so (review 207c)
        ok = say_to_worker(no, title, words, act, full, pics, wk[0], wk[1], again) if wk else False
        if wk and ok is None:  # may be in the worker's window: not to the lead as well (review 207c)
            pass
        elif not ok and pick and q:
            wk = None
            ok, words = pick_to_lead(no, title, " ".join(q["q"].split()), pick, again=again)
        elif not ok and to_lead_only and q and (text or pics) and not act and (body.get("ask") is not None or text.startswith("결정 다르게: ")):
            wk = None  # words (and pictures) written as the answer to one question (the box under it says which)
            ok, words = pick_to_lead(no, title, " ".join(q["q"].split()), {}, full[len("결정 다르게: "):] if full.startswith("결정 다르게: ") else full, pics, again)
        elif not ok:  # no worker that takes mail (or its mail failed): the lead gets the words, same card and room
            wk = None
            # 보류 · 추천대로 해 pressed on one question (card 207): the lead reads which question it was
            ok = say_to_lead(no, title, words, act, full, pics, " ".join(q["q"].split()) if q and to_lead_only and act else "", again)
        if ok:  # only a delivered message blocks a repeat; a failed one may be sent again at once
            RECENT[key] = time.time()
        entry = {"id": "say-" + stamp + ("-" + cid if cid else ""), "at": stamp, "dir": "사용자 → 팀원" if wk else "사용자 → 팀장", "kind": "결정" if act else "지시",
                 "subject": words + ("" if ok else " (" + ("팀원에게" if wk else "팀장 창에") + (" 갔는지 모름)" if ok is None else " 못 보냄)"))}
        if wk:
            entry["disp"], entry["who"] = wk
        if cid:
            entry["cid"] = cid
        if full and full != words:
            entry["body"] = full
        if act and text:
            entry["act"] = act
        if pick:
            entry["pick"] = {"v": str(pick.get("v") or "")[:20], "label": str(pick.get("label") or "")[:80]}
        if pics:
            entry["imgs"] = pics
        if not ok:
            entry["fail"] = True
            if ok is None:  # it may have gone: the page says it could not check (review 207c)
                entry["unknown"] = True
            with LOCK:
                CIDS.pop(cid, None)  # 다시 보내기 may send it again
            # 다시 보내기 sends it the same way: to whom, for which question, what was picked (review 207 #4)
            entry["again"] = {k: body[k] for k in ("to", "ask", "q", "answer", "pick", "act") if body.get(k) not in (None, "")}
        # an answer to the card's open question keeps that question, so pages put it away until the lead writes a new one
        if ok and q and ((act and act != "보류") or body.get("answer") is True):
            entry["decide"] = q["q"]
            if q["id"] and not q["auto"]:  # an id made from the order moves: the words alone name the question
                entry["ask"] = q["id"]
        elif ok and q and to_lead_only and act == "보류":  # held, still open: the room's line says which question
            entry["about"] = q["q"]
        with LOCK:
            add_feed(no, entry)
        self.send_response(204 if ok else 502)
        self.end_headers()
        return

    def do_POST(self):
        if not self.write_ok():
            self.send_error(403)
            return
        if self.path == "/opened":
            try:
                hrefs = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))["hrefs"]
                assert isinstance(hrefs, list) and len(hrefs) <= 200 and all(isinstance(h, str) and len(h) < 2000 for h in hrefs)
            except Exception:
                self.send_error(400)
                return
            if "Headless" not in (self.headers.get("User-Agent") or ""):  # an agent's own check is not the person
                note_opened(hrefs)
            self.reply_json(200, {"ok": True})
            return
        if self.path == "/account-select":
            # the board page itself (Origin, write_ok) holding this run's key, which only GET /accounts gives: another
            # site cannot read it, and a local tool without the page has no Origin
            if self.headers.get("Origin") != "http://" + BOARD or not hmac.compare_digest(str(self.headers.get("X-Board-Key") or ""), ACCT_KEY) or not accounts_on():
                self.send_error(403)
                return
            try:
                aid = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))["id"]
                assert isinstance(aid, str) and ACCT_ID.fullmatch(aid)
            except Exception:
                self.send_error(400)
                return
            self.reply_json(*account_pick(aid))
            return
        if self.path == "/session-say":
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                oid = str(body.get("id") or "")
                text = str(body.get("text") or "").strip()
                # pictures put into a session room: names POST /upload gave (pictures only), sent as their absolute paths
                pics = body.get("pics") or []
                assert isinstance(pics, list) and len(pics) <= 6
                pics = [str(p) for p in pics]
                assert all(re.fullmatch(UPLOAD_NAME, p) and not p.endswith(".html") and os.path.isfile(os.path.join(HERE, p)) for p in pics)
                assert text or pics
            except Exception:
                self.send_error(400)
                return
            if len(text) > SESS_MAX:  # nothing is cut without a word: refused, the page says so (review 218 #4)
                self.reply_json(413, {"ok": False, "why": "long"})
                return
            if not listed_agent(oid):
                self.send_error(404)
                return
            if pics:
                text = (text + " " if text else "") + " ".join(os.path.join(HERE, p) for p in pics)
            ok = session_say(oid, text)
            # None: the command ran past its limit and the words may be in the window already (type_into)
            self.reply_json(200, {"ok": ok is True, "unknown": ok is None})
            return
        if self.path == "/agent":
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                found = agent_report(body)
            except Exception:
                self.send_error(400)
                return
            self.reply_json(200 if found else 404, {"ok": found})
            return
        if self.path == "/upload":
            n = int(self.headers.get("Content-Length", 0) or 0)
            page = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower() == "text/html"
            cap = HTML_MAX if page else 10 * 1024 * 1024
            if n <= 0 or n > cap:
                self.send_error(413 if n > cap else 400)
                return
            data = self.rfile.read(n)
            ext = ("html" if b"\0" not in data else None) if page else pic_kind(data[:16])
            if not ext:
                self.send_error(415)
                return
            os.makedirs(UPLOADS, exist_ok=True)
            name = time.strftime("%Y%m%d-%H%M%S") + "-" + os.urandom(4).hex() + "." + ext
            with open(os.path.join(UPLOADS, name), "wb") as f:
                f.write(data)
            self.reply_json(200, {"url": "uploads/" + name, "path": os.path.join(UPLOADS, name)})
            return
        if self.path in ("/say", "/reply"):
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                no = int(body.get("no") or 0)
                raw = str(body.get("text") or "").strip()
                if len(raw) > 12000 and self.path == "/say":  # a person's words are never cut without a word (review 207 #5)
                    self.send_error(413)
                    return
                full = raw[:12000]
                key = str(body.get("key") or "")[:80]
                text = " ".join(full.split())[:2000]
                act = str(body.get("act") or "")[:40]
                cid = str(body.get("cid") or "")[:40]
                pics = [p for p in (body.get("imgs") or [])[:6] if isinstance(p, str) and re.fullmatch(UPLOAD_NAME, p)
                        and os.path.exists(os.path.join(HERE, p))]
                assert text or act or pics
            except Exception:
                self.send_error(400)
                return
            stamp = now_iso()
            if self.path == "/reply":
                toks, full = split_mark(full)
                targets = marked = mark_targets(toks)
                if not body.get("as"):  # the lead stays out of a room its live worker talks in (user 12-22): the answer stays where it was asked
                    targets = [t for t in targets if not card_worker(t)]
                first = next((l.strip() for l in full.splitlines() if l.strip()), "")
                if not first:
                    self.send_error(400)
                    return
                who = " ".join(str(body.get("as") or "").split())[:40]
                entry = {"id": "reply-" + (key or stamp + "-" + os.urandom(2).hex()), "at": stamp, "dir": "팀원 → 사용자" if who else "팀장 → 사용자", "kind": "답", "subject": first[:160], "body": full}
                if who:
                    entry["who"] = who
                with LOCK:
                    route_reply(no, entry, targets)
                    miss = 0 if who else missing_asks(no, marked, full)
                if miss:
                    self.reply_json(200, {"ok": True, "missing_asks": miss, "no": no})
                    return
                self.send_response(204)
                self.end_headers()
                return
            with LOCK:
                data = json.load(open(STATUS))
            card = next((it for it in data["items"] if it.get("no") == no), {})
            title = card.get("title", "")
            words = text or act or upload_words(pics)
            seen = body.get("q") if isinstance(body.get("q"), str) else None  # the question's words as the page showed them
            q = card_ask(card, body.get("ask"), seen)
            if seen is not None and not q:  # changed or dropped since the press: nothing goes, the page says so (review 207 #1)
                self.reply_json(409, {"why": "changed"})
                return
            act0 = str(body.get("act") or "")
            answers = bool(q and seen is not None and ((act0 and act0 != "보류") or body.get("answer") is True))
            with LOCK:
                now0 = time.time()
                for c in [c for c, t in CIDS.items() if now0 - t > 3600]:
                    del CIDS[c]
                try:
                    entries0 = json.load(open(FEED)).get(str(no)) or []
                except Exception:
                    entries0 = []
                if cid and cid in CIDS:  # the same answer from another page: it went once, or is still on its way
                    if any(x.get("cid") == cid and not x.get("fail") for x in entries0):
                        self.send_response(204)
                        self.end_headers()
                    else:  # the page waits: a failure shows the question again there (review 207b, later 2)
                        self.reply_json(409, {"why": "going", "cid": cid})
                    return
                bk = (no, q["id"], q["q"]) if q else None  # two questions with the same words are two (review 207b, later 1)
                if answers and answered(q, entries0):  # answered from another page already
                    self.reply_json(409, {"why": "answered"})
                    return
                if answers and bk in BUSY:  # another page's answer to it is on its way
                    self.reply_json(409, {"why": "going", "cid": BUSY[bk]})
                    return
                if cid:
                    CIDS[cid] = now0
                if answers:
                    BUSY[bk] = cid
            try:
                self.say_post(body, no, title, q, text, full, act, cid, pics, words, stamp)
            except Exception:
                with LOCK:  # it ended without a word on whether it went: 다시 보내기 may send it (review 207b #1)
                    CIDS.pop(cid, None)
                raise
            finally:
                with LOCK:
                    if answers:
                        BUSY.pop(bk, None)
            return
        if self.path == "/hide":
            # the user puts finished cards out of sight (or back): {"nos": [..]} or {"all": true}, {"hidden": bool}.
            # Only a done card is put away; nothing is deleted, and the board shows a card again once it is not done.
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                hide = bool(body.get("hidden", True))
                every = body.get("all") is True
                nos = set() if every else {int(x) for x in body["nos"]}
                assert every or nos
            except Exception:
                self.send_error(400)
                return
            with LOCK:
                data = json.load(open(STATUS))
                changed = []
                for it in data["items"]:
                    if not (every or it.get("no") in nos):
                        continue
                    if hide and it.get("state") != "done":
                        continue
                    if bool(it.get("hidden")) == hide:
                        continue
                    if hide:
                        it["hidden"] = True
                    else:
                        it.pop("hidden", None)
                    changed.append(it.get("no"))
                if changed:
                    now = time.strftime("%Y-%m-%d %H:%M")
                    write_json(STATUS, data, 2)
                    with open(LOG, "a") as f:
                        f.write(f"{now} 사용자 {'치움' if hide else '다시 보임'} {', '.join(map(str, changed))}\n")
            self.reply_json(200, {"nos": changed})
            return
        if self.path != "/move":
            self.send_error(404)
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
            no, state = int(body["no"]), str(body["state"])
            before = body.get("before")
            before = None if before is None else int(before)
            assert state in STATES
        except Exception:
            self.send_error(400)
            return
        with LOCK:
            data = json.load(open(STATUS))
            items = data["items"]
            item = next((it for it in items if it.get("no") == no), None)
            if item is None:
                self.send_error(404)
                return
            was = item.get("state")
            item["state"] = state
            if was != state:
                item["since"] = now_iso()
            col = [it for it in column(items, state) if it is not item]
            at = next((i for i, it in enumerate(col) if it["no"] == before), len(col))
            col.insert(at, item)
            for i, it in enumerate(col):
                it["order"] = i
            now = time.strftime("%Y-%m-%d %H:%M")
            data["updated"] = now
            write_json(STATUS, data, 2)
            with open(LOG, "a") as f:
                where = f"{was} → {state}" if was != state else f"{state} 안에서 {at + 1}번째로"
                f.write(f"{now} 사용자 옮김 {no} {item.get('title')}: {where}\n")
        self.send_response(204)
        self.end_headers()


class Server(ThreadingHTTPServer):
    # a page asks for a dozen files at once and several windows are open: the default queue of 5 waiting connections
    # dropped some, and a page then came up without its styles
    request_queue_size = 128


class Server6(Server):
    address_family = socket.AF_INET6


def take_port():
    """The board's port at 127.0.0.1 and at ::1, where a browser may look for localhost, before anything else is done: a
    second server that cannot have it must not touch the first one's files. When another account holds it, what the
    browser shows there is not the board, and the person is told."""
    try:
        four = Server(("127.0.0.1", PORT), Handler)
        try:
            return four, Server6(("::1", PORT), Handler)
        except OSError as e:
            if e.errno == errno.EADDRNOTAVAIL:  # a Mac without IPv6
                return four, None
            four.server_close()  # else listener() below finds this very process and takes the port for this account's
            raise
    except OSError as e:
        mark = os.path.join(tempfile.gettempdir(), f"work-board-{PORT}-taken")
        # launchd tries again every 10 seconds: said once in 10 minutes
        if e.errno == errno.EADDRINUSE and not terminal.listener(PORT) and not (os.path.exists(mark) and time.time() - os.path.getmtime(mark) < 600):
            open(mark, "w").close()
            subprocess.run(["osascript", "-e", f'display notification "이 맥의 다른 계정이 현황판 주소(포트 {PORT})를 쓰고 있습니다. 현황판을 열지 말고, 열린 현황판 창은 닫으세요." with title "현황판을 열지 마세요"'], capture_output=True, timeout=20)
        raise


if __name__ == "__main__":
    FOUR, SIX = take_port()
    if not os.path.exists(STATUS):
        write_json(STATUS, {"updated": "", "items": []})
    with LOCK:
        _d = json.load(open(STATUS))
        _n = len(_d["items"])
        ensure_topics(DEFAULT_TOPICS if CFG["topics"] is None else CFG["topics"], _d)
        if len(_d["items"]) != _n:
            write_json(STATUS, _d, 2)
    korean_notices()
    if CFG["terminal"]:
        try:
            CFG["terminal"] = terminal.start(PORT, CFG["terminal_cwd"])
            with open(os.path.join(HERE, "server.log"), "a", encoding="utf-8") as f:
                f.write(f"{now_iso()} terminal on\n")
        except Exception:  # the board works without it
            CFG["terminal"] = False
            log_fail("terminal")
    try:  # the last run's live.json names its terminal's address, and the first collection takes a while
        _d = json.load(open(LIVE))
        _d["terminal"] = CFG["terminal"]
        write_json(LIVE, _d)
    except (OSError, ValueError, TypeError):
        pass
    threading.Thread(target=collector, daemon=True).start()
    threading.Thread(target=toucher, daemon=True).start()
    if SIX:
        threading.Thread(target=SIX.serve_forever, daemon=True).start()
    FOUR.serve_forever()
