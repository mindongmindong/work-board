#!/usr/bin/env python3
"""Stop hook (the lead's window only): copies the lead's final answer of the turn onto the board.
The card is the one the turn's user message came from (「[현황판] N번: …」), or the one the inbox hook showed
during the turn, otherwise 0 (전체). One entry per
turn: a later Stop in the same turn (e.g. after a guard hook asked for corrected lines) replaces it. Any failure is silent.
It blocks once in one case (card 207): the answer lists questions under 「정할 것」 that no card holds, so the person
sees no buttons. The lead is told in one line and writes them on the card; a stop the hook itself caused never blocks.
What the lead says after that block comes under the answer it blocked, which stays (review 207 #6): Claude Code puts
the block's reason in the transcript as a user line with isMeta (「Stop hook feedback: …」), so the turn is the same."""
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


MINE = "현황판: 답에 「정할 것」"  # the start of this hook's own block reason


def fed_back(e):
    """This hook's own block reason, as Claude Code wrote it back into the transcript."""
    c = (e.get("message") or {}).get("content")
    t = c if isinstance(c, str) else " ".join(b.get("text", "") for b in c or [] if isinstance(b, dict))
    return e.get("type") == "user" and e.get("isMeta") and t.lstrip().startswith("Stop hook feedback:") and MINE in t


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
    texts, after = [], ""
    for e in entries[start + 1:]:
        if fed_back(e):  # the answer before it stays on the board as it was; what follows is a new entry
            texts, after = [], str(e.get("uuid") or "")
            continue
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
    m = re.search(r"\[현황판\] (-?\d+)번(?: \(다시 보냄\))?:", prompt or "")  # server.py writes 「N번 (다시 보냄): …」 for a word sent again
    no = int(m.group(1)) if m else 0
    if not m:  # a board message the inbox hook showed during this turn (plain mode, delivery "hook")
        try:
            last = json.load(open(os.path.join(HERE, "inbox.last")))
            began = datetime.datetime.fromisoformat(str(entries[start].get("timestamp")).replace("Z", "+00:00")).timestamp()
            if last.get("t", 0) >= began - 5:
                no = int(last.get("no") or 0)
        except Exception:
            pass
    key = "turn-" + str(entries[start].get("uuid") or start) + ("-" + after if after else "")
    data = json.dumps({"no": no, "text": answer, "key": key}).encode()
    try:
        r = urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{PORT}/reply", data=data, headers={"Content-Type": "application/json"}), timeout=3)
        got = json.loads(r.read() or b"{}") if r.status == 200 else {}
    except Exception:
        return
    miss = int(got.get("missing_asks") or 0)
    if miss and not inp.get("stop_hook_active"):
        where = f"{no}번 카드" if no > 0 else "그 카드"
        print(json.dumps({"decision": "block", "reason": f"{MINE} {miss}개를 썼지만 {where}의 asks 에 없어 사용자 화면에 고르는 단추가 없습니다. status.json 카드의 asks 에 질문 · 선택지 · 근거 · 추천을 적으세요({os.path.join(HERE, 'AGENTS.md')} 1절의 asks). 앞 답은 현황판에 그대로 있습니다."}, ensure_ascii=False))

main()
