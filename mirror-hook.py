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

def main():
    if os.environ.get("ORCA_TERMINAL_HANDLE", "").startswith("structworker_"):
        return  # an Orca worker in the lead's folder runs the same hook; its words are not the lead's answer
    try:
        inp = json.load(sys.stdin)
        lines = open(inp["transcript_path"], encoding="utf-8").read().split("\n")
    except Exception:
        return
    entries = []
    for ln in lines:
        try:
            entries.append(json.loads(ln))
        except Exception:
            pass
    # last real user prompt (not a tool result)
    start, prompt = None, ""
    for i in range(len(entries) - 1, -1, -1):
        e = entries[i]
        if e.get("type") != "user" or e.get("isMeta") or e.get("isCompactSummary"):
            continue  # a compaction summary is not the user's words (it quotes old 「[현황판] N번」 lines)
        c = (e.get("message") or {}).get("content")
        if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
            continue
        prompt = c if isinstance(c, str) else " ".join(b.get("text", "") for b in c if isinstance(b, dict))
        start = i
        break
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
