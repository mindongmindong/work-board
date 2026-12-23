#!/usr/bin/env python3
"""Stop hook (the lead's window only): copies the lead's final answer of the turn onto the board.
The card is the one the turn's user message came from (「[현황판] N번: …」), or the one the inbox hook showed
during the turn, otherwise 0 (전체). One entry per
turn: a later Stop in the same turn (e.g. after a guard hook) replaces it. Never blocks; any failure is silent."""
import datetime, json, os, re, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))

try:
    PORT = int(json.load(open(os.path.join(HERE, "config.json"))).get("port") or 7050)
except Exception:
    PORT = 7050

def turn_start(entries):
    """(index, words) of the last real user prompt, not a tool result."""
    for i in range(len(entries) - 1, -1, -1):
        e = entries[i]
        if e.get("type") != "user" or e.get("isMeta") or e.get("isCompactSummary"):
            continue  # a compaction summary is not the user's words (it quotes old 「[현황판] N번」 lines)
        c = (e.get("message") or {}).get("content")
        if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
            continue
        return i, c if isinstance(c, str) else " ".join(b.get("text", "") for b in c if isinstance(b, dict))
    return None, ""


def last_turn(path):
    """The transcript's last turn, read from its end. A long chat's file grows to hundreds of MB, and reading all of
    it ran past the hook's 10 s: the hook was cancelled and the answer never reached the board (2026-12-23)."""
    size, want = os.path.getsize(path), 4 << 20
    while True:
        with open(path, "rb") as f:
            f.seek(max(0, size - want))
            lines = f.read().split(b"\n")
        if want < size:
            lines = lines[1:]  # cut in the middle
        entries = []
        for ln in lines:
            if ln.startswith(b'{"type":"api-request') or (b'"user"' not in ln and b'"assistant"' not in ln):
                continue  # copies of the requests: large, and never a turn's words
            try:
                entries.append(json.loads(ln))
            except Exception:
                pass
        start, prompt = turn_start(entries)
        if start is not None or want >= size:
            return entries, start, prompt
        want *= 4


def main():
    if os.environ.get("ORCA_TERMINAL_HANDLE", "").startswith("structworker_"):
        return  # an Orca worker in the lead's folder runs the same hook; its words are not the lead's answer
    try:
        inp = json.load(sys.stdin)
        entries, start, prompt = last_turn(inp["transcript_path"])
    except Exception:
        return
    if start is None:
        return
    texts = []
    for e in entries[start + 1:]:
        if e.get("type") != "assistant":
            continue
        for b in (e.get("message") or {}).get("content") or []:
            if not isinstance(b, dict):
                continue
            if b.get("type") == "tool_use":
                texts = []  # only words written after the last tool call are the answer
            elif b.get("type") == "text" and b.get("text", "").strip():
                texts.append(b["text"].strip())
    answer = "\n\n".join(texts).strip()
    if not answer:
        return
    m = re.search(r"\[현황판\] (-?\d+)번:", prompt or "")
    no = int(m.group(1)) if m else 0
    if not m:  # a board message the inbox hook showed during this turn (plain mode, delivery "hook")
        try:
            last = json.load(open(os.path.join(HERE, "inbox.last")))
            began = datetime.datetime.fromisoformat(str(entries[start].get("timestamp")).replace("Z", "+00:00")).timestamp()
            if last.get("t", 0) >= began - 5:
                no = int(last.get("no") or 0)
        except Exception:
            pass
    key = "turn-" + str(entries[start].get("uuid") or start)
    data = json.dumps({"no": no, "text": answer, "key": key}).encode()
    try:
        urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/reply", data=data, headers={"Content-Type": "application/json"}), timeout=3)
    except Exception:
        pass

main()
