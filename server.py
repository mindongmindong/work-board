"""Work board server: serves this folder on 127.0.0.1 and keeps status.json, feed.json and live.json current.

Two ways to learn about agents (config.json "agents"):
- "plain" (default): agents report themselves with board.sh (POST /agent); board words for the lead go to inbox.jsonl
  and reach the lead by tmux or by the lead's Claude Code hooks (inbox-hook.py).
- "orca": workers, their mail and the lead window are read from and sent through the Orca CLI.
"""
import datetime
import hashlib
import json
import os
import re
import shlex
import subprocess
import threading
import time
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
        "orca": os.path.expanduser(c.get("orca") or "/Applications/Orca.app/Contents/Resources/bin/orca"),
        "twg": os.path.expanduser(c.get("twg") or "~/.local/bin/twg"),
        # inax: Bitbucket is read with this token file (user:token, never printed); twg only when the file is missing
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
ENV = dict(os.environ, PATH="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", "/usr/bin:/bin"))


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
                it["state"] = "ready"
                it["since"] = stamp
                it["short"] = "팀원 끝냄: " + text[:120]
                it["phase"] = stage_of(it, ks)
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
            out.append({"title": titles.get(w.get("taskId"), "") or folder, "folder": folder, "path": w.get("workspace", ""), "idle": act == "idle", "dispatch": w.get("dispatchId")})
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
    r = subprocess.run([ORCA, "orchestration", "send", "--from", f"board_{PORT}", "--to", lead, "--type", "handoff",
                        "--subject", subject[:90], "--body", body, "--json"], capture_output=True, text=True, timeout=30)
    return r.returncode == 0 and '"ok":true' in r.stdout.replace(" ", "")


def bb_get(path):
    """inax: GET https://api.bitbucket.org/2.0/<path> with the token file as basic auth; None on any failure."""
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
    """inax (orca mode): every chat on this Orca, old ones too, so the person sees which are idle and can close them."""
    d = sh_json(ORCA, "agent", "list", "--json")
    if d is None:
        return None
    r = d.get("result", d)
    out = []
    for a in (r.get("agents") if isinstance(r, dict) else r) or []:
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


def collect():
    live = {"workers": [], "prs": [], "pipes": [], "chats": [], "ok": True, "envs": CFG["envs"], "agents": CFG["agents"]}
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
# each message to or from one is kept in feed.json, and a worker_done moves a 하는 중 card to 합치기 기다림.
FEED = os.path.join(HERE, "feed.json")
KEEP = 100  # messages kept per card: the chat panel shows the whole talk


def local_time(z):
    try:
        return datetime.datetime.fromisoformat(z.replace("Z", "+00:00")).astimezone().replace(tzinfo=None).isoformat(timespec="seconds")
    except Exception:
        return now_iso()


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
            subj = m.get("subject") or ""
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
            if m.get("type") == "worker_done" and it.get("state") == "run" and not mine and local_time(m.get("created_at") or "") > (it.get("since") or ""):
                it["state"] = "ready"
                it["since"] = now_iso()
                it["short"] = "팀원 끝냄: " + (m.get("subject") or "")
                it["phase"] = stage_of(it, ks)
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
        path = w.get("path") if os.path.isabs(w.get("path") or "") else os.path.join(CFG["worktrees"], w.get("folder", ""))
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
                    if open_prs[n].get("check") in ("검사 중", "검사 통과") and it.get("state") == "run" and "검사" in k["steps"] and stage_of(it, ks) in k["steps"][1:k["steps"].index("검사")]:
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
                it["state"] = "run" if "합침" in kind_of(it, ks)["steps"] else "done"
                it["since"] = stamp
                moved = True
        if moved:
            data["updated"] = stamp
            write_json(STATUS, data)


def collector():
    while True:
        for job in (sync_mail, sync_now):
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
        time.sleep(30)


# Per card, when its words last changed (the board's 「마지막 기록 N분 전」). Edits come straight into status.json from
# the lead, not through this server, so a watcher compares each card with what it saw before.
TOUCHED = os.path.join(HERE, "touched.json")
STAGES = os.path.join(HERE, "stages.json")

# The kinds of work and their steps live in kinds.json beside this file; the pages read the same file (kinds.js).
# A card without "kind" is "code".
KINDS_FILE = os.path.join(HERE, "kinds.json")
CODE_KIND = {"steps": ["접수", "조사", "고치기", "검사", "병합 대기", "합침", "끝남"], "run": "고치기", "wait": ["병합 대기"], "pr": True}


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
    and the last, except the ones the state and the PR decide (병합 대기 · 합침)."""
    s = k["steps"]
    return phase in s[1:-1] and phase not in ("병합 대기", "합침")


# A PR kind's card counts as merged when its short line says so: 「<env> 배포」 for an environment a branch reaches at
# once, 「<env> 전」 for the waiting one (sync_cards writes it), 「develop 합침」 or 「운영」. kinds.js has the same test.
SHIPPED = re.compile("|".join(["운영", "develop 합침"] + [re.escape(e["name"]) + (" 전" if e.get("waits") else " 배포") for e in CFG["envs"] if e.get("name")]))


def shipped(it, k):
    return it.get("state") == "run" and k.get("pr") and bool(SHIPPED.search(it.get("short") or ""))


def stage_of(it, ks=None):
    """The step a card is at, as the graph draws it (code: 접수 → 조사 → 고치기 → 검사 → 병합 대기 → 합침 → 끝남)."""
    k = kind_of(it, ks)
    s = k["steps"]
    st = it.get("state")
    if st == "done":
        return s[-1]
    if st == "ready":
        return "병합 대기" if "병합 대기" in s else s[-2]
    if shipped(it, k):
        return "합침" if "합침" in s else s[-1]  # a kind without 합침 ends at its merge
    if st == "run":
        return it["phase"] if phase_ok(k, it.get("phase")) else k["run"]
    return s[0]


# The 서류함 (office view): a card's links are its outputs (시안, 문서, 캡처). Links carry no time, so this file keeps
# when the server first saw each href and on which card; a link's own "at" wins on the page. The first run dates the
# links already there by their card's time, so they don't all look new.
OUTPUTS = os.path.join(HERE, "outputs.json")


def note_outputs(items, now):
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
    if changed:
        write_json(OUTPUTS, seen, None)


def toucher():
    last = None
    while True:
        try:
            m = os.path.getmtime(STATUS)
            if m != last:
                last = m
                items = json.load(open(STATUS))["items"]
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
# Pictures pasted into the chat panel: saved here so the lead can open the file the message names (127.0.0.1 only, png/jpg/webp, < 10 MB)
UPLOADS = os.path.join(HERE, "uploads")
PICS = {b"\x89PNG\r\n\x1a\n": "png", b"\xff\xd8\xff": "jpg"}
RULE = ("현황판 말은 사용자 지시로 받습니다. 단 스테이징 · 운영 배포, 운영 DB, main 합치기는 팀장 창에서 다시 확인합니다. "
        f"답은 {os.path.join(HERE, 'reply.sh')} <번호> \"<답>\" 로 그 카드에(전체면 0).")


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


def say_to_lead(no, title, text, act, full="", pics=()):
    where = f"{no}번 「{title}」" if no else "카드 없음(전체)"
    said = full if full and "\n" in full else text
    body = (f"현황판에서 사용자가 보냄 · {where}\n" + (f"단추: {act}\n" if act else "") + f"말: {said}\n"
            + "".join(f"그림: {os.path.join(HERE, p)}\n" for p in pics) + "\n" + RULE)
    subj = f"[현황판] {no}번: {text}" if no else f"[현황판] {text}"
    return to_lead(no, subj, body)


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
            return origin is not None and ctype in ("image/png", "image/jpeg", "image/webp")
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
        if name in ("config.json", "lead.txt", "inbox.jsonl", "inbox.cursor", "agents.json") or name.endswith(".py") or name.endswith(".sh"):
            self.send_error(404)  # this machine's settings and the lead's inbox are not pages
            return
        if self.path == "/events":  # one line each time status.json changes, so the board redraws at once
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            last = None
            try:
                while True:
                    m = (os.path.getmtime(STATUS), os.path.getmtime(LIVE) if os.path.exists(LIVE) else 0, os.path.getmtime(TOUCHED) if os.path.exists(TOUCHED) else 0, os.path.getmtime(FEED) if os.path.exists(FEED) else 0, os.path.getmtime(OUTPUTS) if os.path.exists(OUTPUTS) else 0)
                    if m != last:
                        last = m
                        self.wfile.write(b"data: changed\n\n")
                        self.wfile.flush()
                    time.sleep(1)
            except (BrokenPipeError, ConnectionResetError, OSError):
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

    def do_HEAD(self):
        if not self.host_ok():
            self.send_error(403)
            return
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
            if n <= 0 or n > 10 * 1024 * 1024:
                self.send_error(413 if n > 10 * 1024 * 1024 else 400)
                return
            data = self.rfile.read(n)
            ext = pic_kind(data[:16])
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
                pics = [p for p in (body.get("imgs") or [])[:6] if isinstance(p, str) and re.fullmatch(r"uploads/[0-9]{8}-[0-9]{6}-[0-9a-f]{8}\.(png|jpg|webp)", p)
                        and os.path.exists(os.path.join(HERE, p))]
                assert text or act or pics
            except Exception:
                self.send_error(400)
                return
            stamp = now_iso()
            if self.path == "/reply":
                first = next((l.strip() for l in full.splitlines() if l.strip()), text)
                entry = {"id": "reply-" + (key or stamp), "at": stamp, "dir": "팀장 → 사용자", "kind": "답", "subject": first[:160], "body": full}
                with LOCK:
                    if key:  # the same turn answered again (a guard hook made it rewrite): replace, do not add
                        try:
                            feed = json.load(open(FEED))
                        except Exception:
                            feed = {}
                        for k in list(feed):
                            feed[k] = [x for x in feed[k] if x.get("id") != entry["id"]]
                        write_json(FEED, feed)
                    add_feed(no, entry)
                self.send_response(204)
                self.end_headers()
                return
            with LOCK:
                data = json.load(open(STATUS))
            title = next((it.get("title", "") for it in data["items"] if it.get("no") == no), "")
            words = text or act or f"그림 {len(pics)}장"
            key = (no, words, tuple(pics))
            if time.time() - RECENT.get(key, 0) < 20:  # a double press sends once
                self.send_response(204)
                self.end_headers()
                return
            ok = say_to_lead(no, title, words, act, full, pics)
            if ok:  # only a delivered message blocks a repeat; a failed one may be sent again at once
                RECENT[key] = time.time()
            entry = {"id": "say-" + stamp + ("-" + cid if cid else ""), "at": stamp, "dir": "사용자 → 팀장", "kind": "결정" if act else "지시",
                     "subject": words + ("" if ok else " (팀장 창에 못 보냄)")}
            if cid:
                entry["cid"] = cid
            if full and full != words:
                entry["body"] = full
            if act and text:
                entry["act"] = act
            if pics:
                entry["imgs"] = pics
            if not ok:
                entry["fail"] = True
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
    threading.Thread(target=collector, daemon=True).start()
    threading.Thread(target=toucher, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
