"""Work board server: serves this folder on 127.0.0.1 and keeps status.json, feed.json and live.json current.

Two ways to learn about agents (config.json "agents"):
- "plain" (default): agents report themselves with board.sh (POST /agent); board words for the lead go to inbox.jsonl
  and reach the lead by tmux or by the lead's Claude Code hooks (inbox-hook.py).
- "orca": workers, their mail and the lead window are read from and sent through the Orca CLI.
"""
import datetime
import hashlib
import html as _html
import json
import os
import re
import shlex
import subprocess
import threading
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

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


def sh_json(*cmd):
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=60, env=ENV).stdout
        return json.loads(out)
    except Exception:
        return None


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
        p = subprocess.run(["git", "-C", r, "worktree", "list", "--porcelain"], capture_output=True, text=True)
        path = None
        for ln in p.stdout.splitlines():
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
                it["phase"] = tag.group(1)
                it["phase_at"] = stamp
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
        r = subprocess.run(["tmux", "send-keys", "-t", t, "-l", line], capture_output=True, text=True, env=ENV)
        if r.returncode != 0:
            return False
        subprocess.run(["tmux", "send-keys", "-t", t, "Enter"], capture_output=True, env=ENV)
        with LOCK:  # typed into the pane: the hook must not show it again
            n = sum(1 for _ in open(INBOX, encoding="utf-8"))
            open(CURSOR, "w").write(str(n))
        return True
    if CFG["notify"]:
        msg = "팀장에게 말 있음: " + subject[:80]
        subprocess.run(["osascript", "-e", f"display notification {json.dumps(msg)} with title \"작업 현황판\""],
                       capture_output=True, timeout=10)
    return True


# ---------- orca mode: workers, mail and the lead window through the Orca CLI ----------

# a dispatch that sent worker_done (or failed or was cancelled) keeps a live terminal but takes no more mail
FINISHED = {"succeeded", "failed", "cancelled", "canceled", "completed", "done"}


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
                        "finished": w.get("state") in FINISHED})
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


def type_into(term, text):
    """(local, user 12-22) Type the words into the agent's own Orca window and press Enter, the same as the person typing
    there, so its prompt hooks and rules see the person's words. Orca's mail (orchestration send) only woke the agent
    with a 「1 orchestration message」 notice. A window id that is not a terminal handle falls back to Orca mail.
    BOARD_DRY=1 only writes the command to dry.log (a test copy of the board types into no window)."""
    if DRY:
        dry_log(["orca", "terminal", "send", "--terminal", term, "--text", text, "--enter"])
        return True
    if not term.startswith("term_"):
        r = subprocess.run([ORCA, "orchestration", "send", "--from", f"board_{PORT}", "--to", term, "--type", "handoff",
                            "--subject", text.splitlines()[0][:90], "--body", text, "--json"], capture_output=True, text=True, timeout=30)
        return r.returncode == 0 and '"ok":true' in r.stdout.replace(" ", "")
    r = subprocess.run([ORCA, "terminal", "send", "--terminal", term, "--text", text, "--enter", "--wait-submit", "5", "--json"],
                       capture_output=True, text=True, timeout=40)
    try:
        open(os.path.join(HERE, "type.log"), "a").write(now_iso() + " " + term + " rc=" + str(r.returncode) + " " + r.stdout.strip()[:400] + "\n")
    except OSError:
        pass
    return r.returncode == 0 and '"ok":true' in r.stdout.replace(" ", "")


# ---------- rooms: every Orca worktree is a room of the office (orca mode) ----------
# The office draws a worktree as an igloo: the lead's own worktree is the lead's room, a card's worker sits in the room of
# its worktree, the other worktrees of the lead's project are 빈방 (with what is still left on in them), and the
# worktrees of other projects are islands. A room lists its Claude sessions (state and title) and how many of its other
# terminals (a stack, an app, a server) are still on.
DRY = os.environ.get("BOARD_DRY") == "1"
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
                                  "term": str(a.get("terminalHandle") or "").startswith("term_")} for a in mine],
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
    """The newest build status on the PR's head commit."""
    if not os.path.exists(BB_AUTH):
        g = sh_json(TWG, "bb", "prs", "get", "-r", REPO, str(p["id"]), "--statuses", "-o", "json") or {}
        h = ((g.get("source") or {}).get("commit") or {}).get("hash", "")[:10]
        st = [x.get("state") for x in g.get("_statuses", []) if ((x.get("commit") or {}).get("hash") or "")[:10] == h]
        return st[0] if st else ""
    head = ((p.get("source") or {}).get("commit") or {}).get("hash", "")
    d = bb_get(f"repositories/{REPO}/commit/{head}/statuses?pagelen=20") if head else None
    vals = sorted((d or {}).get("values", []), key=lambda x: x.get("updated_on") or "", reverse=True)
    return vals[0].get("state", "") if vals else ""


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


def collect():
    live = {"workers": [], "prs": [], "pipes": [], "chats": [], "ok": True, "envs": CFG["envs"], "agents": CFG["agents"], "play": CFG["play"], "sound": CFG["sound"], "sound_files": sound_files(), "music_files": music_files()}
    if CFG["usage"]:
        live["usage"] = usage()
    if not PLAIN:
        chats = collect_chats()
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
    if not REPO:  # no Bitbucket repository set: PRs and pipelines are not read
        return live
    prs = bb_open_prs()
    if prs is None:
        live["ok"] = False
    else:
        for p in prs:
            if not ME or (p.get("author") or {}).get("display_name") != ME:
                continue
            check = {"INPROGRESS": "검사 중", "SUCCESSFUL": "검사 통과", "FAILED": "검사 실패", "STOPPED": "검사 멈춤"}.get(bb_pr_check(p), "검사 없음")
            live["prs"].append({"id": p["id"], "title": p.get("title", ""), "dest": p["destination"]["branch"]["name"], "check": check, "src": ((p.get("source") or {}).get("branch") or {}).get("name", "")})
    pl = bb_pipelines()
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
    return live


# Mail between lead and workers lands on the card it is about (orca mode): a card lists its workers in "dispatch";
# each message to or from one is kept in feed.json, and a worker_done moves a 하는 중 card to ready (「팀장 확인 중」).
FEED = os.path.join(HERE, "feed.json")
KEEP = 100  # messages kept per card: the chat panel shows the whole talk


def local_time(z):
    try:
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
        moved = added = False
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
            if note_line(text):
                it["short"] = note_line(text)
                moved = True
            tag = re.match(r"^\[([^\]]{1,12})\]", text)
            if tag and phase_ok(kind_of(it, ks), tag.group(1)) and when > (it.get("phase_at") or ""):
                it["phase"] = tag.group(1)
                it["phase_at"] = when
                moved = True
        if moved:
            data["updated"] = now_iso()
            write_json(STATUS, data)
        if added:
            write_json(FEED, feed)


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
        for it in data["items"]:
            ds = it.get("dispatch") or []
            for d in [ds] if isinstance(ds, str) else ds:
                cards[d] = it
        moved = False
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
            kind = {"worker_done": "끝냄", "escalation": "알림", "handoff": "지시", "status": "소식", "question": "질문"}.get(m.get("type"), m.get("type"))
            subj = orca_words(m.get("subject") or "")
            if subj.lower() in ("question", "re: question") or subj.startswith("Re:"):  # a bare 「Question」 says nothing: show the words
                subj = " ".join((m.get("body") or "").split())[:80]
            lst.append({"id": m["id"], "at": local_time(m.get("created_at") or ""), "dir": "팀장 → 팀원" if mine else "팀원 → 팀장", "kind": kind, "subject": subj, "disp": disp})
            del lst[:-KEEP]
            added = True
            # only a report newer than the card's last move counts (an old worker_done must not move a card again)
            tag = re.match(r"^\[([^\]]{1,12})\]", m.get("subject") or "")
            # a worker names its step in the subject ([조사] · [고치기] · [검사]); only a step its card's kind has
            if tag and phase_ok(kind_of(it, ks), tag.group(1)) and not mine and it.get("state") == "run" and local_time(m.get("created_at") or "") > (it.get("phase_at") or ""):
                it["phase"] = tag.group(1)
                it["phase_at"] = local_time(m.get("created_at") or "")
                moved = True
            # new work handed to a member whose card stood on a waiting step (푸시 · 허락): it works again, it does not rest
            k = kind_of(it, ks)
            if m.get("type") == "handoff" and mine and it.get("state") in ("run", "ready") and it.get("phase") in k["wait"] and local_time(m.get("created_at") or "") > (it.get("phase_at") or ""):
                it["phase"] = k["run"]
                it["phase_at"] = local_time(m.get("created_at") or "")
                moved = True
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
    changed = False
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
            st["done"] = now_iso()
            changed = True
    if changed:
        with LOCK:
            fresh = json.load(open(STATUS))
            fresh["now"] = now
            write_json(STATUS, fresh)


def env_of(branch):
    for e in CFG["envs"]:
        b = e.get("branch") or ""
        if (b.endswith("/") and branch.startswith(b)) or branch == b:
            return e
    return None


# A card's step follows its own PR: a PR whose check runs or passed puts a 조사 · 고치기 card on 검사; a merged PR
# writes 「<branch> 합침(#N)」 (a waiting environment's branch: 「release 합침(#N) · <env> 전」) at the front of the card's
# short line, which the graph reads as 합침. Only cards with "pr": [N, ...] are touched.
def sync_cards(live):
    open_prs = {p["id"]: p for p in live.get("prs", [])}
    stamp = now_iso()
    # a card's worker opened a PR: its worktree's branch is the PR's source branch, so the card learns its PR by itself
    by_src = {p.get("src"): p["id"] for p in live.get("prs", []) if p.get("src")}
    disp_branch = {}
    for w in live.get("workers", []):
        path = (w.get("path") or "").split("::")[-1]  # Orca writes 「<repo id>::<folder>」
        path = path if os.path.isabs(path) else os.path.join(CFG["worktrees"], w.get("folder", ""))
        r = subprocess.run(["git", "-C", path, "rev-parse", "--abbrev-ref", "HEAD"], capture_output=True, text=True)
        if r.returncode == 0:
            disp_branch[w.get("dispatch")] = r.stdout.strip()
    with LOCK:
        data = json.load(open(STATUS))
        moved = False
        ks = kinds()
        for it in data["items"]:
            if it.get("state") not in ("run", "ready") or not kind_of(it, ks).get("pr"):
                continue  # only kinds that go through a PR (code · screen) follow one
            if not isinstance(it.get("pr"), list):  # written by hand as one value ("#2939"): keep its numbers
                it["pr"] = [int(x) for x in re.findall(r"\d+", str(it.get("pr") or ""))]
            for k in ("dispatch", "workers"):
                if it.get(k) and not isinstance(it[k], list):
                    it[k] = [it[k]]
            for d in (it.get("dispatch") or []) + (it.get("workers") or []):
                n = by_src.get(disp_branch.get(d))
                if n and n not in (it.get("pr") or []):
                    it["pr"] = (it.get("pr") or []) + [n]
                    moved = True
            for n in it.get("pr") or []:
                if not isinstance(n, int):
                    continue
                if n in open_prs:
                    # code: 조사 · 고치기 → 검사; screen also from 시안 · 허락
                    k = kind_of(it, ks)
                    if open_prs[n].get("check") in ("검사 중", "검사 통과") and "검사" in k["steps"] and stage_of(it, ks) in k["steps"][1:k["steps"].index("검사")]:
                        it["phase"] = "검사"
                        it["phase_at"] = stamp
                        moved = True
                    continue
                if f"합침(#{n})" in (it.get("short") or "") or not REPO:
                    continue
                g = sh_json(TWG, "bb", "prs", "get", "-r", REPO, str(n), "-o", "json") or {}
                if g.get("state") != "MERGED":
                    continue
                dest = ((g.get("destination") or {}).get("branch") or {}).get("name") or ""
                e = env_of(dest)
                head = f"{dest.split('/')[0]} 합침(#{n}) · {e['name']} 전" if e and e.get("waits") else f"{dest} 합침(#{n})"
                it["short"] = head + " · " + (it.get("short") or "")
                # a kind without 합침 (tool: developer-only, nothing to deploy) is finished once its PR merges
                # a merge into a branch no environment follows (a feature's own work branch) is not 합침: the state stays
                state = "done" if "합침" not in kind_of(it, ks)["steps"] else "run" if SHIPPED.search(head) else it["state"]
                if state != it["state"]:
                    it["state"], it["since"] = state, stamp
                moved = True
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


def decided_page(it):
    """(mtime) of the card's decision page when decision-retag.py has tagged it 「decided」 (the user answered it in the
    lead window), else None. Only the card's compare page counts, not its other links (an older answered page)."""
    d = it.get("decide")
    h = it.get("compare") or (d.get("compare") if isinstance(d, dict) else "") or ""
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
        open_cards = [it for it in data["items"] if it.get("decide")]
        for uid, at, title, answer in answers:
            ANS_DONE.add(uid)
            for it in open_cards:
                if any(x.get("decide") == decide_text(it["decide"]) and not x.get("fail") for x in feed.get(str(it["no"])) or []):
                    continue  # already answered from the board
                if at < str((touched.get(str(it["no"])) or {}).get("at") or ""):
                    continue  # the question was written again after this answer
                hrefs = [it.get("compare") or ""] + [l.get("href", "") for l in it.get("links") or [] if isinstance(l, dict)]
                if title != " ".join(str(it.get("title") or "").split()) and title not in {page_title(h) for h in hrefs if h}:
                    continue
                add_feed(it["no"], {"id": "win-" + str(uid), "at": at, "dir": "사용자 → 팀장", "kind": "결정",
                                    "subject": (answer or "답함")[:160] + " (팀장 창에서 답함)", "decide": decide_text(it["decide"])})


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
            if not it.get("decide"):
                continue
            q = decide_text(it["decide"])
            if any(x.get("decide") == q and not x.get("fail") for x in feed.get(str(it["no"])) or []):
                continue
            mt = decided_page(it)
            if mt is None:
                continue
            at = time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(mt))
            if at < str((touched.get(str(it["no"])) or {}).get("at") or ""):
                continue  # the question was written again after the page was answered
            add_feed(it["no"], {"id": "page-" + str(it["no"]) + "-" + str(int(mt)), "at": at, "dir": "사용자 → 팀장", "kind": "결정",
                                "subject": "결정 페이지에서 답함 (팀장 창)", "decide": q})


WAKE = threading.Event()  # a card got another worker: the workers and rooms are read again now, not at the next half minute


def collector():
    while True:
        WAKE.clear()
        for job in (reload_links, sync_mail, sync_notes, sync_now, sync_window_answers):
            try:
                job()
            except Exception:
                pass
        live = collect()
        try:
            sync_cards(live)
        except Exception:
            pass
        try:
            old = json.load(open(LIVE))
        except Exception:
            old = None
        if old is None or {k: v for k, v in old.items() if k != "at"} != live:
            live["at"] = now_iso()
            write_json(LIVE, live)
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
    return ks.get(it.get("kind") or "code") or ks["code"]


def phase_ok(k, phase):
    """A step a card can be put on by its phase or a worker's [step] report: one of its kind's steps between the first
    and the last, except the one the PR decides (합침)."""
    s = k["steps"]
    return phase in s[1:-1] and phase != "합침"


def worker_ended(it, ks, words, stamp):
    """A worker of a card at work reported its end: the card keeps its step and reads 「팀장 확인 중」, whatever kind of work it is."""
    it["phase"] = stage_of(it, ks)
    it["state"] = "ready"
    it["since"] = stamp
    it["short"] = "팀원 끝냄: " + words


# A PR kind's card counts as merged when its short line says so: 「<env> 배포」 for an environment a branch reaches at
# once, 「<env> 전」 for the waiting one (sync_cards writes it), 「develop 합침」 or 「운영」. kinds.js has the same test.
SHIPPED = re.compile("|".join(["운영", "develop 합침"] + [re.escape(e["name"]) + (" 전" if e.get("waits") else " 배포") for e in CFG["envs"] if e.get("name")]))


def shipped(it, k):
    return it.get("state") == "run" and k.get("pr") and bool(SHIPPED.search(it.get("short") or ""))


def stage_of(it, ks=None):
    """The step a card is at, as the graph draws it (code: 접수 → 조사 → 고치기 → 검사 → 합침 → 끝남).
    ready (its worker ended, the lead looks at it) stays at the step the work was on."""
    k = kind_of(it, ks)
    s = k["steps"]
    st = it.get("state")
    if st == "done":
        return s[-1]
    if shipped(it, k):
        return "합침" if "합침" in s else s[-1]  # a kind without 합침 ends at its merge
    if st in ("run", "ready"):
        p = "검사" if it.get("phase") == "병합 대기" else it.get("phase")  # no step any more: such a card is at 검사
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


# Decision pages (the 결정함 counts them like the user's mod 관제 does): an .html file directly in the features folder
# (개발결정사항) whose own <meta name="jy-kind"> is "decision". Read only. The scan is cached on each file's mtime, so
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
    """The decision pages the board shows on their own: not one that is already a card's open question page (the
    card's compare link while it has a decide), so nothing is counted twice."""
    pages = decision_pages_all()
    if not pages:
        return []
    try:
        items = json.load(open(STATUS)).get("items") or []
    except Exception:
        items = []
    taken = set()
    for it in items:
        d = it.get("decide")
        if not d:
            continue
        h = it.get("compare") or (d.get("compare") if isinstance(d, dict) else "") or ""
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
                last = m
                items = json.load(open(STATUS))["items"]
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


SUB_CACHE = {}


def subagents_of(f):
    """Sub-agents this session started in the last 30 minutes (Claude Code keeps them in <session>/subagents):
    type, what it was asked (its description), model, tool count, last 3 tools, still running (its last answer is not written
    yet; a session silent for 10 minutes counts as stopped), seconds since the last record."""
    out = []
    for meta in _glob.glob(_glob.escape(f[:-6]) + "/subagents/*.meta.json"):
        log = meta[:-10] + ".jsonl"
        try:
            st = os.stat(log)
        except OSError:
            continue
        age = time.time() - st.st_mtime
        if age > 1800:
            continue
        key = (st.st_mtime, st.st_size)
        hit = SUB_CACHE.get(log)
        if not hit or hit[0] != key:
            try:
                info = json.load(open(meta))
                rows = [json.loads(l) for l in lead_tail(log, st).decode("utf-8", "replace").splitlines()[1 if st.st_size > LEAD_TAIL else 0:] if l.strip()]
            except Exception:
                continue
            model, count, recent = tools_of(rows)
            talk = [r for r in rows if r.get("type") in ("assistant", "user")]
            m = (talk[-1].get("message") or {}) if talk else {}
            ended = bool(talk) and talk[-1]["type"] == "assistant" and m.get("stop_reason") == "end_turn" and any(
                isinstance(c, dict) and c.get("type") == "text" for c in m.get("content") or [])
            hit = (key, {"type": str(info.get("agentType") or "")[:40], "desc": str(info.get("description") or "")[:80],
                         "model": model or str(info.get("model") or "").capitalize(), "tools": count, "recent": recent}, ended)
            if len(SUB_CACHE) > 200:
                SUB_CACHE.clear()
            SUB_CACHE[log] = hit
        out.append(dict(hit[1], run=not hit[2] and age < 600, ago=int(age), at=st.st_mtime))
    out.sort(key=lambda a: (not a["run"], -a["at"]))
    for a in out:
        a.pop("at")
    return out[:6]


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
# of its own: its recent words and the person's, read from its Claude transcript, and a box that types into its Orca window.
# Orca links its session id to Claude's own session id in agent-hooks/agent-identities.db (provider_links); the
# transcript is <projects root>/<folder>/<claude session id>.jsonl. Only a session `orca agent list` names now is read or
# typed into, and only on the person's press (do_POST: local, the board page's own origin, JSON).
ORCA_IDS = os.path.expanduser("~/Library/Application Support/orca/agent-hooks/agent-identities.db")
SESS_FILE = {}  # orca session id → (checked at, transcript path or None)
SESS_TALK = {}  # transcript path → ((mtime, size), messages)
SESS_N = 30


def listed_agent(oid):
    if not re.fullmatch(r"[0-9a-f-]{8,64}", oid or ""):
        return None
    return next((a for a in AGENTS_RAW if a.get("orcaSessionId") == oid), None)


def claude_ids(oid):
    """The Claude session ids Orca linked to this Orca session (a resume or /clear adds one)."""
    import sqlite3
    try:
        c = sqlite3.connect("file:" + urllib.parse.quote(ORCA_IDS) + "?mode=ro", uri=True, timeout=2)
        try:
            rows = c.execute("SELECT provider_session_id FROM provider_links WHERE orca_session_id = ? AND agent = 'claude'", (oid,)).fetchall()
        finally:
            c.close()
    except Exception:
        return []
    return [r[0] for r in rows if re.fullmatch(r"[0-9A-Za-z-]{8,64}", r[0] or "")]


def session_file(oid):
    hit = SESS_FILE.get(oid)
    if hit and time.time() - hit[0] < 30 and (hit[1] is None or os.path.exists(hit[1])):
        return hit[1]
    roots = projects_roots() + [os.path.expanduser("~/.claude/projects")]
    best = None
    for pid in claude_ids(oid):
        for r in roots:
            for f in _glob.glob(os.path.join(_glob.escape(r), "*", pid + ".jsonl")):
                try:
                    m = os.path.getmtime(f)
                except OSError:
                    continue
                if not best or m > best[1]:
                    best = (f, m)
    SESS_FILE[oid] = (time.time(), best[0] if best else None)
    if len(SESS_FILE) > 200:
        SESS_FILE.clear()
    return best[0] if best else None


def talk_text(o):
    """('u' | 'a', text, message id) for a person's prompt or the model's words; None for tools, results and notices."""
    if o.get("isSidechain") or o.get("isMeta"):
        return None
    msg = o.get("message") or {}
    c = msg.get("content")
    if o.get("type") == "assistant":
        t = "\n\n".join(b.get("text", "") for b in c or [] if isinstance(b, dict) and b.get("type") == "text").strip()
        return ("a", t, msg.get("id") or "") if t else None
    if not is_prompt(o):
        return None
    parts = [c] if isinstance(c, str) else [b.get("text", "") for b in c or [] if isinstance(b, dict) and b.get("type") == "text"]
    t = "\n\n".join(human_part(p) for p in parts if p.strip() and not re.match(r"\s*<[a-z-]+>", p)).strip()
    return ("u", t, "") if t and not NOT_HUMAN.match(t) else None


# A user line that no person typed: Orca's mail notice, a worker brief from the coordinator, Claude Code's own notices.
NOT_HUMAN = re.compile(r"\s*(You have \d+ orchestration messages?\b|Please carry out this task from my Orca coordinator|"
                       r"You are working inside Orca\b|Caveat: The messages below were generated|\[Request interrupted by user|"
                       r"Stop hook feedback:|Base directory for this skill:|This session is being continued from a previous)")


def human_part(p):
    """A person's words without what was injected into them (<system-reminder> blocks); a paste keeps its words, not its tag."""
    p = re.sub(r"<(system-reminder|local-command-[a-z]+|command-[a-z]+)>.*?</\1>", "", p, flags=re.S)
    return re.sub(r"</?pasted_content[^>]*>", "", p).strip()


def talk_lines(lines, out):
    for ln in lines:
        if '"text"' not in ln and '"content":"' not in ln:
            continue
        try:
            o = json.loads(ln)
        except Exception:
            continue
        x = talk_text(o)
        if not x:
            continue
        r, t, mid = x
        if r == "a" and out and out[-1]["r"] == "a" and mid and out[-1].get("mid") == mid:
            out[-1]["t"] = (out[-1]["t"] + "\n\n" + t)[:8000]  # one answer written as several lines of the file
            continue
        out.append({"r": r, "t": t[:8000], "at": o.get("timestamp") or "", "mid": mid})
    return out


def session_talk_of(f):
    """The last SESS_N words of the transcript, oldest first. The first read goes back from the end, 8 MB at a time, until
    it has SESS_N words or 256 MB (a long session's file passes 1 GB); later reads parse only what was added."""
    try:
        st = os.stat(f)
    except OSError:
        return None
    with LOCK:
        hit = SESS_TALK.get(f)
    try:
        with open(f, "rb") as fh:
            if hit and hit[0] <= st.st_size and hit[2] == st.st_ino:
                if hit[0] == st.st_size:
                    return [{k: v for k, v in m.items() if k != "mid"} for m in hit[1]]
                fh.seek(hit[0])
                data = fh.read(st.st_size - hit[0])
                cut = data.rfind(b"\n") + 1  # a line still being written waits for the next read
                out = talk_lines(data[:cut].decode("utf-8", "replace").splitlines(), [dict(m) for m in hit[1]])[-SESS_N:]
                end = hit[0] + cut
            else:
                end = st.st_size
                pos, tail, out = end, b"", []
                while pos > 0 and len(out) < SESS_N and end - pos < 256 * 1024 * 1024:
                    n = min(8 * 1024 * 1024, pos)
                    pos -= n
                    fh.seek(pos)
                    buf = fh.read(n) + tail
                    k = buf.find(b"\n") if pos > 0 else -1
                    tail, body = (buf[:k + 1], buf[k + 1:]) if k >= 0 else (b"", buf)  # the first line may be cut in half
                    out = talk_lines(body.decode("utf-8", "replace").splitlines(), []) + out
                out = out[-SESS_N:]
    except OSError:
        return None
    with LOCK:
        if len(SESS_TALK) > 20:
            SESS_TALK.clear()
        SESS_TALK[f] = (end, out, st.st_ino)
    return [{k: v for k, v in m.items() if k != "mid"} for m in out]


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
        f = session_file(oid) if re.fullmatch(r"[0-9a-f-]{8,64}", oid or "") else None
        msgs = session_talk_of(f) if f else None
        if msgs is None:
            return {"ok": False, "why": "지금 목록에 없는 세션입니다"}
        return {"ok": True, "listed": False, "id": oid, "title": SESS_SEEN.get(oid, ""), "state": "", "room": "", "igloo": "",
                "can": False, "why": "지금 목록에 없는 세션입니다 · 지난 대화만 볼 수 있고 보낼 수는 없습니다", "msgs": msgs, "read": True}
    SESS_SEEN[oid] = a.get("title") or SESS_SEEN.get(oid, "")
    room, igloo = session_place(oid)
    term = str(a.get("terminalHandle") or "")
    can = term.startswith("term_") and a.get("kind") == "terminal"
    out = {"ok": True, "listed": True, "id": oid, "title": a.get("title") or "", "state": a.get("state") or "", "room": room, "igloo": igloo,
           "can": can, "why": "" if can else "Orca 창이 없는 세션이라 보낼 수 없습니다", "msgs": [], "read": False}
    f = session_file(oid)
    msgs = session_talk_of(f) if f else None
    if msgs is not None:
        out["msgs"], out["read"] = msgs, True
    return out


def session_say(oid, text):
    """Type the person's words into the session's own Orca window and press Enter (type_into). Only a listed session
    with a terminal handle."""
    a = listed_agent(oid)
    term = str((a or {}).get("terminalHandle") or "")
    if not a or not term.startswith("term_") or a.get("kind") != "terminal":
        return False
    return type_into(term, text)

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


def pick_to_lead(no, title, question, pick, other=""):
    """A decision answered on the board (the 결정함 or a card room's 정할 것), always to the lead, who wrote the question.
    Subject 「[현황판] 112번: 결정 A(할 일 먼저)」 (or 「결정 다르게: <words>」); the body's 고름 / 이름 lines are what the
    lead records as the pick (README 「결정 답 메일」)."""
    v, label = str(pick.get("v") or "")[:20], " ".join(str(pick.get("label") or "").split())[:80]
    said = f"결정 다르게: {other}" if other else f"결정 {v}" + (f"({label})" if label else "")
    body = (f"현황판에서 사용자가 결정함 · {no}번 「{title}」\n정할 것: {question}\n"
            + (f"고름: 다르게\n말: {other}\n" if other else f"고름: {v}\n이름: {label}\n추천과 같음: {'예' if pick.get('rec') else '아니오'}\n")
            + "\n" + RULE)
    return to_lead(no, f"[현황판] {no}번: {said}", body), said


def say_to_lead(no, title, text, act, full="", pics=()):
    where = (f"주제 「{title}」({no}번)" if no < 0 else f"{no}번 「{title}」") if no else "카드 없음(전체)"
    said = full if full and "\n" in full else text
    body = (f"현황판에서 사용자가 보냄 · {where}\n" + (f"단추: {act}\n" if act else "") + f"말: {said}\n"
            + "".join(upload_line(p) for p in pics) + "\n" + RULE)
    subj = f"[현황판] {no}번: {text}" if no else f"[현황판] {text}"
    return to_lead(no, subj, body)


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


def say_to_worker(no, title, text, act, full, pics, disp, name):
    said = full if full and "\n" in full else text
    how = f"답은 {os.path.join(HERE, 'reply.sh')} {no} \"<답>\" --as \"{name}\" 로 이 카드 방에(사용자에게 {name} 이름으로 보임)."
    body = (f"현황판에서 사용자가 보냄 · {no}번 「{title}」 방 → {name}\n" + (f"단추: {act}\n" if act else "") + f"말: {said}\n"
            + "".join(upload_line(p) for p in pics) + "\n" + WORKER_RULE + " " + how)
    ws = sh_json(ORCA, "orchestration", "worker-list", "--json") or {}
    term = next((w.get("terminal") or "" for w in ws.get("result", {}).get("workers", []) if w.get("dispatchId") == disp), "")
    return type_into(term or f"dispatch:{disp}", f"[현황판] {no}번: {text}"[:90] + "\n" + body)


SELF_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}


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
        a preflight this server never answers)."""
        if self.client_address[0] != "127.0.0.1" or not self.host_ok():
            return False
        origin = self.headers.get("Origin")
        if origin is not None and origin not in {"http://" + h for h in SELF_HOSTS}:
            return False
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if self.path == "/upload":
            return origin is not None and ctype in ("image/png", "image/jpeg", "image/webp", "text/html")
        return ctype == "application/json"

    def log_message(self, *a):
        pass

    def end_headers(self):
        # the browser asks again each load, so a board page change shows on the next refresh
        if "Cache-Control" not in "".join(getattr(self, "_headers_buffer", [b""])[i].decode("latin-1") for i in range(len(getattr(self, "_headers_buffer", [])))):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        if not self.host_ok():
            self.send_error(403)
            return
        name = self.path.split("?")[0].lstrip("/")
        if name in ("config.json", "lead.txt", "inbox.jsonl", "inbox.cursor", "agents.json", "lead.seen", "floor-targets.json", "dry.log") or name.endswith(".py") or name.endswith(".sh"):
            self.send_error(404)  # this machine's settings and the lead's inbox are not pages
            return
        if name in ("lead-live", "lead-live/img", "worker-live", "worker-live/img", "worker-log", "worker-log/img"):
            q = {k: urllib.parse.unquote(v) for k, v in (x.partition("=")[::2] for x in self.path.partition("?")[2].split("&") if x)}
            if name == "worker-log":
                return self.reply_json(200, worker_log_view(q.get("d", "")))
            if name == "worker-log/img":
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
            q = {k: urllib.parse.unquote(v) for k, v in (x.partition("=")[::2] for x in self.path.partition("?")[2].split("&") if x)}
            return self.reply_json(200, session_talk(q.get("id", "")))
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
            real = file_ok(raw) if self.client_address[0] == "127.0.0.1" else None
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
        """Any address that lands on a file in uploads/ other than a picture (./uploads, %2e, //…): served by send_upload_page."""
        real = os.path.realpath(self.translate_path(self.path))
        up = os.path.realpath(UPLOADS)
        return real.startswith(up + os.sep) and not real.lower().endswith((".png", ".jpg", ".webp"))

    def send_upload_page(self, head=False):
        """An HTML page from the chat panel: its own sandboxed origin (no cookies, storage or board API), never sniffed."""
        real = os.path.realpath(self.translate_path(self.path))
        if not re.fullmatch(UPLOAD_NAME, os.path.relpath(real, HERE)) or not os.path.isfile(real):
            self.send_error(404)
            return
        data = open(real, "rb").read()
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Security-Policy", SANDBOX_CSP)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if not head:
            self.wfile.write(data)

    def do_HEAD(self):
        if not self.host_ok():
            self.send_error(403)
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
        if self.path == "/session-say":
            try:
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))
                oid = str(body.get("id") or "")
                text = str(body.get("text") or "").strip()[:4000]
                # pictures put into a session room: names POST /upload gave (pictures only), sent as their absolute paths
                pics = body.get("pics") or []
                assert isinstance(pics, list) and len(pics) <= 6
                pics = [str(p) for p in pics]
                assert all(re.fullmatch(UPLOAD_NAME, p) and not p.endswith(".html") and os.path.isfile(os.path.join(HERE, p)) for p in pics)
                assert text or pics
            except Exception:
                self.send_error(400)
                return
            if not listed_agent(oid):
                self.send_error(404)
                return
            if pics:
                text = (text + " " if text else "") + " ".join(os.path.join(HERE, p) for p in pics)
            self.reply_json(200, {"ok": session_say(oid, text)})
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
                full = str(body.get("text") or "").strip()[:12000]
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
                targets = mark_targets(toks)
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
                self.send_response(204)
                self.end_headers()
                return
            with LOCK:
                data = json.load(open(STATUS))
            card = next((it for it in data["items"] if it.get("no") == no), {})
            title = card.get("title", "")
            words = text or act or upload_words(pics)
            key = (no, words, tuple(pics))
            if time.time() - RECENT.get(key, 0) < 20:  # a double press sends once
                self.send_response(204)
                self.end_headers()
                return
            # an answer to the card's question (a pick, 다르게 말하기 there, 보류 · 추천대로 해) goes to the lead, who wrote it,
            # even from a room whose worker takes the talk (user 12-22: a press in a worker's room was the lead's answer)
            to_lead_only = body.get("to") == "lead"
            pick = body.get("pick") if isinstance(body.get("pick"), dict) else None
            wk = None if to_lead_only else card_worker(no)
            ok = say_to_worker(no, title, words, act, full, pics, wk[0], wk[1]) if wk else False
            if not ok and pick and card.get("decide"):
                wk = None
                ok, words = pick_to_lead(no, title, " ".join(str(card["decide"]).split()), pick)
            elif not ok and to_lead_only and card.get("decide") and text.startswith("결정 다르게: "):
                wk = None
                ok, words = pick_to_lead(no, title, " ".join(str(card["decide"]).split()), {}, text[len("결정 다르게: "):])
            elif not ok:  # no worker that takes mail (or its mail failed): the lead gets the words, same card and room
                wk = None
                ok = say_to_lead(no, title, words, act, full, pics)
            if ok:  # only a delivered message blocks a repeat; a failed one may be sent again at once
                RECENT[key] = time.time()
            entry = {"id": "say-" + stamp + ("-" + cid if cid else ""), "at": stamp, "dir": "사용자 → 팀원" if wk else "사용자 → 팀장", "kind": "결정" if act else "지시",
                     "subject": words + ("" if ok else " (팀원에게 못 보냄)" if wk else " (팀장 창에 못 보냄)")}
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
            # an answer to the card's open question keeps that question, so pages put it away until the lead writes a new one
            if ok and card.get("decide") and ((act and act != "보류") or body.get("answer") is True):
                entry["decide"] = card["decide"]
            with LOCK:
                add_feed(no, entry)
            self.send_response(204 if ok else 502)
            self.end_headers()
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


if __name__ == "__main__":
    if not os.path.exists(STATUS):
        write_json(STATUS, {"updated": "", "items": []})
    with LOCK:
        _d = json.load(open(STATUS))
        _n = len(_d["items"])
        ensure_topics(DEFAULT_TOPICS if CFG["topics"] is None else CFG["topics"], _d)
        if len(_d["items"]) != _n:
            write_json(STATUS, _d, 2)
    korean_notices()
    threading.Thread(target=collector, daemon=True).start()
    threading.Thread(target=toucher, daemon=True).start()
    # a page asks for a dozen files at once and several windows are open: the default queue of 5 waiting connections
    # dropped some, and a page then came up without its styles
    ThreadingHTTPServer.request_queue_size = 128
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
