#!/usr/bin/env python3
"""Installs the board from nothing on a pretend new computer and breaks its links one by one: python3 setup-test.py
One test: python3 setup-test.py New.test_doctor_orca. An empty HOME, a pretend launchctl · orca · twg · osascript, a private tmux socket and a free port: this machine's
service, settings, windows and port 7050 are never touched."""
import base64, hashlib, hmac, http.client, json, os, pty, re, select, shutil, signal, socket, subprocess, sys, tempfile, time, unittest, urllib.parse

SRC = os.path.dirname(os.path.abspath(__file__))
FAKE_ORCA = r'''#!/usr/bin/env python3
import json, os, sys
d = os.environ["FAKE"]; s = json.load(open(d + "/orca.json")); a = sys.argv[1:]; k = " ".join(x for x in a[:2])
def opt(n): return a[a.index(n) + 1] if n in a else ""
def ok(r): print(json.dumps({"ok": True, "result": r}, indent=1)); sys.exit(0)
def bad(): print(json.dumps({"ok": False, "error": {"code": "x"}})); sys.exit(1)
if s.get("off"): bad()
if a[0] == "status": ok({"runtime": {"reachable": True}})
if k == "agent list": ok({"agents": s["agents"]})
if k == "orchestration worker-list":
    r = opt("--run"); w = [x for x in s["workers"] if not r or x["runId"] == r]
    if "--full" in a: ok({"workers": w})
    ok({"workers": [{"dispatchId": x["dispatchId"], "taskId": "t", "liveness": "live", "state": "ready", "workspace": "r::" + d, "terminal": x.get("terminal", "")} for x in w]})
if k == "orchestration run-list": ok({"runs": s["runs"]})
if k == "orchestration run-show": ok({}) if any(r["id"] == opt("--id") for r in s["runs"]) else bad()
if k == "orchestration run-current": ok({"runId": s["current"].get(os.environ.get("ORCA_AGENT_SESSION_ID", ""))})
if k == "orchestration send":
    if os.path.exists(d + "/slow"): __import__("time").sleep(float(open(d + "/slow").read() or 1.5))  # a lead window that takes its time (seconds in the file)
    open(d + "/sent", "a").write(json.dumps(a, ensure_ascii=False) + "\n")
    if os.path.exists(d + "/slow-after"): __import__("time").sleep(float(open(d + "/slow-after").read() or 1.5))  # the words got in, the command takes its time
    ok({})
if k == "orchestration task-list": ok({"tasks": []})
if k == "agent show":  # a session's agent runs in its window until the test says it ended
    oid = a[2].replace("orca_session_id:", ""); ag = next((x for x in s["agents"] if x["orcaSessionId"] == oid), None)
    # the place carries Orca's pane key, never a terminal handle; "moved": the session now runs in another window
    place = ag and dict({k: v for k, v in ag.items() if k != "terminalHandle"}, paneKey=s.get("moved", {}).get(oid, ag.get("paneKey")))
    ok({"orcaSessionId": oid, "places": [] if not ag or oid in s.get("ended", []) else [place]})
if k == "agent read":  # what a session said, newest last; "reads" holds each session's entries, a file "slow-read" makes Orca slow
    oid = a[2].replace("orca_session_id:", "")
    if os.path.exists(d + "/slow-read"): __import__("time").sleep(float(open(d + "/slow-read").read() or 1.5))
    if oid not in s.get("reads", {}): bad()
    n = int(opt("--limit") or 20); open(d + "/read-limit", "w").write(str(n))
    ok({"orcaSessionId": oid, "kind": "chat", "entries": s["reads"][oid][-n:], "state": "done"})
if k == "terminal list": ok({"terminals": s.get("terms", [])})
if k == "terminal send":
    open(d + "/typed", "a").write(json.dumps(a, ensure_ascii=False) + "\n")
    if os.path.exists(d + "/slow-type"): __import__("time").sleep(float(open(d + "/slow-type").read() or 1.5))
    ok({"send": {"accepted": True, "prompt": {"stages": ["input_accepted"]}}})
if k == "orchestration inbox": ok({"messages": []})
if k == "automations list": ok({"automations": s.get("automations", []), "items": [], "orphanCount": 0})
if a[0] == "account":  # Claude accounts: "accounts", "active"; every call is kept (argv) in the file "account-calls"
    open(d + "/account-calls", "a").write(json.dumps(a) + "\n")
    if a[1] == "list":
        if os.path.exists(d + "/hang-list"): bad()  # Orca late or stuck: no list this time
        ok({"accounts": s.get("accounts", []), "activeAccountId": s.get("active"), "activeAccountIdsByRuntime": {"host": s.get("active"), "wsl": {}},
            "systemDefaultHome": "/h", "systemDefaultEmail": "own@example.com", "systemDefaultOrganizationUuid": "u"})
    if os.path.exists(d + "/refuse-select"): bad()  # Orca keeps the account it has
    s["active"] = None if opt("--account") == "system" else opt("--account"); json.dump(s, open(d + "/orca.json", "w"))
    if os.path.exists(d + "/slow-select"): __import__("time").sleep(float(open(d + "/slow-select").read() or 1.5))  # switched, but answers late
    ok({})
ok({})
'''
FAKE_LAUNCHCTL = r'''#!/usr/bin/env python3
import os, plistlib, signal, subprocess, sys
d = os.environ["FAKE"]; a = sys.argv[1:]
open(d + "/launchctl", "a").write(" ".join(a) + "\n")
if a[0] == "bootstrap":
    p = plistlib.load(open(a[2], "rb")); log = open(p["StandardOutPath"], "a")
    if os.path.exists(d + "/no-start"): sys.exit(0)
    r = subprocess.Popen(p["ProgramArguments"], cwd=p["WorkingDirectory"], stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
    open(d + "/pid." + p["Label"], "w").write(str(r.pid))
else:
    f = d + "/pid." + a[-1].split("/")[-1]
    if not os.path.exists(f): sys.exit(3)
    try: os.kill(int(open(f).read()), signal.SIGTERM)
    except OSError: pass
    os.remove(f)
'''
FAKE_TWG = r'''#!/usr/bin/env python3
import json, os, sys
if os.path.exists(os.environ["FAKE"] + "/twg-out"): sys.exit(1)
if os.path.exists(os.environ["FAKE"] + "/twg-error"): print(json.dumps({"ok": False, "error": {"code": "x"}})); sys.exit(1)
if os.path.exists(os.environ["FAKE"] + "/twg-odd"): print(json.dumps(["odd"])); sys.exit(0)
if "get" in sys.argv: print("{}"); sys.exit(0)
print(json.dumps([{"id": 1, "title": "t", "author": {"display_name": n}, "destination": {"branch": {"name": "develop"}}} for n in ("Kim", "Lee", "Kim")] if "prs" in sys.argv else []))
'''


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class New(unittest.TestCase):
    def setUp(self):
        self.dir = os.path.realpath(tempfile.mkdtemp(prefix="wb-setup-", dir="/tmp"))
        self.home, self.fake, b = (os.path.join(self.dir, x) for x in ("home", "fake", "bin"))
        self.board, self.proj = os.path.join(self.home, "work-board"), os.path.join(self.home, "my project")
        for d in (self.home, self.fake, b, self.proj):
            os.makedirs(d)
        files = subprocess.run(["git", "-C", SRC, "ls-files", "-z", "-co", "--exclude-standard"], capture_output=True, text=True).stdout.split("\0")
        for f in files:
            if f and not f.startswith("art/"):
                shutil.copy(os.path.join(SRC, f), self.mk(os.path.join(self.board, f)))
        for n, t in (("orca", FAKE_ORCA), ("launchctl", FAKE_LAUNCHCTL), ("osascript", "#!/bin/sh\n"), ("twg", FAKE_TWG)):
            open(os.path.join(b, n), "w").write(t)
            os.chmod(os.path.join(b, n), 0o755)
        subprocess.run(["git", "init", "-q", self.proj])
        subprocess.run(["git", "-C", self.proj, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"])
        self.log = self.mk(os.path.join(self.home, ".claude/projects", re.sub(r"[^A-Za-z0-9]", "-", self.proj), "a.jsonl"))
        open(self.log, "w").write("{}\n")
        self.port = port()
        self.env = {"HOME": self.home, "PATH": b + ":/usr/bin:/bin:/usr/sbin:/sbin", "FAKE": self.fake, "TMUX_TMPDIR": self.fake,
                    "LANG": "ko_KR.UTF-8", "BOARD_RULES": "아니요", "BOARD_PORT": str(self.port), "BOARD_ORCA": os.path.join(b, "orca"), "BOARD_TWG": os.path.join(b, "twg")}
        now = int(time.time() * 1000)
        self.orca(agents=[{"orcaSessionId": i, "worktreeId": "r::" + self.proj, "workspace": "w", "title": t, "updatedAt": now, "state": "done"}
                          for i, t in (("lead-1111", "팀장 창"), ("work-2222", "로그인 고침"))],
                  workers=[{"dispatchId": "ctx_1", "runId": "run_a", "resource": {"endpointIncarnation": "structured:work-2222"},
                            "projection": {"liveness": {"verdict": "live"}}}],
                  runs=[{"id": "run_a", "objective": "내 일", "updated_at": "2026-01-01T00:00:00Z", "legacy": 0}], current={"lead-1111": "run_a", "next-3333": "run_a"})

    def test_lead_rules(self):
        guards = lambda: open(self.proj + "/.claude/settings.local.json").read().count("] || python3 ")
        e = dict(BOARD_AGENTS="orca", BOARD_PROJECT=self.proj, BOARD_LEAD="orca_session_id:lead-1111", BOARD_RULES="")
        self.install(**e)
        self.assertEqual((guards(), self.conf().get("lead_rules")), (0, None))
        rc, out = self.install(answers=[("팀장 규칙도 넣을까요?", ""), ("시험 말을", "")], **e)
        self.assertEqual((guards(), self.conf()["lead_rules"]), (4, True), out)
        rc, out = self.install(answers=[("시험 말을", "")], **e)
        self.assertNotIn("넣을까요?", out)
        self.assertEqual(guards(), 4, out)
        subprocess.run(["/bin/bash", self.board + "/uninstall.sh"], env=dict(self.env, BOARD_PROJECT=self.proj), capture_output=True)
        self.assertEqual((guards(), self.conf()["lead_rules"]), (0, False))

    def tearDown(self):
        for f in os.listdir(self.fake):
            if f.startswith("pid."):
                try:
                    os.kill(int(open(os.path.join(self.fake, f)).read()), signal.SIGTERM)
                except OSError:
                    pass
        subprocess.run(["tmux", "kill-server"], env=dict(self.env, PATH="/opt/homebrew/bin:" + self.env["PATH"]), capture_output=True) if shutil.which("tmux") else None
        shutil.rmtree(self.dir, ignore_errors=True)

    def mk(self, p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        return p

    def orca(self, **kv):
        p = os.path.join(self.fake, "orca.json")
        s = json.load(open(p)) if os.path.exists(p) else {}
        s.update(kv)
        json.dump(s, open(p, "w"))

    def conf(self, **kv):
        p = os.path.join(self.board, "config.json")
        c = json.load(open(p))
        if kv:
            c.update(kv)
            json.dump(c, open(p, "w"))
        return c

    def install(self, *args, answers=None, **env):
        """answers: [(part of a prompt, what to type)], in order, on a real terminal; None: BOARD_YES=1."""
        e = dict(self.env, **env)
        cmd = ["/bin/bash", os.path.join(self.board, "install.sh"), *args]
        if answers is None:
            r = subprocess.run(cmd, env=dict(e, BOARD_YES="1"), capture_output=True, text=True, timeout=90, stdin=subprocess.DEVNULL)
            return r.returncode, r.stdout + r.stderr
        pid, fd = pty.fork()
        if pid == 0:
            os.execve(cmd[0], cmd, e)
        out, at, left, end = b"", 0, list(answers), time.time() + 90
        while time.time() < end:
            if select.select([fd], [], [], 0.2)[0]:
                try:
                    chunk = os.read(fd, 65536)
                except OSError:
                    break
                if not chunk:
                    break
                out += chunk
            text = out.decode("utf-8", "replace")
            if left and left[0][0] in text[at:] and text.rstrip(" ").endswith(":"):
                at = len(text)
                os.write(fd, (left.pop(0)[1] + "\n").encode())
        else:
            os.kill(pid, signal.SIGKILL)
        rc = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1]) if hasattr(os, "waitstatus_to_exitcode") else os.waitpid(pid, 0)[1] >> 8
        text = out.decode("utf-8", "replace")
        self.assertEqual(left, [], "묻지 않은 질문이 남음\n" + text)
        return rc, text

    def doctor(self):
        t = time.time()
        r = subprocess.run(["/bin/bash", os.path.join(self.board, "board.sh"), "doctor"], env=self.env, capture_output=True, text=True, timeout=60)
        self.assertLess(time.time() - t, 30)
        self.assertEqual(r.stderr, "")
        return r.returncode, r.stdout

    def bad(self, *names):
        """The doctor names exactly these links."""
        rc, out = self.doctor()
        self.assertEqual(re.findall(r"^안 됨  ([^:]+):", out, re.M), list(names), out)
        for i in re.findall(r"(?:lead|work|next)-\d{4}", out):
            self.fail("창 주소가 통째로 찍힘: " + i)
        return rc, out

    def hook(self, event, sid="", handle="", name="lead-hook.py", **inp):
        e = dict(self.env, ORCA_AGENT_SESSION_ID=sid, ORCA_TERMINAL_HANDLE=handle)
        r = subprocess.run(["python3", os.path.join(self.board, name)], input=json.dumps(dict(inp, hook_event_name=event, cwd=inp.get("cwd", self.proj))),
                           env=e, capture_output=True, text=True, timeout=20)
        self.assertEqual((r.returncode, r.stderr), (0, ""))
        return r.stdout

    def lead(self):
        return open(os.path.join(self.board, "lead.txt")).read().strip().split(":")[-1]

    def settings(self):
        return json.load(open(os.path.join(self.proj, ".claude/settings.local.json")))

    # ---------- installs ----------

    def test_orca_asks_little_and_connects(self):
        rc, out = self.install(answers=[("연결 방식", ""), ("프로젝트 폴더", ""), ("창이 팀장", ""), ("Orca 실행", ""), ("Bitbucket 저장소", ""), ("시험 말", "")])
        self.assertEqual(rc, 0, out)
        self.assertIn("모두 연결됐습니다", out)
        self.assertNotIn("로그인 고침", out)  # a worker's window is not offered as the lead
        c = self.conf()
        self.assertEqual((c["agents"], c["project"], c["run"], self.lead()), ("orca", self.proj, "run_a", "lead-1111"))
        self.assertIn("/.claude/projects/", c["lead_log"])
        self.assertFalse(os.path.exists(self.fake + "/sent"))  # no test words without a yes

    def test_plain_from_nothing_twice_keeps_what_was_there(self):
        p = self.mk(os.path.join(self.proj, ".claude/settings.local.json"))
        mine = {"permissions": {"allow": ["Bash(ls)"]}, "hooks": {"Stop": [{"matcher": "", "hooks": [{"type": "command", "command": "echo mine"}]}]}}
        json.dump(mine, open(p, "w"))
        rc, out = self.install(answers=[("연결 방식", "plain"), ("프로젝트 폴더", self.proj.replace(" ", "\\ ") + " "), ("전하는 방법", ""), ("Bitbucket 저장소", ""), ("시험 말", "예")])
        self.assertEqual(rc, 0, out)
        self.assertIn("팀장이 쉬는 중이면", out)
        self.assertIn("현황판 설치 시험", open(os.path.join(self.board, "inbox.jsonl")).read())
        one = self.settings()
        self.assertEqual(one["permissions"], mine["permissions"])
        self.assertEqual(one["hooks"]["Stop"][0], mine["hooks"]["Stop"][0])
        self.assertEqual(sum(len(g["hooks"]) for gs in one["hooks"].values() for g in gs), 6)
        self.conf(quiet_minutes=33)
        rc, out = self.install(answers=[("Orca 로 잇는", "아니요"), ("시험 말", "")])  # everything is connected: only the way out of plain is offered
        self.assertEqual((rc, self.settings(), self.conf()["quiet_minutes"], self.conf()["agents"]), (0, one, 33, "plain"), out)
        r = subprocess.run(["/bin/bash", os.path.join(self.board, "uninstall.sh")], env=dict(self.env, BOARD_PROJECT=self.proj), capture_output=True, text=True)
        self.assertEqual((r.returncode, self.settings()), (0, mine), r.stdout + r.stderr)

    def test_plain_with_orca_is_offered_the_switch(self):
        self.install(BOARD_AGENTS="plain", BOARD_PROJECT=self.proj)
        self.assertEqual(self.conf()["agents"], "plain")
        rc, out = self.install()  # asked nothing: the way stays
        self.assertEqual((rc, self.conf()["agents"]), (0, "plain"), out)
        self.assertIn("Orca 창에는 바로 안 보임", out)
        rc, out = self.install(answers=[("Orca 로 잇는", ""), ("프로젝트 폴더", ""), ("창이 팀장", ""), ("Orca 실행", ""), ("Bitbucket 저장소", ""), ("시험 말", "예")])
        self.assertEqual((rc, self.conf()["agents"], self.lead()), (0, "orca", "lead-1111"), out)
        self.assertIn("orca_session_id:lead-1111", open(self.fake + "/sent").read())

    def test_missing_values_do_not_end_like_a_success(self):
        self.orca(agents=[], workers=[], runs=[])
        rc, out = self.install(answers=[("연결 방식", ""), ("프로젝트 폴더", self.proj), ("창이 팀장", ""), ("Orca 실행", ""), ("Bitbucket 저장소", "")])
        self.assertEqual(rc, 1, out)
        self.assertRegex(out, "켜졌지만 아직 연결 안 됨: 팀장에게 말 보내기 · 팀원 목록")
        now = int(time.time() * 1000)
        self.orca(agents=[{"orcaSessionId": "lead-1111", "worktreeId": "r::" + self.proj, "title": "팀장 창", "updatedAt": now}],
                  runs=[{"id": "run_a", "objective": "내 일", "updated_at": "2026-01-01T00:00:00Z"}])
        rc, out = self.install(answers=[("창이 팀장", ""), ("Orca 실행", ""), ("시험 말", "예")])  # only what was missing
        self.assertEqual(rc, 0, out)
        self.assertIn("orca_session_id:lead-1111", open(self.fake + "/sent").read())

    def test_several_windows_need_a_choice(self):
        now = int(time.time() * 1000)
        self.orca(agents=[{"orcaSessionId": i, "worktreeId": "r::" + self.proj, "title": i[:4], "updatedAt": now - k} for k, i in enumerate(("side-4444", "lead-1111"))])
        rc, out = self.install(answers=[("연결 방식", ""), ("프로젝트 폴더", ""), ("창이 팀장", "2"), ("Orca 실행", ""), ("Bitbucket 저장소", "-"), ("시험 말", "")])
        self.assertEqual((rc, self.lead()), (0, "lead-1111"), out)

    def test_bitbucket_name_is_offered(self):
        subprocess.run(["git", "-C", self.proj, "remote", "add", "origin", "git@bitbucket.org:team/app.git"])
        rc, out = self.install(answers=[("연결 방식", ""), ("프로젝트 폴더", ""), ("창이 팀장", ""), ("Orca 실행", ""), ("Bitbucket 저장소", ""), ("내 이름", "1"), ("시험 말", "")])
        self.assertEqual((rc, self.conf()["repo"], self.conf()["me"]), (0, "team/app", "Kim"), out)
        open(self.fake + "/twg-out", "w").close()
        rc, out = self.bad("Bitbucket 읽기")
        self.assertEqual(rc, 0)  # the board works without it
        self.assertIn("twg login", out)

    def test_folders_macos_closes(self):
        for d in ("Desktop", "Documents", "Downloads"):
            to = self.mk(os.path.join(self.home, d, "work-board"))
            shutil.copytree(self.board, to)
            r = subprocess.run(["/bin/bash", to + "/install.sh"], env=dict(self.env, BOARD_YES="1"), capture_output=True, text=True)
            self.assertEqual(r.returncode, 1)
            self.assertIn(f"mv '{to}' ~/work-board", r.stderr)
        self.assertFalse(os.path.exists(self.fake + "/launchctl"))

    def test_moved_folder_leaves_no_dead_hook(self):
        self.install(BOARD_AGENTS="plain", BOARD_PROJECT=self.proj)
        to = os.path.join(self.home, "board2")
        os.rename(self.board, to)
        self.board = to
        rc, out = self.install()
        cmds = [h["command"] for gs in self.settings()["hooks"].values() for g in gs for h in g["hooks"]]
        self.assertEqual((rc, len(cmds), all("/board2/" in c for c in cmds)), (0, 5, True), out)

    def test_another_boards_port_is_not_taken_over(self):
        rc, _ = self.install(BOARD_AGENTS="plain", BOARD_PROJECT=self.proj)
        two = os.path.join(self.home, "second")
        shutil.copytree(self.board, two)
        os.remove(two + "/config.json")
        r = subprocess.run(["/bin/bash", two + "/install.sh"], env=dict(self.env, BOARD_YES="1", BOARD_AGENTS="plain", BOARD_PROJECT=self.proj), capture_output=True, text=True)
        self.assertEqual((rc, r.returncode), (0, 1))
        self.assertIn("다른 폴더의 현황판", r.stderr)
        self.bad()

    # ---------- the doctor names the broken link ----------

    def test_doctor_orca(self):
        self.assertEqual(self.install(BOARD_AGENTS="orca")[0], 0)
        self.assertEqual(self.bad()[0], 0)
        lead = os.path.join(self.board, "lead.txt")
        keep, c = open(lead).read(), self.conf()
        os.remove(self.log)
        self.assertEqual(self.bad("팀장이 하는 일 보이기")[0], 0)
        open(self.log, "w").close()
        for word, kv, names in (("비어", {"run": ""}, ["팀원 목록"]), ("이 Orca 에 없음", {"run": "run_zzzz"}, ["팀원 목록"]),
                                ("폴더가 없음", {"worktrees": "/none"}, ["팀원 폴더"]), ("내 이름이 비어", {"repo": "a/b", "me": ""}, ["Bitbucket 읽기"]),
                                ("Orca 명령이 없음", {"orca": "/none"}, ["팀장에게 말 보내기", "팀원 목록"]), ("프로젝트 폴더", {"project": ""}, ["팀장 훅"])):
            self.conf(**kv)
            rc, out = self.bad(*names)
            self.assertIn(word, out)
            self.assertEqual(rc, 0 if names[0] in ("팀원 폴더", "Bitbucket 읽기") else 1)
            self.conf(**{k: c[k] for k in kv})
        for text, word in (("", "비어 있음"), ("orca_session_id:gone-9999", "닫혔음"), ("orca_session_id:work-2222", "팀원 창")):
            open(lead, "w").write(text)
            self.conf(lead="")
            self.assertIn(word, self.bad("팀장에게 말 보내기")[1])
        open(lead, "w").write(keep)
        agents = json.load(open(self.fake + "/orca.json"))["agents"]
        self.orca(agents=[dict(a, worktreeId="r::/elsewhere") for a in agents])
        self.assertIn("다른 폴더(/elsewhere)", self.bad("팀장에게 말 보내기")[1])
        self.orca(off=True, agents=agents)
        self.assertIn("Orca 앱을 켜고", self.bad("팀장에게 말 보내기", "팀원 목록")[1])

    def test_doctor_cards_hooks_server(self):
        self.assertEqual(self.install(BOARD_AGENTS="plain", BOARD_PROJECT=self.proj)[0], 0)
        st, se = os.path.join(self.board, "status.json"), os.path.join(self.proj, ".claude/settings.local.json")
        keep = open(st).read()
        ok = {"no": 1, "title": "a", "state": "run"}
        for items, words in (([dict(ok, pr="#12")], "1번: pr 칸이 목록"), ([dict(ok, state="going")], "없는 상태 「going」"), ([ok, ok], "1번: 번호가 겹침"),
                             ([dict(ok, links=[{"label": "x"}])], "주소(href)"), ([dict(ok, kind="x")], "없는 종류"), ([dict(ok, no="7")], "숫자가 아님")):
            json.dump({"items": items}, open(st, "w"))
            self.assertIn(words, self.bad("카드 파일")[1])
        open(st, "w").write("{")
        self.assertIn("JSON", self.bad("카드 파일")[1])
        open(st, "w").write(keep)
        s = open(se).read()
        open(se, "w").write(s.replace("inbox-hook.py", "x.py"))
        self.assertIn("빠진 훅: inbox-hook.py", self.bad("팀장 훅", "팀장에게 말 보내기")[1])
        open(se, "w").write(s)
        self.conf(deliver="tmux", tmux_target="none-here")
        self.assertIn("tmux", self.bad("팀장에게 말 보내기")[1])
        self.conf(deliver="hook")
        subprocess.run(["launchctl", "bootout", "gui/0/local.work-board." + str(self.port)], env=self.env)
        time.sleep(0.5)
        self.assertIn("꺼져 있음", self.bad("서버")[1])
        open(os.path.join(self.board, "config.json"), "w").write("{")
        self.assertEqual(self.bad("설정 파일")[0], 1)

    def test_server_kept_by_another_service(self):
        """A board started by a service of another name: its hooks are added, its server is left alone."""
        self.install(BOARD_AGENTS="plain", BOARD_PROJECT=self.proj)
        os.remove(os.path.join(self.home, "Library/LaunchAgents", f"local.work-board.{self.port}.plist"))
        os.remove(os.path.join(self.proj, ".claude/settings.local.json"))
        before = open(self.fake + "/launchctl").read()
        rc, out = self.install(BOARD_PROJECT=self.proj)
        self.assertEqual((rc, open(self.fake + "/launchctl").read()), (0, before), out)
        self.bad()

    def test_running_server_follows_a_new_run(self):
        self.install(BOARD_AGENTS="orca")
        self.conf(run="run_new", lead_log="/x/*.jsonl")
        code = "import server as s; s.RUN = s.LEAD_LOG = 'old'; s.reload_links(); print(s.RUN, s.LEAD_LOG); open('config.json', 'w').write('{'); s.reload_links(); print(s.RUN)"
        r = subprocess.run(["/usr/bin/python3", "-c", code], cwd=self.board, env=self.env, capture_output=True, text=True)
        self.assertEqual(r.stdout, "run_new /x/*.jsonl\nrun_new\n", r.stderr)

    def test_a_failed_read_does_not_stop_the_board(self):
        """live.json keeps following after Bitbucket or Orca answers with an error or in an unknown shape."""
        flag = lambda n: os.path.join(self.fake, n)
        st, lv = os.path.join(self.board, "status.json"), os.path.join(self.board, "live.json")
        agents = json.load(open(flag("orca.json")))["agents"]
        cards = []

        def live(want):
            """A new worker on a card makes the server read again at once; waits for live.json to show what is wanted."""
            cards.append({"no": len(cards) + 1, "title": "a", "state": "todo", "dispatch": [f"ctx_new{len(cards)}"]})
            json.dump({"items": cards}, open(st + ".new", "w"))
            os.replace(st + ".new", st)
            end = time.time() + 25
            while time.time() < end:
                try:
                    got = json.load(open(lv))
                    if want(got):
                        return got
                except (OSError, ValueError):
                    pass
                time.sleep(0.2)
            self.fail("live.json 이 따라오지 않음")

        self.assertEqual(self.install(BOARD_AGENTS="orca")[0], 0)
        self.conf(repo="team/app", me="Kim")
        open(flag("twg-error"), "w").close()
        self.install()  # starts the server again with the repository
        self.assertEqual(len(live(lambda x: not x["ok"])["workers"]), 1)
        os.remove(flag("twg-error"))
        live(lambda x: x["ok"] and len(x["prs"]) == 2)
        open(flag("twg-odd"), "w").close()
        self.assertEqual(len(live(lambda x: not x["ok"])["workers"]), 1)
        self.assertIn("collect_bb", open(os.path.join(self.board, "server.log")).read())
        os.remove(flag("twg-odd"))
        live(lambda x: x["ok"])
        self.orca(agents=["odd"])
        end = time.time() + 40
        while "collect\n" not in open(os.path.join(self.board, "server.log")).read() and time.time() < end:
            time.sleep(0.2)
        self.orca(agents=agents[:1])
        live(lambda x: len(x["chats"]) == 1)

    def test_server_that_never_starts(self):
        open(self.fake + "/no-start", "w").close()
        rc, out = self.install(BOARD_AGENTS="plain", BOARD_PROJECT=self.proj)
        self.assertEqual(rc, 1)
        self.assertIn("켜졌지만 아직 연결 안 됨: 서버", out)

    # ---------- the lead's window ----------

    def test_lead_window_changes_by_itself(self):
        self.install(BOARD_AGENTS="orca")
        self.assertIn("AGENTS.md", self.hook("SessionStart", "lead-1111", source="compact"))
        self.assertEqual(self.hook("SessionStart", "side-4444"), "")
        s = json.load(open(self.fake + "/orca.json"))
        new = dict(s["agents"][0], orcaSessionId="next-3333", title="새 창")
        self.orca(agents=s["agents"] + [new])
        # the old window is still open: told once, nothing written
        self.assertIn("board.sh lead", self.hook("UserPromptSubmit", "next-3333", prompt="안녕"))
        self.assertEqual((self.hook("UserPromptSubmit", "next-3333", prompt="안녕"), self.lead()), ("", "lead-1111"))
        # the old window is closed: a worker never takes over, whichever sign shows it
        self.orca(agents=[s["agents"][1], new], current={"next-3333": "run_b"})
        self.assertEqual(self.hook("UserPromptSubmit", "work-2222", prompt="안녕"), "")
        self.assertEqual(self.hook("UserPromptSubmit", "next-3333", "structworker_x", prompt="안녕"), "")
        self.assertEqual(self.hook("UserPromptSubmit", "next-3333", prompt="You are a dispatched worker."), "")
        self.assertEqual(self.hook("UserPromptSubmit", "", prompt="안녕"), "")
        self.assertEqual(self.lead(), "lead-1111")
        self.orca(off=True)  # Orca does not answer: that is not a closed window
        self.assertEqual((self.hook("UserPromptSubmit", "next-3333", prompt="안녕"), self.lead()), ("", "lead-1111"))
        self.orca(off=False)
        self.assertIn("AGENTS.md", self.hook("UserPromptSubmit", "next-3333", prompt="안녕"))
        self.assertEqual((self.lead(), self.conf()["run"]), ("next-3333", "run_b"))

    def test_board_sh_lead(self):
        self.install(BOARD_AGENTS="orca", BOARD_LEAD="orca_session_id:gone-9999")
        def lead(sid):
            return subprocess.run(["/bin/bash", os.path.join(self.board, "board.sh"), "lead"], env=dict(self.env, ORCA_AGENT_SESSION_ID=sid), capture_output=True, text=True, stdin=subprocess.DEVNULL)
        self.assertEqual((lead("work-2222").returncode, lead("").returncode, self.lead()), (1, 1, "gone-9999"))
        r = lead("lead-1111")
        self.assertEqual((r.returncode, self.lead()), (0, "lead-1111"), r.stderr)
        self.assertNotIn("lead-1111", r.stdout)

    def test_plain_lead_reads_the_rules_again(self):
        self.install(BOARD_AGENTS="plain", BOARD_PROJECT=self.proj)
        self.assertIn("AGENTS.md", self.hook("SessionStart", source="startup"))
        wt = os.path.join(self.proj, "wt", "a")
        subprocess.run(["git", "-C", self.proj, "worktree", "add", "-q", "-b", "a", wt])
        self.assertEqual(self.hook("SessionStart", cwd=wt), "")

    def test_worker_in_the_leads_folder_does_not_answer_as_the_lead(self):
        self.install(BOARD_AGENTS="orca")
        t = os.path.join(self.fake, "t.jsonl")
        open(t, "w").write("\n".join(json.dumps(x) for x in ({"type": "user", "uuid": "u", "message": {"content": "hi"}}, {"type": "assistant", "message": {"content": [{"type": "text", "text": "대답"}]}})))
        feed = os.path.join(self.board, "feed.json")
        said = lambda: os.path.exists(feed) and "대답" in open(feed).read()
        self.hook("Stop", "work-2222", "structworker_x", "mirror-hook.py", transcript_path=t)
        self.assertFalse(said())
        self.hook("Stop", "lead-1111", "structchat_y", "mirror-hook.py", transcript_path=t)
        self.assertTrue(said())


class Page:
    """A browser page's side of the terminal's WebSocket, with whatever headers a test wants to pretend. secret: what it
    proves itself with; None asks to be allowed, and self.secret is then what it was given."""
    def __init__(self, me, secret=None, first=None, ip="127.0.0.1", **heads):
        h = {"Host": me, "Origin": "http://" + me, "Upgrade": "websocket", "Connection": "Upgrade",
             "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ=="}
        h.update({k.replace("_", "-"): v for k, v in heads.items()})
        self.s = socket.create_connection((ip, int(me.split(":")[1])), 10)
        self.f, self.out, self.notes, self.secret = self.s.makefile("rb"), bytearray(), [], secret
        self.s.sendall(("GET /ws HTTP/1.1\r\n" + "".join(f"{k}: {v}\r\n" for k, v in h.items() if v is not None) + "\r\n").encode())
        self.code = int(self.f.readline().split()[1])
        while self.f.readline().strip():
            pass
        if self.code != 101:
            return
        nonce = self.until(lambda p: p.notes).notes.pop()["nonce"]
        if secret is None:
            self.send({"t": "pair"})
            self.secret = self.until(lambda p: p.notes).notes[0].get("secret")
            if not self.secret:
                return
            self.notes.pop()
        sign = lambda x: hmac.new(bytes.fromhex(self.secret) if len(self.secret) == 64 else self.secret.encode(), x.encode(), hashlib.sha256).hexdigest()
        self.send(dict({"t": "open", "proof": sign("page " + nonce), "nonce": "mine", "id": "", "cols": 80, "rows": 24}, **(first or {})))
        note = self.until(lambda p: p.notes).notes[0]
        if note["t"] == "me":  # the server proves itself too
            assert note["proof"] == sign("server mine"), note
            self.notes.pop(0)

    def close(self):
        self.s.close()
        self.f.close()

    def send(self, x):
        op, d = (1, json.dumps(x).encode()) if isinstance(x, dict) else (2, x)
        n = len(d)
        self.s.sendall(bytes([128 | op]) + (bytes([128 | n]) if n < 126 else b"\xfe" + n.to_bytes(2, "big")) + b"\0\0\0\0" + d)

    def until(self, ok, sec=15):
        """Reads until ok(page); self.out is what the shell printed, self.notes the JSON messages."""
        end = time.time() + sec
        while not ok(self):
            left = end - time.time()
            if left <= 0:
                raise AssertionError(f"기다리다 끝남: {self.out[-300:]!r} {self.notes}")
            if not select.select([self.s], [], [], min(left, 0.2))[0] and not self.f.peek(1):
                continue
            a, n = self.f.read(2)
            n = int.from_bytes(self.f.read(2), "big") if n == 126 else int.from_bytes(self.f.read(8), "big") if n == 127 else n
            d = self.f.read(n)
            if a & 15 == 2:
                self.out += d
                self.send({"t": "drawn", "n": n})
            elif a & 15 == 1:
                self.notes.append(json.loads(d))
        return self

    def put(self, text):
        said = lambda p: [x["why"] for x in p.notes if x["t"] == "put"]
        n = len(said(self))
        self.send({"t": "put", "text": text})
        why = said(self.until(lambda p: len(said(p)) > n))[-1]
        self.send({"t": "shown"})
        return why


class Terminal(New):
    """The terminal in the board page: who may reach it, and that nothing runs by itself. It uses this Mac's login shell in the pretend HOME."""
    def ask(self, path, host="127.0.0.1", data=None, **heads):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        c.request("GET" if data is None else "POST", path, data, dict({"Host": f"{host}:{self.port}"}, **{k.replace("_", "-"): v for k, v in heads.items()}))
        r = c.getresponse()
        return r, r.read()

    def start(self, on):
        feat = os.path.join(self.home, "features")
        self.mk(os.path.join(feat, "x"))
        for n in ("a.html", "b.svg", "c.md"):
            open(os.path.join(feat, n), "w").write("<script>1</script>")
        json.dump(dict({"port": self.port, "agents": "plain", "notify": False, "features": feat, "usage": "", "topics": []}, **on), open(os.path.join(self.board, "config.json"), "w"))
        json.dump({"items": []}, open(os.path.join(self.board, "status.json"), "w"))
        log = open(os.path.join(self.board, "server.log"), "w")
        self.srv = subprocess.Popen([sys.executable, os.path.join(self.board, "server.py")], cwd=self.board, env=self.env, stdout=log, stderr=log)
        self.addCleanup(self.srv.wait)
        self.addCleanup(self.srv.terminate)
        self.addCleanup(log.close)
        for _ in range(100):
            try:
                self.ask("/status.json")
                # a new board answers before its first round has written this file: wait for that too
                self.term = json.load(open(os.path.join(self.board, "live.json"))).get("terminal")
                return
            except OSError:
                time.sleep(0.1)

        self.fail(open(os.path.join(self.board, "server.log")).read())

    def says(self, word):
        """What the person presses in the macOS dialog (a pretend osascript, which keeps what it was asked)."""
        fp = os.path.join(self.dir, "bin", "osascript")
        open(fp, "w").write(f'#!/bin/sh\ncat >> "{self.home}/asked"\necho "{word}"\n')
        os.chmod(fp, 0o755)

    def asked(self):
        fp = os.path.join(self.home, "asked")
        return open(fp).read().count("display dialog") if os.path.exists(fp) else 0

    def allowed(self):
        self.says("허용")
        p = Page(self.term).until(lambda p: p.notes)
        p.close()
        return p.secret

    def door(self, path="/", **heads):
        c = http.client.HTTPConnection("127.0.0.1", int(self.term.split(":")[1]), timeout=10)
        c.request("GET", path, None, dict({"Host": self.term}, **heads))
        r = c.getresponse()
        return r, r.read()

    def listens(self):
        out = subprocess.run(["/usr/sbin/lsof", "-nP", "-a", "-p", str(self.srv.pid), "-iTCP", "-sTCP:LISTEN", "-Fn"], capture_output=True, text=True).stdout
        return sorted(int(x.rsplit(":", 1)[1]) for x in out.splitlines() if x[0] == "n")

    def test_terminal_is_off_by_default(self):
        json.dump({"terminal": 1234}, open(os.path.join(self.board, "live.json"), "w"))  # left by a run that had it on
        self.start({})
        self.assertEqual((self.term, self.listens()), (False, [self.port] * 2))  # 127.0.0.1 and ::1
        self.start_again({"terminal": True})
        self.assertRegex(self.term, r"^[0-9a-f]{32}\.localhost:\d+$")
        self.assertEqual(self.listens(), sorted([self.port, int(self.term.split(":")[1])] * 2))

    def start_again(self, on):
        self.srv.terminate()
        self.srv.wait()
        self.start(on)

    def test_terminal_only_for_its_own_page(self):
        self.start({"terminal": True})
        port, board = int(self.term.split(":")[1]), f"http://127.0.0.1:{self.port}"
        secret = self.allowed()
        # the connection, even with the secret: another site, a sandboxed upload, the board itself, the work files, no Origin, a renamed host
        for heads in ({"Origin": "https://evil.example"}, {"Origin": "null"}, {"Origin": None}, {"Origin": board}, {"Origin": f"http://localhost:{port}"}, {"Origin": f"http://127.0.0.1:{port}"},
                      {"Host": f"localhost:{port}"}, {"Host": f"127.0.0.1:{port}"}, {"Host": "0" * 32 + f".localhost:{port}"}, {"Host": "evil.example"}, {"Host": f"127.0.0.1:{self.port}"}, {"Sec_Fetch_Site": "cross-site"}, {"Sec_Fetch_Site": "same-site"}):
            self.assertEqual(Page(self.term, secret, **heads).code, 403, heads)
        # the right headers without the secret (any program can write headers)
        for wrong in ("0" * 64, "x"):
            self.assertEqual(Page(self.term, wrong).until(lambda p: p.notes).notes[0], {"t": "stranger"})
        for ip in ("127.0.0.1", "::1"):  # a browser takes the name to either
            self.assertEqual(Page(self.term, secret, ip=ip).until(lambda p: p.notes).notes[0]["t"], "open")
        self.assertIsNotNone(Page(self.term, ip="::1").secret)
        # its address serves its own page and nothing else; only the board may frame it
        r, body = self.door()
        csp = r.getheader("Content-Security-Policy")
        self.assertEqual(r.status, 200)
        self.assertIn(board.encode(), body)
        self.assertTrue(csp.startswith("default-src 'none'; script-src 'self';") and csp.endswith(f"frame-ancestors {board}"), csp)
        for path in ("/f/a.html", "/index.html", "/status.json", "/config.json", "/xterm/../server.py", "/terminal.py", "/?x"):
            self.assertEqual(self.door(path)[0].status, 404, path)
        self.assertEqual(self.door(Host="evil.example")[0].status, 403)
        self.assertEqual(self.door(Host=f"localhost:{port}")[0].status, 403)
        # the board's address has no way in any more
        self.assertEqual(self.ask("/term/key", data="{}", Origin=board, Content_Type="application/json")[0].status, 404)
        self.assertEqual(self.ask("/term/ws")[0].status, 404)
        # a page that is not the board's own never runs on the board's address
        for path in ("/f/a.html", "/f/b.svg", "/f/./a.html", "//f/a.html", "/f/%61.html", "/f/a.html?x.md"):
            r, body = self.ask(path)
            self.assertTrue(r.status == 302 and r.getheader("Location").startswith(f"http://localhost:{self.port}/") or r.status == 404, (path, r.status))
            self.assertNotIn(b"<script>1", body)
        self.assertEqual(self.ask("/f/a.html", host="localhost")[0].status, 200)
        self.assertIn("sandbox", self.ask("/f/")[0].getheader("Content-Security-Policy"))
        up = os.path.join(self.board, "uploads", "20260101-000000-abcdef01.html")
        open(self.mk(up), "w").write("<script>1</script>")
        r, body = self.ask("/uploads/" + os.path.basename(up))
        self.assertEqual((r.status, body), (200, b"<script>1</script>"))
        self.assertIn("sandbox allow-scripts", " ".join(v for k, v in r.getheaders() if k == "Content-Security-Policy"))
        # and no other site may frame the board
        self.assertIn("frame-ancestors 'self'", self.ask("/")[0].getheader("Content-Security-Policy"))

    def test_terminal_asks_the_person_once(self):
        self.start({"terminal": True})
        self.says("막기")
        p = Page(self.term)
        self.assertEqual((p.secret, p.notes), (None, [{"t": "refused"}]))
        self.assertEqual(self.asked(), 1)
        self.says("허용")  # an app just refused is not asked about again
        self.assertEqual((Page(self.term).secret, self.asked()), (None, 1))
        self.start_again({"terminal": True})
        # allowed once: the secret goes to that page, and what holds it is not asked again
        old, secret = self.term, Page(self.term).secret
        self.assertEqual((len(secret), self.asked()), (64, 2))
        self.assertEqual(Page(self.term, secret).until(lambda p: p.notes).notes[0]["t"], "open")
        self.assertEqual(self.asked(), 2)
        self.assertIn("앱이 현황판 터미널을 열려고 합니다", open(os.path.join(self.home, "asked")).read())
        # a server started again: another address and another secret, so the old one opens nothing, and nothing was kept on disk
        self.start_again({"terminal": True})
        self.assertNotEqual(self.term.split(":")[0], old.split(":")[0])
        self.assertEqual(Page(self.term, secret).until(lambda p: p.notes).notes[0], {"t": "stranger"})
        for d, _, names in os.walk(self.home):
            for n in names:
                self.assertNotIn(secret.encode(), open(os.path.join(d, n), "rb").read(), (d, n))

    def test_terminal_throws_away_what_is_typed_during_a_put(self):
        """The person presses Enter before the command is there to read: it must not run."""
        self.start({"terminal": True, "terminal_cwd": self.proj})
        open(os.path.join(self.home, ".zshrc"), "w").write("PS1='> '\n")
        made = lambda n: os.path.exists(os.path.join(self.proj, n))
        p = Page(self.term, self.allowed())
        p.until(lambda p: b"\x1b[?2004h" in p.out)
        p.send(b"sleep 3\r")
        time.sleep(1)
        # a page that does not hold its keys back at all: only the server is tried here
        p.send({"t": "put", "text": "touch unread"})
        for x in (b"\r", b"touch typed\r", b"\n"):
            p.send(x)
            time.sleep(0.3)
        p.until(lambda p: p.notes[-1]["t"] == "put")
        self.assertEqual(p.notes[-1]["why"], "")
        p.send(b"\r")  # on its way before the page showed the answer
        time.sleep(1.5)
        self.assertFalse(made("unread") or made("typed"))
        p.send({"t": "shown"})
        p.send(b"\r")
        p.until(lambda _: made("unread"))
        # Ctrl+C goes through, and the put lands after it
        p.send(b"sleep 30\r")
        time.sleep(0.5)
        p.send({"t": "put", "text": "touch later"})
        p.send(b"\x03")
        n = len(p.notes)
        p.until(lambda p: len(p.notes) > n)
        self.assertEqual(p.notes[-1]["why"], "")
        # a line that breaks gives the keys back, and a put that waited for the old page does not land under the new one's Enter
        q = Page(self.term, p.secret, {"id": p.notes[0]["id"]}).until(lambda q: q.notes)
        q.send(b"\x03sleep 3\r")
        time.sleep(0.4)
        q.send({"t": "put", "text": "touch gone"})
        r = Page(self.term, p.secret, {"id": p.notes[0]["id"]}).until(lambda r: r.notes)
        r.send(b"\r")
        time.sleep(3.5)
        r.send(b"touch mine\r")
        r.until(lambda _: made("mine"))
        self.assertFalse(made("gone") or made("later"))

    def test_terminal_ctrl_c_does_not_cut_a_put(self):
        """Ctrl+C pressed again and again while several lines go in: a paste cut in the middle would run the lines after it."""
        self.start({"terminal": True, "terminal_cwd": self.proj})
        open(os.path.join(self.home, ".zshrc"), "w").write("PS1='> '\n")
        p = Page(self.term, self.allowed())
        p.until(lambda p: b"\x1b[?2004h" in p.out)
        p.send(b"true\r")
        for turn in range(6):
            p.send({"t": "put", "text": "\n".join(f"touch ran-{turn}-{i}-" + "x" * 40 for i in range(120))})
            n, end = len([x for x in p.notes if x["t"] == "put"]), time.time() + 20
            while len([x for x in p.notes if x["t"] == "put"]) == n and time.time() < end:
                p.send(b"\x03")
                try:
                    p.until(lambda p: len([x for x in p.notes if x["t"] == "put"]) > n, 0.002)
                except AssertionError:
                    pass
            p.send({"t": "shown"})
            p.send(b"\x03")
            time.sleep(0.4)
        p.send(b"touch end\r")
        p.until(lambda _: os.path.exists(os.path.join(self.proj, "end")))
        self.assertEqual([x for x in os.listdir(self.proj) if x.startswith("ran")], [])

    def test_terminal_put_is_done_when_it_shows(self):
        """A shell that is slow to answer: no Enter gets through before the command is on the screen."""
        code = ("import os,signal,sys,threading,time;sys.path.insert(0,sys.argv[1]);import terminal as t\n"
                "s=t.Shell(sys.argv[2],80,24);s.ws=type('W',(),{'send':lambda *a:0,'end':lambda *a:0})()\n"
                "r=[s.put('echo one',s.ws)];s.type(b'\\r');time.sleep(1);os.kill(s.proc.pid,signal.SIGSTOP);n=len(s.past)\n"
                "h=threading.Thread(target=lambda:r.append(s.put('echo two',s.ws)));h.start();time.sleep(2);r+=[len(s.past)-n,h.is_alive()]\n"
                "os.kill(s.proc.pid,signal.SIGCONT);h.join(5);r+=[b'two' in s.past[n:]];s.close();print(r)")
        out = subprocess.run([sys.executable, "-c", code, SRC, self.proj], capture_output=True, text=True, env=self.env)
        self.assertEqual(out.stdout.strip(), "['', 0, True, '', True]", out.stderr)

    def test_terminal_says_when_only_a_part_got_in(self):
        """A shell that stops reading takes the head of a long put only. Ctrl+C then clears it, and nothing of it runs."""
        code = ("import os,signal,sys,time;sys.path.insert(0,sys.argv[1]);import terminal as t\n"
                "s=t.Shell(sys.argv[2],80,24);s.ws=type('W',(),{'send':lambda *a:0,'end':lambda *a:0})()\n"
                "r=[s.put('echo one',s.ws)];s.type(b'\\r');time.sleep(1);os.kill(s.proc.pid,signal.SIGSTOP)\n"
                "r+=[s.put('touch ran\\n'*1500,s.ws)];s.type(b'\\x03');os.kill(s.proc.pid,signal.SIGCONT);time.sleep(1)\n"
                "s.type(b'\\x03');time.sleep(.5);s.type(b'\\r');time.sleep(.5);n=len(s.past);r+=[s.put('echo t\"\"wo',s.ws)];s.type(b'\\r');time.sleep(1)\n"
                "r+=[b'two' in s.past[n:],os.path.exists(os.path.join(sys.argv[2],'ran'))];s.close();print(r)")
        out = subprocess.run([sys.executable, "-c", code, SRC, self.proj], capture_output=True, text=True, env=self.env)
        self.assertEqual(out.stdout.strip(), "['', 'part', '', True, False]", out.stderr)

    def test_terminal_needs_both_halves_of_its_address(self):
        code = ("import sys;sys.path.insert(0,sys.argv[1]);import terminal as t;made=[]\n"
                "class H(t.House):\n def __init__(self,*a):\n  super().__init__(*a);made.append(self)\n"
                "class S(t.House6):\n def __init__(self,*a):\n  raise OSError('taken')\n"
                "t.House,t.House6=H,S\n"
                "try: t.start(1,'/');print('on')\n"
                "except OSError: print(len(made),[h.socket.fileno() for h in made])")
        out = subprocess.run([sys.executable, "-c", code, SRC], capture_output=True, text=True, env=self.env)
        self.assertEqual(out.stdout.strip(), "5 [-1, -1, -1, -1, -1]", out.stderr)

    def test_terminal_puts_only_into_a_shell(self):
        code = ("import os,sys,time;sys.path.insert(0,sys.argv[1]);import terminal as t\n"
                "def go(line,text='y'):\n"
                " s=t.Shell(sys.argv[2],80,24);s.ws=type('W',(),{'send':lambda *a:0,'end':lambda *a:0})();end=time.time()+10\n"
                " while not s.paste and time.time()<end: time.sleep(.05)\n"
                " s.met=True;s.type(line+b'\\r');time.sleep(1.5);r=(s.editing(),s.put(text,s.ws));w=s.put(text,None);s.close();return r+(w,)\n"
                "print([go(x) for x in (b'true',b'exec vim -u NONE',b'read -sk',b'unset zle_bracketed_paste')])")
        out = subprocess.run([sys.executable, "-c", code, SRC, self.proj], capture_output=True, text=True, env=self.env)
        self.assertEqual(out.stdout.strip(), "[(True, '', 'busy'), (True, 'busy', 'busy'), (True, 'busy', 'busy'), (True, 'busy', 'busy')]", out.stderr)

    def test_terminal_old_shell_gets_one_line_only(self):
        # bash 3.2 of macOS has no bracketed paste, whatever is printed on its screen
        code = ("import os,pwd,sys,time;sys.path.insert(0,sys.argv[1]);import terminal as t\n"
                "me=pwd.getpwuid(os.getuid());t.pwd=type('P',(),{'getpwuid':staticmethod(lambda u:type('U',(),{'pw_shell':'/bin/bash','pw_name':me.pw_name,'pw_dir':me.pw_dir}))})\n"
                "s=t.Shell(sys.argv[2],80,24);p=lambda x:s.put(x,None);r=[p('touch one\\ntouch two')]\n"
                "s.type(b\"printf '\\\\033[?2004h'\\r\");time.sleep(1);r+=[s.paste,p('touch one\\ntouch two\\n'),p('touch three')]\n"
                "time.sleep(1);r+=[sorted(os.listdir(sys.argv[2]))];s.type(b'\\r');time.sleep(1);r+=[sorted(os.listdir(sys.argv[2]))];s.close()\n"
                "z=t.keeps_lines;r+=[z('/bin/bash'),z('/bin/zsh'),z('/bin/dash'),z('/usr/bin/python3')];print(r)")
        d = self.mk(os.path.join(self.home, "empty", "x"))
        out = subprocess.run([sys.executable, "-c", code, SRC, os.path.dirname(d)], capture_output=True, text=True, env=self.env)
        self.assertEqual(out.stdout.strip(), "['lines', True, 'lines', '', [], ['three'], False, True, False, False]", out.stderr)

    def test_board_pages_run_only_their_own_scripts(self):
        self.start({})
        for path in ("/", "/index.html", "/graph.html", "/office.html", "/doc.html?f=/f/c.md", "/shots.html?d=../x", "/./shots.html", "//doc.html"):
            r, body = self.ask(path)
            rule = r.getheader("Content-Security-Policy").split("; ")[0].split()
            self.assertEqual((r.status, rule[0]), (200, "script-src"), path)
            self.assertFalse([x for x in rule[1:] if not re.fullmatch(rf"http://127\.0\.0\.1:{self.port}/(3d/)?[\w-]+\.js|'sha256-[\w+/]+='", x)], path)
            for src in re.findall(rb'<script src="([^"]+)"', body):
                self.assertIn(f"http://127.0.0.1:{self.port}/{src.decode()}", rule)
            for text in re.findall(rb"<script>(.*?)</script>", body, re.S):
                self.assertIn("'sha256-" + base64.b64encode(hashlib.sha256(text).digest()).decode() + "'", rule)

    def test_board_pages_live_at_one_address(self):
        """Terminal on or off: the board's pages at 127.0.0.1, every other page at localhost, no other site's frame around the board."""
        self.start({})
        here, there = f"http://127.0.0.1:{self.port}/", f"http://localhost:{self.port}/"
        for path in ("/", "/index.html?x=1", "/doc.html?f=/f/c.md", "/Index.html"):
            r, _ = self.ask(path, host="localhost")
            self.assertEqual((r.status, r.getheader("Location")), (302, here + path[1:]))
            r, _ = self.ask(path)
            self.assertEqual(r.status, 200)
            self.assertIn("frame-ancestors 'self'", r.getheader("Content-Security-Policy"))
        for path in ("/f/a.html", "/f/b.svg", "/f/A.HTML"):
            r, body = self.ask(path)
            self.assertEqual((r.status, r.getheader("Location")), (302, there + path[1:]))
            self.assertNotIn(b"<script>1", body)
            self.assertEqual(self.ask(path, host="localhost")[0].status, 200)

    def test_board_uploaded_page_stays_in_its_box(self):
        self.start({})
        name = "20260101-000000-abcdef01.html"
        open(self.mk(os.path.join(self.board, "uploads", name)), "w").write("<script>1</script>")
        os.symlink(os.path.join(self.board, "uploads"), os.path.join(self.home, "features", "up"))
        for host in ("127.0.0.1", "localhost"):
            for path in ("/uploads/", "/Uploads/", "/UPLOADS/", "/%55ploads/", "/x/../uPloads/", "/f/up/", "/f/UP/"):
                for n in (name, name.upper()):
                    r, body = self.ask(path + n, host=host)
                    csp = " ".join(v for k, v in r.getheaders() if k == "Content-Security-Policy")
                    self.assertTrue(r.status == 404 or r.status == 200 and "sandbox allow-scripts" in csp and "same-origin" not in csp, (host, path, n, r.status, csp))
            self.assertEqual(self.ask("/uploads/" + name, host=host)[0].status, 200)

    def test_board_keeps_its_private_files(self):
        self.start({})
        for n in ("lead.txt", "inbox.jsonl"):
            open(os.path.join(self.board, n), "w").write("private")
        for path in ("/config.json", "/%63onfig.json", "/x/../config.json", "/Config.JSON", "//config.json", "/./lead.txt", "/INBOX.jsonl", "/inbox.jsonl?x", "/server%2epy", "/config.j%C5%BFon", "/board.%C5%BFh", "/lead.t%58t", "/SERVER.PY", "/lead/guard.py", "/board.sh"):
            for host in ("127.0.0.1", "localhost"):
                self.assertEqual(self.ask(path, host=host)[0].status, 404, path)
        self.assertEqual(self.ask("/status.json")[0].status, 200)

    def test_board_takes_words_from_the_board_and_this_account_only(self):
        self.start({"deliver": "hook"})
        me, there, js = f"http://127.0.0.1:{self.port}", f"http://localhost:{self.port}", "application/json"
        json.dump({"items": [{"no": 1, "title": "t", "state": "run"}]}, open(os.path.join(self.board, "status.json"), "w"))
        say = json.dumps({"no": 1, "text": "hello"})
        for path, data in (("/say", say), ("/reply", say), ("/agent", json.dumps({"type": "status", "card": 1, "text": "x"})), ("/move", "{}"), ("/hide", "{}")):
            for heads in ({"Origin": there}, {"Origin": there, "host": "localhost"}, {"host": "localhost"}, {"Origin": "null"}, {"Origin": "https://evil.example"}):
                self.assertEqual(self.ask(path, data=data, Content_Type=js, **heads)[0].status, 403, (path, heads))
        self.assertNotIn("hello", open(os.path.join(self.board, "feed.json")).read() if os.path.exists(os.path.join(self.board, "feed.json")) else "")
        self.assertEqual(self.ask("/opened", data='{"hrefs":["/f/a.html"]}', host="localhost", Origin=there, Content_Type=js)[0].status, 200)
        # the board page, and what has no page: board.sh, reply.sh, the hook that mirrors the lead's words
        self.assertEqual(self.ask("/say", data=say, Origin=me, Content_Type=js)[0].status, 204)
        self.assertIn("hello", open(os.path.join(self.board, "inbox.jsonl")).read())
        run = lambda *a, **k: subprocess.run(a, capture_output=True, text=True, env=self.env, cwd=self.proj, **k)
        out = run("bash", os.path.join(self.board, "board.sh"), "status", "1", "[검사] from board.sh")
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(run("bash", os.path.join(self.board, "reply.sh"), "1", "from reply.sh").stdout.strip(), "204")
        talk = os.path.join(self.home, "talk.jsonl")
        open(talk, "w").write("".join(json.dumps({"type": w, "uuid": w, "message": {"content": [{"type": "text", "text": t}]}}) + "\n" for w, t in (("user", "[현황판] 1번: hello"), ("assistant", "from the hook"))))
        self.hook("Stop", name="mirror-hook.py", transcript_path=talk)
        feed = open(os.path.join(self.board, "feed.json")).read()
        for words in ("from board.sh", "from reply.sh", "from the hook"):
            self.assertIn(words, feed)
        # a word the board sent again (「1번 (다시 보냄): …」): the answer still goes to card 1, not to the room of all
        open(talk, "w").write("".join(json.dumps({"type": w, "uuid": w + "2", "message": {"content": [{"type": "text", "text": t}]}}) + "\n" for w, t in (("user", "[현황판] 1번 (다시 보냄): hello"), ("assistant", "after the resend"))))
        self.hook("Stop", name="mirror-hook.py", transcript_path=talk)
        self.assertIn("after the resend", json.dumps(json.load(open(os.path.join(self.board, "feed.json"))).get("1"), ensure_ascii=False))
        # the lead in an Orca window: the words go through the orca command
        self.start_again({"agents": "orca", "orca": os.path.join(self.dir, "bin", "orca"), "lead": "orca_session_id:lead-1111"})
        json.dump({"items": [{"no": 1, "title": "t", "state": "run"}]}, open(os.path.join(self.board, "status.json"), "w"))
        self.assertEqual(self.ask("/say", data=json.dumps({"no": 1, "text": "to orca"}), Origin=me, Content_Type=js)[0].status, 204)
        sent = open(os.path.join(self.fake, "sent")).read()
        self.assertTrue("to orca" in sent and "orca_session_id:lead-1111" in sent, sent)

    def test_board_refuses_what_is_not_this_accounts(self):
        """Another account's connection is one lsof does not show: tried by asking for another account's processes."""
        code = ("import os,socket,sys;sys.path.insert(0,sys.argv[1]);import terminal as t\n"
                "l=socket.create_server(('127.0.0.1',0));p=l.getsockname()[1];c=socket.create_connection(('127.0.0.1',p));a=l.accept()[1];r=[t.caller(a,p)==os.getpid()]\n"
                "os.getuid=lambda:1;r+=[t.caller(a,p),t.permit(a,p)];c.close();print(r)")
        out = subprocess.run([sys.executable, "-c", code, SRC], capture_output=True, text=True, env=self.env)
        self.assertEqual(out.stdout.strip(), "[True, 0, False]", out.stderr)
        # and the board says no then
        open(os.path.join(self.board, "terminal.py"), "a").write("\n\ndef caller(client, port):\n    return 0\n")
        self.start({})
        for path in ("/say", "/reply", "/opened"):
            self.assertEqual(self.ask(path, data='{"text":"x","hrefs":[]}', Content_Type="application/json")[0].status, 403)

    def helper(self, sid, hid, rows, ago=0, **meta):
        """A helper's record under a session's transcript; rows: assistant blocks, a str for words to it, or whole rows."""
        d = self.mk(os.path.join(self.home, ".claude/projects", sid, "subagents", hid + ".jsonl"))
        at = lambda n: time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(time.time() - ago - 600 + n * 60))
        out = []
        for n, r in enumerate(rows):
            if isinstance(r, str):
                r = {"type": "user", "message": {"content": r}}
            elif isinstance(r, tuple):
                r = {"type": "assistant", "message": {"model": "claude-opus-5-6", "stop_reason": "tool_use", "content": [{"type": "tool_use", "id": f"t{n}", "name": r[0], "input": r[1]}]}}
            out.append(json.dumps(dict({"uuid": f"u{n}", "timestamp": at(n)}, **r), ensure_ascii=False, separators=(",", ":")))
        open(d, "a").write("\n".join(out) + "\n")
        os.utime(d, (time.time() - ago,) * 2)
        json.dump(dict({"agentType": "x", "description": "권한 검토"}, **meta), open(d[:-6] + ".meta.json", "w"))
        return d

    RESULT = {"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "t", "content": "비밀 결과"}]}}
    ANSWER = {"type": "assistant", "message": {"model": "claude-opus-5-6", "stop_reason": "end_turn", "content": [{"type": "text", "text": "비밀 답"}]}}
    CUT = {"type": "user", "message": {"content": [{"type": "text", "text": "[Request interrupted by user]"}]}}

    def test_board_helpers_say_what_they_do_and_no_more(self):
        lead = "-lead/lead1"
        self.helper(lead, "agent-run", ["비밀 지시", ("Bash", {"command": "비밀 명령", "description": "서버 규칙 찾기"}), self.RESULT,
                                        ("Edit", {"file_path": "/비밀자리/a.py", "new_string": "비밀 내용"}), self.RESULT,
                                        ("Grep", {"pattern": "비밀 검색"}), ("Bash", {"command": "비밀 명령", "description": "Hidden words"})])
        self.helper(lead, "agent-done", ["비밀 지시", ("Read", {"file_path": "/비밀자리/b.md"}), self.RESULT, self.ANSWER], ago=30, description="Only English")
        self.helper(lead, "agent-cut", ["비밀 지시", ("Read", {"file_path": "/비밀자리/b.md"}), self.CUT], ago=20)
        self.helper(lead, "agent-quiet", ["비밀 지시", ("Read", {"file_path": "/비밀자리/b.md"})], ago=700)
        self.helper(lead, "agent-old", ["비밀 지시", self.ANSWER], ago=4000)
        log = os.path.join(self.home, ".claude/projects", lead + ".jsonl")
        open(log, "w").write(json.dumps({"type": "user", "message": {"content": "일"}}) + "\n")
        self.start({"lead_log": os.path.dirname(log)})
        raw = self.ask("/lead-live")[1].decode()
        hs = {h["id"]: h for h in json.loads(raw)["subagents"]}
        self.assertEqual({k: h["state"] for k, h in hs.items()}, {"agent-run": "run", "agent-done": "done", "agent-cut": "stopped", "agent-quiet": "stopped"})
        self.assertEqual((hs["agent-run"]["desc"], hs["agent-run"]["now"], hs["agent-done"]["desc"], hs["agent-done"]["now"]), ("권한 검토", "파일 고침 · a.py", "", ""))
        self.assertEqual(hs["agent-done"]["sec"], 180)
        self.assertTrue(hs["agent-run"]["on"])
        page = self.ask("/helper-log?of=lead&id=agent-run")[1].decode()
        self.assertEqual([(x["t"], x["x"]) for x in json.loads(page)["items"]], [("cmd", "서버 규칙 찾기"), ("edit", "a.py"), ("find", ""), ("cmd", "")])
        for text in (raw, page):
            for word in ("비밀", "Hidden", "English"):
                self.assertNotIn(word, json.dumps(json.loads(text), ensure_ascii=False))
        # words added later are read on, and a helper called again runs again
        self.helper(lead, "agent-done", ["더 해", ("Bash", {"command": "x", "description": "다시 보기"})])
        again = json.loads(self.ask("/helper-log?of=lead&id=agent-done")[1])
        self.assertEqual((again["state"], again["now"], len(again["items"])), ("run", "다시 보기", 2))

    def test_board_helper_log_opens_only_its_helpers(self):
        pic = os.path.join(self.home, "p.png")
        open(pic, "wb").write(b"\x89PNG\r\n\x1a\n" + b"0" * 20)
        self.helper("-lead/lead1", "agent-a", ["일", ("Read", {"file_path": pic}), ("Read", {"file_path": "/etc/hosts"})])
        self.helper("-other/else1", "agent-b", ["일", ("Read", {"file_path": pic})])
        log = os.path.join(self.home, ".claude/projects/-lead/lead1.jsonl")
        open(log, "w").write("{}\n")
        self.start({"lead_log": os.path.dirname(log)})
        items = json.loads(self.ask("/helper-log?of=lead&id=agent-a")[1])["items"]
        self.assertNotIn("p", items[0])
        self.assertEqual(self.ask("/helper-log/img?of=lead&id=agent-a&i=" + urllib.parse.quote(items[0]["id"]))[0].status, 200)
        self.assertEqual(self.ask("/helper-log/img?of=lead&id=agent-a&i=" + urllib.parse.quote(items[1]["id"]))[0].status, 404)
        for q in ("of=lead&id=agent-b", "of=lead&id=../../../-other/else1/subagents/agent-b", "of=lead&id=agent-..%2Fagent-b", "of=nobody&id=agent-a", "of=&id=agent-a", ""):
            self.assertFalse(json.loads(self.ask("/helper-log?" + q)[1])["ok"], q)

    def second(self):
        """Another server for the same port and folder: (its exit code, what macOS was asked to show)."""
        fp = os.path.join(self.dir, "bin", "osascript")
        open(fp, "w").write(f'#!/bin/sh\necho "$@" >> "{self.home}/told"\n')
        r = subprocess.run([sys.executable, os.path.join(self.board, "server.py")], cwd=self.board, env=dict(self.env, TMPDIR=self.fake), capture_output=True, timeout=30)
        told = os.path.join(self.home, "told")
        return r.returncode, open(told).read().count("현황판을 열지 마세요") if os.path.exists(told) else 0

    def test_board_second_server_touches_nothing(self):
        self.start({"terminal": True})
        live = os.path.join(self.board, "live.json")
        time.sleep(1)
        self.assertEqual(self.second(), (1, 0))  # the first one is this account's own: no alarm
        self.assertEqual(json.load(open(live))["terminal"], self.term)
        self.assertEqual(self.door()[0].status, 200)
        self.assertIn(" terminal on\n", open(os.path.join(self.board, "server.log")).read())
        # the port in another account's hands (lsof shows nothing): the person is told, once
        open(os.path.join(self.board, "terminal.py"), "a").write("\n\ndef listener(port):\n    return False\n")
        self.assertEqual(self.second(), (1, 1))
        self.assertEqual(self.second(), (1, 1))
        # only localhost's other half taken
        self.srv.terminate()
        self.srv.wait()
        with socket.create_server(("::1", self.port), family=socket.AF_INET6):
            self.assertEqual(self.second()[0], 1)

    def test_board_tells_when_half_of_localhost_is_taken(self):
        # another account cannot be had here, so [::1] only refuses as if one held it; what lsof sees is real
        self.start({})
        self.srv.terminate()
        self.srv.wait()
        open(os.path.join(self.board, "terminal.py"), "a").write(
            "\n\nimport errno, socketserver\nBIND = socketserver.TCPServer.server_bind\n\n\ndef bind(self):\n    if self.address_family == socket.AF_INET6:\n"
            "        raise OSError(errno.EADDRINUSE, 'taken')\n    BIND(self)\n\n\nsocketserver.TCPServer.server_bind = bind\n")
        self.assertEqual(self.second(), (1, 1))

    def test_board_holds_localhost_whole(self):
        self.start({})
        c = http.client.HTTPConnection("::1", self.port, timeout=10)
        for path, want in (("/f/a.html", 200), ("/", 302)):
            c.request("GET", path, None, {"Host": f"localhost:{self.port}"})
            r = c.getresponse()
            self.assertEqual((r.status, r.read() and 1 or 0), (want, 1 if want == 200 else 0))
        c.request("POST", "/opened", '{"hrefs":[]}', {"Host": f"localhost:{self.port}", "Origin": f"http://localhost:{self.port}", "Content-Type": "application/json"})
        self.assertEqual(c.getresponse().status, 200)

    def test_board_ends_a_worker_left_in_the_browser(self):
        self.start({})
        for host in ("127.0.0.1", "localhost"):
            for path in ("/sw.js", "/", "/f/a.html"):
                r, body = self.ask(path, host=host, Service_Worker="script")
                self.assertEqual((r.status, r.getheader("Content-Type"), r.getheader("Service-Worker-Allowed"), b"unregister()" in body), (200, "text/javascript", "/", True))
        self.assertEqual(self.ask("/sw.js")[0].status, 404)

    def test_board_links_are_web_or_file(self):
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not node:
            self.skipTest("node 없음")
        code = ("global.window=global;global.location={href:'http://127.0.0.1:1/',origin:'http://127.0.0.1:1'};global.document={addEventListener(){},querySelectorAll(){return []},hidden:true};"
                "const K=require('vm').runInThisContext(require('fs').readFileSync(process.argv[1],'utf8')+';BoardKinds');setTimeout(()=>process.exit(),50);"
                "const it={no:'7<img src=x>',pr:['1\"><b>']};K.settle([it],{});console.log(JSON.stringify([JSON.parse(process.argv[2]).map(K.link),it.no,it.pr]))")
        bad = ["javascript:alert(1)", " JaVa\tscript:alert(1)", "\x01javascript:1", "data:text/html,x", "blob:http://127.0.0.1:1/x", "vbscript:x", "file://host/x"]
        good = {"https://a.example/x": "https://a.example/x", "/f/a b.html": "/f/a b.html", "doc.html?f=/f/c.md": "doc.html?f=/f/c.md", "#x": "#x",
                "file:///Users/a/b.html": "/file/Users/a/b.html", "/Users/a/b c.md": "/file/Users/a/b%20c.md"}
        out = subprocess.run([node, "-e", code, os.path.join(SRC, "kinds.js"), json.dumps(bad + list(good))], capture_output=True, text=True)
        self.assertEqual(json.loads(out.stdout or "null"), [["about:blank"] * len(bad) + list(good.values()), "7img src=x", ["1b"]], out.stderr)

    def test_office_name_tag_words(self):
        """kinds.js shortName and stageWord, the words of the office name tags (card 209): a card's own name, else its title cut
        at 「:」 or 「 · 」 and to whole words; the step in who-acts-next words, a worker that ended (팀장 확인) apart from 검사."""
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not node:
            self.skipTest("node 없음")
        code = ("global.window=global;global.location={href:'http://127.0.0.1:1/',origin:'http://127.0.0.1:1'};global.document={addEventListener(){},querySelectorAll(){return []},hidden:true};"
                "const K=require('vm').runInThisContext(require('fs').readFileSync(process.argv[1],'utf8')+';BoardKinds');setTimeout(()=>process.exit(),50);"
                "const a=JSON.parse(process.argv[2]);console.log(JSON.stringify([a.names.map(K.shortName),a.desks.map(d=>K.stageWord(d))]))")
        names = [{"title": "회원 목록: 위는 상태만, 바꾸기는 아래 탭에서"}, {"title": "주문서 수정 · 회원 설정 써 보기 점검"},
                 {"title": "주문서 저장: 되돌리기 없애기(서버)"}, {"title": "현황판 채팅창 고치기"}, {"title": "견적서만들기와승인올리기화면 고치기"},
                 {"title": "아무 제목", "name": "단계 보기"}, {"title": "x", "name": "회원 목록 탭에서 바꾸기와 저장까지 한 번에"}]
        desks = [{"kind": "work", "step": "고치기", "it": {"state": "run"}},
                 {"kind": "rest", "step": "검사", "it": {"state": "ready"}},
                 {"kind": "hand", "step": "허락", "it": {"state": "wait"}},
                 {"kind": "hand", "step": "기다림", "it": {"state": "wait"}},
                 {"kind": "rest", "step": "기다림", "held": True, "it": {"state": "user"}},
                 {"kind": "work", "step": "검사", "bad": True, "it": {"state": "run"}},
                 {"kind": "rest", "step": "합침", "calm": True, "it": {"state": "run"}},
                 {"kind": "rest", "step": "끝남", "over": True, "it": {"state": "done"}},
                 {"kind": "empty", "step": "", "it": {"state": "todo"}},
                 {"kind": "rest", "step": "검사", "it": {"state": "run"}},
                 {"kind": "empty", "step": "접수", "it": {"state": "wait", "decide": "시작할까요?"}}]  # nobody at it yet: still the person's turn
        out = subprocess.run([node, "-e", code, os.path.join(SRC, "kinds.js"), json.dumps({"names": names, "desks": desks})], capture_output=True, text=True)
        self.assertEqual(json.loads(out.stdout or "null"), [
            ["회원 목록", "주문서 수정", "주문서 저장", "현황판 채팅창", "견적서만들기와승…", "단계 보기", "회원 목록 탭에서"],
            [["고치기", "work"], ["팀장 확인", "ready"], ["정할 것", "mine"], ["정할 것", "mine"], ["직접 할 일", "mine"], ["검사 실패", "bad"],
             ["합침", "done"], ["끝남", "done"], ["시작 전", "idle"], ["검사", "idle"], ["정할 것", "mine"]]], out.stderr)

    # what the 3D office shows of the cards, counted in the page: every name card's number, the rows of the 「외 N명」 and
    # 「시작 전」 lists, the desks with two people on them, the cards whose office step is not the board's (BoardKinds.where)
    CENSUS = r"""(function(){var I=Office3DIn,P=I.P,tags=[],at={},two=[],bad=[],txt="";
  Object.keys(P).forEach(function(id){var q=P[id];if(id==="lead"||id==="boss"||q.gone)return;var b=q.tag.querySelector(".n b"),m=b&&/^(\d+)\s/.exec(b.textContent);if(m)tags.push(+m[1]);
    if(q.spot){var k=q.spot.name+"@"+q.spot.p.join();if(at[k])two.push(q.spot.name);at[k]=id}});  // a sofa has several places under one name
  function rows(btn){if(!btn)return [];btn.click();var p=document.querySelector(".o3l"),r=p.hidden?[]:[].map.call(p.querySelectorAll("[data-open3]"),function(x){return +x.dataset.open3});txt+=p.textContent;btn.click();return r}
  var more=rows(document.querySelector('.t3[data-id="moreDesk"]')).concat(rows(document.querySelector('.t3[data-id="moreSofa"]'))),todo=rows(document.querySelector('.o3f [data-pop="todo"]'));
  BoardOffice.desks().forEach(function(d){if(d.it&&d.it.state!=="todo"&&d.step!==BoardKinds.where(d.it).step)bad.push(d.no)});
  return JSON.stringify({tags:tags.sort(function(a,b){return a-b}),more:more,todo:todo,two:two,step:bad,undef:/undefined/.test(txt+I.TAGS.textContent)})})()"""

    def office_cards(self, n, members, unowned=True, base=300, team="팀원"):
        """n open cards: members take two or three each (one asking, one at work, one ended), then cards nobody holds
        (one at work, one waiting for the person's decision), one not started, one answered and waiting for the lead."""
        items, who = [], [f"{team} {chr(0xAC00 + i * 588)}" for i in range(members)]
        kinds = [dict(state="run", phase="고치기"), dict(state="wait", phase="검사", decide="어느 안으로 할까요? 안 A / 안 B"), dict(state="ready", phase="검사")]
        extra = ([dict(state="run", phase="조사"), dict(state="wait", decide="시작할까요?")] if unowned else []) + [dict(state="todo")]
        for i in range(n):
            no = base + i
            if i < n - len(extra) - 1:
                items.append(dict(no=no, title=f"데모 일 {i}", who=who[i % members], since=f"2026-12-31T0{i % 10}:00", **kinds[(i // members) % 3]))
            elif i < n - 1:
                items.append(dict(no=no, title=f"데모 일 {i}", since="2026-12-31T09:00", **extra[i - (n - len(extra) - 1)]))
            else:  # answered: the board's step stays at 검사 until the lead moves it (review 209 #4)
                items.append(dict(no=no, title=f"데모 일 {i}", who=who[0], state="wait", phase="검사", asks=[{"id": "a", "q": "답한 질문?"}], since="2026-12-31T09:00"))
        if n == 1:
            items = [dict(no=base, title="데모 일 0", who=who[0], state="run", phase="고치기", since="2026-12-31T09:00")]
        json.dump({"items": items}, open(os.path.join(self.board, "status.json"), "w"), ensure_ascii=False)
        json.dump({str(items[-1]["no"]): [{"id": "s1", "at": "2026-12-31T09:30:00", "dir": "사용자 → 팀장", "decide": "답한 질문?", "ask": "a", "subject": "A"}]}, open(os.path.join(self.board, "feed.json"), "w"))
        return sorted(it["no"] for it in items), who

    def test_office_3d_every_open_card_once(self):
        """Review 209 #1 · #2 · #3 · #4 in a real page (agent-browser): every open card is on the 3D office once, as a name card
        at a desk or sofa, a row of the 「외 N명」 list, or (not started) of 「시작 전」; one desk holds one; the step is the
        board's own. With 1 · 15 · 25 cards, a worker holding several, cards nobody holds, the branch boxes on, and the
        worker of a card desk away on an errand."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        self.start({})
        sess = f"wb3d-{self.port}"
        run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
        js = lambda code: json.loads(json.loads(run("eval", code) or "null") or "null")
        self.addCleanup(run, "close")
        run("set", "viewport", "1440", "900")
        page = f"http://127.0.0.1:{self.port}/office.html"
        self.office_cards(1, 1)
        run("open", page)
        run("eval", "localStorage.setItem('officeDim','3d');1")
        run("open", page)
        def seen(nos, what, n=40):
            last = None
            for _ in range(n):
                time.sleep(0.5)
                if not js("JSON.stringify(!!(window.Office3DIn&&Office3DIn.on()&&Office3DIn.folk().length))"):
                    continue
                last = js(self.CENSUS)
                if sorted(last["tags"] + last["more"] + last["todo"]) == nos and not last["two"]:
                    break
            self.assertIsNotNone(last, what + ": 3D 가 안 열림")
            self.assertEqual((sorted(last["tags"] + last["more"] + last["todo"]), last["two"], last["step"], last["undef"]), (nos, [], [], False), what + " " + json.dumps(last, ensure_ascii=False))
            return last
        seen(self.office_cards(1, 1)[0], "카드 한 장")
        for n, m in ((15, 5), (25, 8)):
            nos, who = self.office_cards(n, m)
            run("eval", "boardLoad();1")
            got = seen(nos, f"카드 {n}장")
            if n == 25:
                self.assertTrue(got["more"], "책상보다 많은데 외 N명 목록이 비어 있음")
        # the branch boxes on (live.json "git") as the page opens, everyone sat down at once: a worker's desk stands in the box
        # of where its work goes, its other cards beside it
        nos, who = self.office_cards(15, 5, base=400, team="새 팀원")
        git = {"desks": {who[0]: {"folder": who[0], "branch": "task/a", "dest": "develop"}, who[1]: {"folder": who[1], "branch": "task/b", "base": "feature/x"}, who[2]: {"folder": who[2], "branch": "task/c", "base": "feature/x"}}}
        init = os.path.join(self.dir, "git.js")
        open(init, "w").write("localStorage.setItem('officeDim','3d');(function(){var f=window.fetch,G=" + json.dumps(git, ensure_ascii=False) + ";window.fetch=function(u){return f.apply(this,arguments).then(function(r){return /^live\\.json/.test(String(u))?r.clone().json().then(function(j){j.git=G;return new Response(JSON.stringify(j))}):r})}})();")
        run("close")
        sess += "g"
        subprocess.run([ab, "--session", sess, "--init-script", init, "set", "viewport", "1440", "900"], capture_output=True, timeout=60)
        run("open", page)
        for _ in range(20):
            if js("JSON.stringify(!!(window.BoardOffice&&BoardOffice.live().git))"):
                break
            time.sleep(0.5)
        self.assertTrue(js("JSON.stringify(!!(window.Branch3D&&Branch3D.on()))"), "가지 상자가 안 켜짐")
        seen(nos, "가지 상자 켜짐")
        # the worker of a card desk out on an errand: its other card stays where it is
        card = js("JSON.stringify(Object.keys(Office3DIn.P).filter(function(k){return /^c:/.test(k)&&Office3DIn.P[k].spot}).map(function(k){var q=Office3DIn.P[k];return [k,q.spot.name,q.info.owner]})[0]||null)")
        self.assertIsNotNone(card, "다른 카드 책상이 없음")
        moved = js("(function(){var I=Office3DIn,o=I.P[" + json.dumps(card[2]) + "];if(o.spot&&o.spot.who===o.id)o.spot.who=o.id;o.busy=true;o.spot=null;I.settle();var q=I.P[" + json.dumps(card[0]) + "];return JSON.stringify(q&&q.spot&&q.spot.name)})()")
        self.assertEqual(moved, card[1], "주인이 걷는 동안 카드 자리가 바뀜")
        # rooms: a worker's cards go to the igloo of its worktree, so inside the lead's igloo the village shows them not;
        # one office (config "village": false) puts every card in the lead's igloo, the 2D and the 3D view both
        nos, who = self.office_cards(15, 5, base=500, team="방 팀원")
        rooms = [{"id": "L", "top": "L", "lead": True, "name": "division", "folder": "division", "sessions": []},
                 {"id": "X", "top": "X", "name": who[0], "folder": who[0], "sessions": []},
                 {"id": "Y", "top": "Y", "name": "관리 방", "folder": "y", "sessions": [{"id": "m1", "who": "manager", "state": "working", "title": "관리"}]}]
        mine = sorted(it["no"] for it in json.load(open(os.path.join(self.board, "status.json")))["items"] if it.get("who") == who[0])
        for village in (True, False):
            init = os.path.join(self.dir, f"rooms-{village}.js")
            open(init, "w").write("localStorage.setItem('officeDim','3d');localStorage.setItem('office.igloo','lead');(function(){var f=window.fetch,R=" + json.dumps(rooms, ensure_ascii=False) + ",V=" + json.dumps(village) + ";window.fetch=function(u){return f.apply(this,arguments).then(function(r){return /^live\\.json/.test(String(u))?r.clone().json().then(function(j){j.rooms=R;j.village=V;return new Response(JSON.stringify(j))}):r})}})();")
            run("close")
            sess += "r"
            subprocess.run([ab, "--session", sess, "--init-script", init, "set", "viewport", "1440", "900"], capture_output=True, timeout=60)
            run("open", page)
            for _ in range(20):
                if js("JSON.stringify(!!(window.BoardOffice&&BoardOffice.live().rooms&&BoardOffice.live().rooms.length))"):
                    break
                time.sleep(0.5)
            if village:
                seen(sorted(set(nos) - set(mine)), "마을: 팀장 이글루 안")
                self.assertTrue(js("JSON.stringify(document.getElementById('todo').hidden)"), "마을인데 「확인할 것」 판이 보임")
            else:
                seen(nos, "한 사무실(방 있음)")
                # another worktree's 관리 세션 at work: its room is open in the one office, not 빈방 (review 218)
                self.assertTrue(js("JSON.stringify(BoardOffice.igRooms().some(function(r){return r.id==='Y'}))"), "관리 세션이 일하는 방이 빈방으로 보임")
                self.assertFalse(js("JSON.stringify(document.getElementById('todo').hidden)"), "한 사무실인데 「확인할 것」 판이 없음")

    def test_office_3d_stage_follows_config(self):
        """Config "stage": false leaves the 3D room's dancer and the island's moving lights out, their pictures not
        even fetched, from the first drawing on; without it both are there as before."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        look = ("JSON.stringify(window.Office3DIn&&Office3DIn.on()&&Office3DIn.time()?{got:performance.getEntriesByType('resource').map(function(r){return r.name})"
                ".filter(function(n){return /\\/(star|isle)-/.test(n)}).map(function(n){return n.split('/').pop().split('-')[0]}),"
                "drawn:[].map.call(document.querySelectorAll('.o3st,.o3lt'),function(x){return x.className.split(' ')[0]})}:null)")
        for on, want in (({"stage": False}, []), ({}, ["isle", "star"])):
            self.start_again(on) if getattr(self, "srv", None) else self.start(on)
            sess = f"wbst-{self.port}-{len(want)}"
            run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
            self.addCleanup(run, "close")
            run("set", "viewport", "1440", "900")
            page = f"http://127.0.0.1:{self.port}/office.html"
            run("open", page)
            run("eval", "localStorage.setItem('officeDim','3d');1")
            run("open", page)
            seen = None
            for _ in range(30):
                time.sleep(0.5)
                seen = json.loads(json.loads(run("eval", look) or "null") or "null")
                if seen and (sorted(set(seen["got"])) == want if want else True) and (len(seen["drawn"]) == 2 if want else True):
                    break
            if not want:
                time.sleep(2)  # the room is up: give a dancer or the lights time to show if they were going to
                seen = json.loads(json.loads(run("eval", look) or "null") or "null")
            self.assertIsNotNone(seen, "3D 가 안 열림")
            self.assertEqual((sorted(set(seen["got"])), sorted(seen["drawn"])), (want, ["o3lt", "o3st"] if want else []), json.dumps(on))
            run("close")

    def test_board_asks_only_under_their_heading(self):
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not node:
            self.skipTest("node 없음")
        q = "\n1. 가로로 둘까요? 추천: 네.\n2. 색은 무엇으로 할까요?\n"
        yes = ["정할 것", "**정할 것**", "## 정할 것", "정할 것:", "**정할 것:**", "**정할 것**:", "정할 것 2개", "**정할 것 (3/4)**", "**정할 것** (나머지는 이어서)", "**아침에 정할 것**"]
        no = ["2. 정할 것을 찾아 읽고 고르기", "정할 것을 찾아 읽고 고르기", "정할 것 1/4는 정했습니다.", "이번에는 정할 것이 없습니다.", "- 정할 것 찾기", "팀장이 정할 것", "```\n정할 것\n```"]
        # a plan whose second line only starts with the words
        plan = "새 화면을 살펴봅니다. 보는 것은 넷입니다.\n\n1. 말이 갔는지 알기\n2. 정할 것을 찾아 읽고 고르기\n3. 바뀐 것만 보기\n4. 짧게 말하기\n"
        bare = "정할 것\n1. 이름은 무엇으로 할까요?\n2. 색은? 추천 없음\n"
        texts = ["앞말\n\n" + h + "\n" + q for h in yes + no] + [plan, bare, "정할 것\n없습니다."]
        code = ("global.window=global;global.document={addEventListener(){},querySelectorAll(){return []}};const vm=require('vm'),fs=require('fs');"
                "const B=vm.runInThisContext(fs.readFileSync(process.argv[1],'utf8')+';BoardMd');"
                "console.log(JSON.stringify(JSON.parse(process.argv[2]).map(t=>{const a=B.asks(t);return a&&[t.slice(0,a.at),a.items.map(i=>[i.no,i.rec])]})))")
        out = subprocess.run([node, "-e", code, os.path.join(SRC, "md.js"), json.dumps(texts)], capture_output=True, text=True)
        want = [["앞말\n\n", [[1, True], [2, False]]]] * len(yes) + [None] * len(no) + [None, ["", [[1, False], [2, False]]], None]
        self.assertEqual(json.loads(out.stdout or "null"), want, out.stderr)
        # the lead's own check reads the heading the same way
        line = lambda f, a, b: open(os.path.join(SRC, f), encoding="utf-8").read().split(a)[1].split(b)[0]
        self.assertEqual(line("md.js", "var ASKH=/", "/m;"), line("lead/guard.py", 'ASKH = re.compile(r"', '", re.M)'))

    # ---------- 정할 것 (card 207) ----------

    def asks_board(self, items):
        self.start({"deliver": "hook"})
        json.dump({"items": items}, open(os.path.join(self.board, "status.json"), "w"))
        me, js = f"http://127.0.0.1:{self.port}", "application/json"
        return lambda b: self.ask("/say", data=json.dumps(b, ensure_ascii=False).encode(), Origin=me, Content_Type=js)[0].status

    def to_lead(self):
        p = os.path.join(self.board, "inbox.jsonl")
        return "\n".join(json.dumps(json.loads(l), ensure_ascii=False) for l in open(p) if l.strip()) if os.path.exists(p) else ""

    def settled(self, nos):
        """kinds.js settle over the board's own files: per card [open question ids, answered ids, the count every page shows]."""
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not node:
            self.skipTest("node 없음")
        if not os.path.exists(os.path.join(self.board, "feed.json")):
            json.dump({}, open(os.path.join(self.board, "feed.json"), "w"))
        code = ("global.window=global;global.location={href:'http://127.0.0.1:1/',origin:'http://127.0.0.1:1'};global.document={addEventListener(){},querySelectorAll(){return []},hidden:true};"
                "const fs=require('fs'),K=require('vm').runInThisContext(fs.readFileSync(process.argv[1],'utf8')+';BoardKinds');setTimeout(()=>process.exit(),50);"
                "const st=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),fd=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));K.settle(st.items,fd);"
                "console.log(JSON.stringify(JSON.parse(process.argv[4]).map(n=>{const it=st.items.find(x=>x.no===n);return [it.asks.map(q=>q.id),(it.done||[]).map(d=>d.id),K.askCount(it)]})))")
        out = subprocess.run([node, "-e", code, os.path.join(SRC, "kinds.js"), os.path.join(self.board, "status.json"), os.path.join(self.board, "feed.json"), json.dumps(nos)], capture_output=True, text=True)
        return json.loads(out.stdout or "null")

    def test_board_answer_puts_away_only_its_question(self):
        say = self.asks_board([
            {"no": 1, "title": "t", "state": "wait", "asks": [
                {"id": "a", "q": "색은 무엇으로 할까요?", "options": [{"v": "A", "label": "빨강"}, {"v": "B", "label": "파랑"}]},
                {"id": "b", "q": "이름은 무엇으로 할까요?", "options": [{"v": "1", "label": "짧게"}, {"v": "2", "label": "길게"}]},
                {"q": "글씨는 크게 할까요? 추천: 네"}]},
            {"no": 2, "title": "옛 카드", "state": "wait", "decide": "배포 순서: 안 빠르게(오늘) / 안 묶어서(내일)? 추천: 묶어서"}])
        self.assertEqual(self.settled([1, 2]), [[["a", "b", "q3"], [], 3], [[""], [], 1]])
        self.assertEqual(say({"no": 1, "text": "결정 2(길게)", "act": "2", "answer": True, "to": "lead", "pick": {"v": "2", "label": "길게"}, "ask": "b", "cid": "c1"}), 204)
        self.assertEqual(say({"no": 1, "text": "", "act": "보류", "to": "lead", "ask": "a", "cid": "c2"}), 204)
        self.assertEqual(say({"no": 1, "text": "크게 하되 제목만", "answer": True, "to": "lead", "ask": "q3", "cid": "c3"}), 204)
        self.assertEqual(say({"no": 2, "text": "결정 묶어서(내일)", "act": "묶어서", "answer": True, "to": "lead", "pick": {"v": "묶어서", "label": "내일"}, "cid": "c4"}), 204)
        # one answer settles its own question: 보류 keeps 「a」 open, the old card's one question is answered
        self.assertEqual(self.settled([1, 2]), [[["a"], ["b", "q3"], 1], [[], [""], 0]])
        lead = self.to_lead()  # every answer went to the lead with the question it answers, and the rule to confirm deploys there
        for w in ("정할 것: 이름은 무엇으로 할까요?", "고름: 2", "정할 것: 색은 무엇으로 할까요?", "단추: 보류", "정할 것: 글씨는 크게 할까요? 추천: 네", "말: 크게 하되 제목만", "고름: 묶어서"):
            self.assertIn(w, lead)
        self.assertEqual(lead.count("스테이징 · 운영 배포"), 4, lead)
        feed = json.load(open(os.path.join(self.board, "feed.json")))
        self.assertEqual([(x.get("ask"), x.get("decide", x.get("about"))) for x in feed["1"]], [("b", "이름은 무엇으로 할까요?"), (None, "색은 무엇으로 할까요?"), (None, "글씨는 크게 할까요? 추천: 네")])  # q3 is made from the order: the words name it

    def test_board_tells_the_lead_of_questions_not_on_a_card(self):
        self.asks_board([{"no": 1, "title": "t", "state": "run"},
                         {"no": 2, "title": "u", "state": "wait", "asks": [{"id": "a", "q": "가로로 둘까요?"}, {"id": "b", "q": "색은?"}]}])
        talk = os.path.join(self.home, "talk.jsonl")
        def stop(no, answer, **more):
            open(talk, "w").write("".join(json.dumps({"type": w, "uuid": w + str(no), "message": {"content": [{"type": "text", "text": t}]}}, ensure_ascii=False) + "\n"
                                          for w, t in (("user", f"[현황판] {no}번: 어때?"), ("assistant", answer))))
            out = self.hook("Stop", name="mirror-hook.py", transcript_path=talk, **more)
            return json.loads(out) if out.strip() else None
        asked = "시안이 나왔습니다.\n\n**정할 것**\n1. 가로로 둘까요? 추천: 네\n2. 색은?\n"
        got = stop(1, asked)
        self.assertEqual(got["decision"], "block")
        self.assertIn("「정할 것」 2개", got["reason"])
        self.assertIsNone(stop(1, asked, stop_hook_active=True))  # the turn the hook itself kept open ends
        self.assertIsNone(stop(2, asked))  # the card holds both
        self.assertIsNone(stop(1, "보는 것은 넷입니다.\n\n1. 말이 갔는지 알기\n2. 정할 것을 찾아 읽고 고르기\n"))  # a plan, not questions
        self.assertIsNone(stop(1, "정할 것\n\n```\n1. 상자 속\n```\n"))
        self.assertIn("시안이 나왔습니다.", open(os.path.join(self.board, "feed.json")).read())  # the answer still reaches the board
        line = lambda f, a, b: open(os.path.join(SRC, f), encoding="utf-8").read().split(a)[1].split(b)[0]
        self.assertEqual(line("server.py", 'ASK_HEAD = re.compile(r"', '", re.M)'), line("lead/guard.py", 'ASKH = re.compile(r"', '", re.M)'))

    def test_board_answer_for_a_changed_question_is_refused(self):
        """Review 207 #1: an answer names its question's words; a question changed or gone since the press is refused (409),
        and a question without an id of its own is found by its words even when the others before it went."""
        say = self.asks_board([
            {"no": 1, "title": "t", "state": "wait", "asks": [{"q": "가?"}, {"q": "나?"}, {"q": "다?"}]},
            {"no": 2, "title": "옛 카드", "state": "wait", "decide": "배포는 오늘 할까요?"},
            {"no": 3, "title": "u", "state": "wait", "asks": [{"id": "a", "q": "색은?"}]}])
        st = os.path.join(self.board, "status.json")
        cards = json.load(open(st))
        cards["items"][0]["asks"].pop(0)  # 「가?」 went: 「나?」 is now the first question (q1), 「다?」 q2
        cards["items"][1]["decide"] = "배포는 내일 할까요?"
        cards["items"][2]["asks"][0]["q"] = "글씨는?"
        json.dump(cards, open(st, "w"))
        pk = {"v": "A", "label": "가"}
        self.assertEqual(say({"no": 1, "text": "결정 A(가)", "act": "A", "answer": True, "to": "lead", "pick": pk, "ask": "q2", "q": "나?", "cid": "c1"}), 204)
        self.assertEqual(say({"no": 2, "text": "결정 A(가)", "act": "A", "answer": True, "to": "lead", "pick": pk, "ask": "", "q": "배포는 오늘 할까요?", "cid": "c2"}), 409)
        self.assertEqual(say({"no": 3, "text": "결정 A(가)", "act": "A", "answer": True, "to": "lead", "pick": pk, "ask": "a", "q": "색은?", "cid": "c3"}), 409)
        self.assertEqual(say({"no": 3, "text": "빨강으로", "answer": True, "to": "lead", "ask": "a", "q": "색은?", "cid": "c4"}), 409)
        self.assertEqual(say({"no": 3, "text": "", "act": "보류", "to": "lead", "ask": "zz", "q": "없는 질문?", "cid": "c5"}), 409)
        lead = self.to_lead()
        self.assertIn("정할 것: 나?", lead)
        for w in ("다?", "배포는 내일", "글씨는?", "빨강으로", "보류"):
            self.assertNotIn(w, lead)
        feed = json.load(open(os.path.join(self.board, "feed.json")))
        self.assertEqual([(x.get("cid"), x.get("decide")) for k in sorted(feed) for x in feed[k]], [("c1", "나?")])
        self.assertEqual(self.settled([1]), [[["q2"], ["q1"], 1]])

    def test_board_answer_keeps_words_and_pictures(self):
        """Review 207 #5: words written as an answer reach the lead whole (lines, length) with their pictures; a picture alone
        is an answer to its question too; words too long for the board are refused, never cut."""
        say = self.asks_board([{"no": 1, "title": "t", "state": "wait", "asks": [{"id": "a", "q": "색은?"}, {"id": "b", "q": "이름은?"}]}])
        pic = "uploads/20260101-000000-abcdef01.png"
        open(self.mk(os.path.join(self.board, pic)), "wb").write(b"\x89PNG\r\n\x1a\n" + b"0" * 32)
        long = "첫 줄\n둘째 줄\n" + "가" * 3000 + "끝"
        self.assertEqual(say({"no": 1, "text": long, "answer": True, "to": "lead", "ask": "a", "q": "색은?", "imgs": [pic], "cid": "c1"}), 204)
        self.assertEqual(say({"no": 1, "text": "", "answer": True, "to": "lead", "ask": "b", "q": "이름은?", "imgs": [pic], "cid": "c2"}), 204)
        self.assertEqual(say({"no": 1, "text": "나" * 12001, "to": "lead", "cid": "c3"}), 413)
        mails = [json.loads(l) for l in open(os.path.join(self.board, "inbox.jsonl")) if l.strip()]
        self.assertEqual(len(mails), 2, mails)
        self.assertIn("말: " + long + "\n", mails[0]["body"])
        self.assertIn("그림: " + os.path.join(self.board, pic), mails[0]["body"])
        self.assertIn("정할 것: 이름은?", mails[1]["body"])
        self.assertIn("그림: " + os.path.join(self.board, pic), mails[1]["body"])
        feed = json.load(open(os.path.join(self.board, "feed.json")))["1"]
        self.assertEqual([(x.get("decide"), x.get("imgs"), x.get("body")) for x in feed], [("색은?", [pic], long), ("이름은?", [pic], None)])

    def test_board_answers_go_to_the_lead_in_orca_mode(self):
        """Review 207 #4 and the gap it named: in orca mode a card room with a live worker takes plain words, but an answer
        to a question goes to the lead; a failed answer keeps whom and what it was for, so 다시 보내기 sends it the same way."""
        self.start({"agents": "orca", "orca": os.path.join(self.dir, "bin", "orca"), "lead": "orca_session_id:lead-1111", "run": "run_a"})
        json.dump({"items": [{"no": 1, "title": "t", "state": "run", "dispatch": ["ctx_1"], "asks": [{"id": "a", "q": "색은?"}, {"id": "b", "q": "이름은?"}]}]},
                  open(os.path.join(self.board, "status.json"), "w"))
        me, js = f"http://127.0.0.1:{self.port}", "application/json"
        say = lambda b: self.ask("/say", data=json.dumps(b, ensure_ascii=False).encode(), Origin=me, Content_Type=js)[0].status
        sent = lambda: [json.loads(l) for l in open(os.path.join(self.fake, "sent"))] if os.path.exists(os.path.join(self.fake, "sent")) else []
        to = lambda a: a[a.index("--to") + 1]
        # the lead's answer marked for a card whose worker talks there: its questions are on that card, nothing is missing
        r, body = self.ask("/reply", data=json.dumps({"no": 0, "text": "[[1]]\n시안입니다.\n\n정할 것\n1. 색은?\n2. 이름은?\n", "key": "k1"}, ensure_ascii=False).encode(), Content_Type=js)
        self.assertEqual((r.status, body), (204, b""))
        self.assertEqual(say({"no": 1, "text": "그냥 말", "cid": "c0"}), 204)
        self.assertEqual(to(sent()[-1]), "dispatch:ctx_1")  # plain words: the room's worker
        self.assertEqual(say({"no": 1, "text": "결정 B(나)", "act": "B", "answer": True, "to": "lead", "pick": {"v": "B", "label": "나"}, "ask": "b", "q": "이름은?", "cid": "c1"}), 204)
        self.assertEqual(say({"no": 1, "text": "파랑으로", "answer": True, "to": "lead", "ask": "a", "q": "색은?", "cid": "c2"}), 204)
        self.assertEqual([to(a) for a in sent()[1:]], ["orca_session_id:lead-1111"] * 2)
        json.dump({"items": [{"no": 1, "title": "t", "state": "run", "dispatch": ["ctx_1"], "asks": [{"id": "a", "q": "색은?"}, {"id": "b", "q": "이름은?"}, {"id": "c", "q": "글씨는?"}]}]},
                  open(os.path.join(self.board, "status.json"), "w"))
        self.orca(off=True)  # the lead's window cannot be reached
        self.assertEqual(say({"no": 1, "text": "결정 A(가)", "act": "A", "answer": True, "to": "lead", "pick": {"v": "A", "label": "가"}, "ask": "c", "q": "글씨는?", "cid": "c3"}), 502)
        self.orca(off=False)
        fail = json.load(open(os.path.join(self.board, "feed.json")))["1"][-1]
        self.assertTrue(fail.get("fail"), fail)
        again = fail["again"]  # what chat.js sends again from the failed line
        self.assertEqual(say(dict(again, no=1, cid=fail["cid"], text=fail.get("body") or fail["subject"].split(" (")[0])), 204)
        self.assertEqual(to(sent()[-1]), "orca_session_id:lead-1111")
        self.assertEqual(json.load(open(os.path.join(self.board, "feed.json")))["1"][-1].get("ask"), "c")

    def test_board_hook_keeps_the_answer_and_blocks_only_what_is_missing(self):
        """Review 207 #6 · #7: after the hook keeps the turn open, the lead's next words come under its first answer instead
        of replacing it (a block reason is a user line with isMeta, so the turn stays the same); an answer whose questions
        are all on cards is not blocked, whatever card it was or was not sent to, and only the list right under 「정할 것」 counts."""
        self.asks_board([{"no": 1, "title": "t", "state": "run"},
                         {"no": 2, "title": "u", "state": "wait", "asks": [{"id": "a", "q": "가로로 둘까요?"}, {"id": "b", "q": "색은?"}]}])
        talk = os.path.join(self.home, "talk.jsonl")
        row = lambda w, c, **m: json.dumps(dict({"type": w, "uuid": w + str(len(open(talk).read()) if os.path.exists(talk) else 0), "message": {"content": c}}, **m), ensure_ascii=False) + "\n"
        def stop(rows, **more):
            open(talk, "w").write("")
            for r in rows:
                open(talk, "a").write(row(*r[:2], **(r[2] if len(r) > 2 else {})))
            out = self.hook("Stop", name="mirror-hook.py", transcript_path=talk, **more)
            return json.loads(out) if out.strip() else None
        asked = "시안이 나왔습니다. 긴 답의 첫 줄.\n\n**정할 것**\n1. 가로로 둘까요? 추천: 네\n2. 색은?\n"
        first = [("user", "[현황판] 1번: 어때?"), ("assistant", [{"type": "text", "text": asked}])]
        got = stop(first)
        self.assertEqual(got["decision"], "block")
        # the lead writes the questions on the card (a tool), then says so: both stay on the board
        after = first + [("user", "Stop hook feedback: " + got["reason"], {"isMeta": True}),
                         ("assistant", [{"type": "tool_use", "id": "t1", "name": "Edit", "input": {}}]),
                         ("user", [{"type": "tool_result", "tool_use_id": "t1", "content": "ok"}]),
                         ("assistant", [{"type": "text", "text": "카드에 적었습니다."}])]
        self.assertIsNone(stop(after, stop_hook_active=True))
        said = [x.get("body") for x in json.load(open(os.path.join(self.board, "feed.json")))["1"]]
        self.assertEqual(said, [asked.strip(), "카드에 적었습니다."])
        self.assertIsNone(stop(after, stop_hook_active=True))  # the same stop again: still two
        self.assertEqual(len(json.load(open(os.path.join(self.board, "feed.json")))["1"]), 2)
        # from the lead's own window (no card): the cards hold both questions
        self.assertIsNone(stop([("user", "오늘 정할 것 알려 줘"), ("assistant", [{"type": "text", "text": asked}])]))
        # a heading after the questions starts another list
        more = asked + "\n## 다음에 할 일\n1. 시험\n2. 합치기\n3. 배포\n"
        self.assertIsNone(stop([("user", "[현황판] 2번: 어때?"), ("assistant", [{"type": "text", "text": more}])]))
        self.assertEqual(stop([("user", "[현황판] 1번: 어때?"), ("assistant", [{"type": "text", "text": more}])])["decision"], "block")
        line = lambda f, a, b: open(os.path.join(SRC, f), encoding="utf-8").read().split(a)[1].split(b)[0]
        nxt = line("server.py", 'NEXT_HEAD = re.compile(r"', '", re.M)')
        self.assertEqual((line("lead/guard.py", 'NEXTH = re.compile(r"', '", re.M)'), line("md.js", "var NEXTH=/", "/m;")), (nxt, nxt))

    def test_board_page_answers_what_was_seen(self):
        """Review 207 #2 · #3 · #4 · #8 · #9 in a real page (agent-browser): a held answer of a dead page goes on only while
        fresh, else it waits to be pressed again; an answer sent as the page closed and never seen is shown as not sent; a
        new question in an answered place shows; 다시 보내기 keeps the question; a press or the ×  ends 답 쓰기."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        two = [{"v": "A", "label": "가"}, {"v": "B", "label": "나"}]
        qs = {c: f"{c} 질문은 어느 안으로 할까요?" for c in "abcdef"}
        asks = [{"id": c, "q": q, "options": two} for c, q in qs.items()] + [{"id": "g", "q": "g 색은?", "options": [{"label": "빨강"}, {"label": "파랑"}]}]
        say = self.asks_board([{"no": 1, "title": "t", "state": "wait", "asks": asks},
                               {"no": 2, "title": "옛 카드", "state": "wait", "decide": "옛 질문: 안 A / 안 B?"}])
        fp = os.path.join(self.board, "feed.json")
        feed = lambda: json.load(open(fp)) if os.path.exists(fp) else {}
        got = lambda no, q: [x for x in feed().get(str(no), []) if x.get("decide") == q and not x.get("fail")]
        # a line that failed before this page opened (the server keeps whom and what it was for)
        json.dump({"1": [{"id": "say-old-cR", "cid": "cR", "at": "2026-12-31T09:00:00", "dir": "사용자 → 팀장", "kind": "결정", "subject": "결정 B(나) (팀장 창에 못 보냄)",
                          "act": "B", "pick": {"v": "B", "label": "나"}, "fail": True,
                          "again": {"to": "lead", "ask": "e", "q": qs["e"], "answer": True, "pick": {"v": "B", "label": "나"}, "act": "B"}}]}, open(fp, "w"))
        sess = f"wbtest-{self.port}"
        run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
        js = lambda code: run("eval", code).strip('"')
        self.addCleanup(run, "close")
        page = f"http://127.0.0.1:{self.port}/"
        def until(code, what, n=40):
            for _ in range(n):
                if js(code) == "true":
                    return
                time.sleep(0.5)
            self.fail(what)
        run("open", page)
        until("!!document.querySelector('#chAsk .dzb')", "정할 것 띠가 안 보임")
        # what an earlier page left: a dead page's held answers (one pressed a moment ago, one long ago) and answers sent as a
        # page closed (one a minute ago and never seen, one just now)
        now = int(js("Date.now()"))
        hold = lambda c, ago: {"word": f"B · 나로 정함 {c}", "until": now - ago + 5000, "p": {"cid": "h" + c, "no": 1, "text": "결정 B(나)", "act": "B", "answer": True, "to": "lead",
                                                                                     "pick": {"v": "B", "label": "나"}, "ask": c, "q": qs[c], "imgs": []}}
        left = {"beat": now - 60000, "o": {"1|a": hold("a", 1000), "1|b": hold("b", 120000)}}
        gone = {"1|c": {"at": now - 70000, "cid": "gc", "q": qs["c"], "word": "A · 가로 정함", "hide": True}, "1|d": {"at": now - 3000, "cid": "gd", "q": qs["d"], "word": "A · 가로 정함", "hide": True}}
        js(f"localStorage.setItem('chatHold:deadpage',{json.dumps(json.dumps(left))});localStorage.setItem('chatGone',{json.dumps(json.dumps(gone))});location.reload();1")
        until("!!document.querySelector('#chAsk .dzb')", "다시 연 뒤 띠가 안 보임")
        until("!document.querySelector('#chAsk [data-dz=\"1|a\"]')", "막 누른 답이 이어서 가지 않음", 30)
        for _ in range(20):  # the question leaves the tray as the answer goes; the server writes it a moment later
            if got(1, qs["a"]):
                break
            time.sleep(0.5)
        self.assertEqual(len(got(1, qs["a"])), 1)
        self.assertEqual(got(1, qs["b"]), [])  # pressed two minutes ago: not sent
        stale = lambda k: js(f"(document.querySelector('#chAsk [data-dz=\"{k}\"] .dzstale')||{{}}).textContent||''")
        self.assertIn("보내지 않은 답", stale("1|b"))
        self.assertIn("보내지 못한 답", stale("1|c"))  # sent as a page closed a minute ago, never in the feed
        self.assertEqual(js("!!document.querySelector('#chAsk [data-dz=\"1|d\"]')"), "false")  # sent just now: hidden while it may still arrive
        # 다시 보내기 on the failed line: to the lead, for question e
        js("sayTarget(1);1")
        until("!!document.querySelector('[data-retry=\"cR\"]')", "다시 보내기가 안 보임")
        js("document.querySelector('[data-retry=\"cR\"]').click();1")
        for _ in range(20):
            if got(1, qs["e"]):
                break
            time.sleep(0.5)
        self.assertEqual([x.get("ask") for x in got(1, qs["e"])], ["e"])
        # 답 쓰기 then a press on the same question: the box answers nothing any more
        js("document.querySelector('#chAsk [data-reply=\"1|f\"]').click();1")
        self.assertEqual(js("document.getElementById('chReply').hidden"), "false")
        js("document.querySelector('#chAsk .dzb[data-k=\"1|f\"][data-pick=\"A\"]').click();1")
        self.assertEqual(js("document.getElementById('chReply').hidden"), "true")
        js("document.querySelector('#chAsk [data-undo=\"1|f\"]').click();1")
        # 답 쓰기 then the card's ×: the next words are plain words in 전체
        js("document.querySelector('#chAsk [data-reply=\"1|f\"]').click();1")
        js("document.getElementById('chToX').click();1")
        self.assertEqual(js("document.getElementById('chReply').hidden"), "true")
        js("(function(){var x=document.getElementById('chText');x.value='그냥 하는 말';x.dispatchEvent(new Event('input'));document.getElementById('chSend').click()})();1")
        for _ in range(20):
            if any(x.get("subject") == "그냥 하는 말" for x in feed().get("0", [])):
                break
            time.sleep(0.5)
        self.assertEqual([x.get("decide") for x in feed().get("0", []) if x.get("subject") == "그냥 하는 말"], [None])
        # a choice written with a label only, and the old card answered: both go
        js("document.querySelector('#chAsk .dzb[data-k=\"1|g\"][data-pick=\"1\"]').click();document.querySelector('#chAsk .dzb[data-k=\"2|\"][data-pick=\"A\"]').click();1")
        time.sleep(5)
        for _ in range(30):  # both go after five seconds; the server writes them as each delivery ends
            if got(1, "g 색은?") and got(2, "옛 질문: 안 A / 안 B?"):
                break
            time.sleep(0.5)
        self.assertEqual([x.get("pick") for x in got(1, "g 색은?")], [{"v": "1", "label": "빨강"}])
        self.assertEqual(len(got(2, "옛 질문: 안 A / 안 B?")), 1)
        # the lead writes a new question on the old card: it shows in the same place without a reload
        st = json.load(open(os.path.join(self.board, "status.json")))
        st["items"][1]["decide"] = "새 질문: 안 X / 안 Y?"
        json.dump(st, open(os.path.join(self.board, "status.json"), "w"))
        until("!!document.querySelector('#chAsk .dzb[data-k=\"2|\"][data-pick=\"X\"]')", "같은 자리 새 질문이 안 보임", 80)

    def test_board_two_pages_answer_once(self):
        """Review 207 (two pages): the same answer from two pages at once (both took over a dead page's held answer) reaches
        the lead once, and a question already answered takes no second answer, while the lead's window is slow."""
        self.start({"agents": "orca", "orca": os.path.join(self.dir, "bin", "orca"), "lead": "orca_session_id:lead-1111", "run": "run_a"})
        json.dump({"items": [{"no": 1, "title": "t", "state": "wait", "asks": [{"id": "a", "q": "색은?"}, {"id": "b", "q": "이름은?"}]}]}, open(os.path.join(self.board, "status.json"), "w"))
        open(os.path.join(self.fake, "slow"), "w").close()
        me, js = f"http://127.0.0.1:{self.port}", "application/json"
        say = lambda b: self.ask("/say", data=json.dumps(b, ensure_ascii=False).encode(), Origin=me, Content_Type=js)[0].status
        pick = lambda v, cid, ask="a", q="색은?": {"no": 1, "text": f"결정 {v}", "act": v, "answer": True, "to": "lead", "pick": {"v": v}, "ask": ask, "q": q, "cid": cid}
        import threading
        def both(x, y):
            out = []
            ts = [threading.Thread(target=lambda b=b: out.append(say(b))) for b in (x, y)]
            [t.start() for t in ts]
            [t.join() for t in ts]
            return sorted(out)
        sent = lambda: [l for l in open(os.path.join(self.fake, "sent"))] if os.path.exists(os.path.join(self.fake, "sent")) else []
        both(pick("A", "c1"), pick("A", "c1"))
        self.assertEqual(len(sent()), 1)
        self.assertEqual(say(pick("B", "c2")), 409)  # 「a」 is answered already
        both(pick("A", "c3", "b", "이름은?"), pick("B", "c4", "b", "이름은?"))
        self.assertEqual(len(sent()), 2, sent())

    def orca_board(self, items, on=None, **env):
        self.env.update(env)
        self.start(dict({"agents": "orca", "orca": os.path.join(self.dir, "bin", "orca"), "lead": "orca_session_id:lead-1111", "run": "run_a"}, **(on or {})))
        json.dump({"items": items}, open(os.path.join(self.board, "status.json"), "w"))
        me, js = f"http://127.0.0.1:{self.port}", "application/json"
        def say(b):
            try:
                r, out = self.ask("/say", data=json.dumps(b, ensure_ascii=False).encode(), Origin=me, Content_Type=js)
            except (http.client.HTTPException, OSError) as x:  # the server dropped the request without an answer
                return type(x).__name__
            return (r.status, json.loads(out)) if out else r.status
        sent = lambda: [json.loads(l) for l in open(os.path.join(self.fake, "sent"))] if os.path.exists(os.path.join(self.fake, "sent")) else []
        return say, sent

    def test_session_room_reaches_only_a_live_session(self):
        """Review 218 #2 · #3 · #4 · #5: a session room types into the session's Orca window only while its agent runs there
        (an ended one leaves a shell, where the words would run as a command); its talk is read by the board page of this
        account only; long words are refused, not cut; a delivery past its limit is unknown, not failed; type.log keeps no
        words."""
        oid, now = "aaaa1111-2222-3333-4444-555566667777", int(time.time() * 1000)
        agents = json.load(open(os.path.join(self.fake, "orca.json")))["agents"]
        self.orca(agents=agents + [{"orcaSessionId": oid, "kind": "terminal", "paneKey": "tA:l1", "worktreeId": "r::" + self.proj,
                                    "workspace": "w", "title": "세션", "updatedAt": now, "state": "done"}],
                  terms=[{"handle": "term_t1", "tabId": "tA", "leafId": "l1"}, {"handle": "term_t9", "tabId": "tB", "leafId": "l2"}])
        self.orca_board([], BOARD_SEND_WAIT="1")
        me, js = f"http://127.0.0.1:{self.port}", "application/json"
        talk = lambda host="127.0.0.1": self.ask("/session-talk?id=" + oid, host=host)
        def say(text):
            r, out = self.ask("/session-say", data=json.dumps({"id": oid, "text": text}, ensure_ascii=False).encode(), Origin=me, Content_Type=js)
            return r.status, json.loads(out) if out else None
        typed = lambda: [json.loads(l) for l in open(os.path.join(self.fake, "typed"))] if os.path.exists(os.path.join(self.fake, "typed")) else []
        for _ in range(100):
            r, out = talk()
            if r.status == 200 and json.loads(out).get("listed"):
                break
            time.sleep(0.1)
        self.assertTrue(json.loads(out)["can"], out)
        # #3: a page on another address of this Mac (a work file, localhost) reads nothing
        self.assertEqual(talk("localhost")[0].status, 403)
        # #2: the session ended since the last round: still listed, nothing typed
        self.orca(ended=[oid])
        self.assertEqual(say("ls"), (200, {"ok": False, "unknown": False}))
        self.assertEqual(typed(), [])
        self.orca(ended=[])
        self.assertEqual(say("안녕하세요 세션"), (200, {"ok": True, "unknown": False}))
        self.assertEqual([(a[a.index("--terminal") + 1], a[a.index("--text") + 1]) for a in typed()], [("term_t1", "안녕하세요 세션")])
        # #1 again: the session went on in another window; the words go where Orca shows it now, the old window (a shell) gets none
        self.orca(moved={oid: "tB:l2"})
        self.assertEqual(say("여기로"), (200, {"ok": True, "unknown": False}))
        self.assertEqual(typed()[-1][typed()[-1].index("--terminal") + 1], "term_t9")
        self.orca(moved={})
        typed_n = len(typed())
        # #4: past 4,000 characters refused and said; past the time limit unknown
        self.assertEqual(say("가" * 4001)[0], 413)
        self.assertEqual(len(typed()), typed_n)
        open(os.path.join(self.fake, "slow-type"), "w").write("3")
        self.assertEqual(say("늦은 말"), (200, {"ok": False, "unknown": True}))
        # #5: the record of deliveries has no words of the person
        log = open(os.path.join(self.board, "type.log"), encoding="utf-8").read()
        self.assertIn("term_t1", log)
        self.assertNotIn("안녕하세요", log)
        self.assertIn(self.ask("/type.log")[0].status, (403, 404))  # nor is it served (review 218, second #6)

    def test_session_room_mail_and_automation_are_not_mine(self):
        """Mail Orca put into a session and an automation's prompt are recorded as a user's line, but no person
        wrote them: each mail its own line with its sender and kind, the prompt a line of its automation."""
        oid, now = "eeee1111-2222-3333-4444-555566667777", int(time.time() * 1000)
        plan = "평일 오후 4시 계획 시간이다. 오늘 한 일을 바탕으로 스스로 계획을 세운다."
        rule = "─" * 60
        two = (f"──── From: STRUCTWORKER_AB (dispatch:ctx_1) (worker_done) ────\nSubject: 조사 끝 · 빈 자리 셋\n빈 자리 셋을 찾았습니다.\n"
               f'[Payload: {{"taskId":"t","dispatchId":"ctx_1"}}]\n[To give this worker more work: x]\n{rule}\n\n[Agent mail. Status never wakes]\n'
               f"──── From: ORCA_SESSION_ID:LEAD-1111 (orca_session_id:lead-1111) (question) ────\nSubject: 색도 바꿀까요?\n지금 회색입니다.\n"
               f"[Reply: orca orchestration reply --id m --body '...']\n{rule}")
        agents = json.load(open(os.path.join(self.fake, "orca.json")))["agents"]
        self.orca(agents=agents + [{"orcaSessionId": oid, "kind": "chat", "worktreeId": "r::" + self.proj, "workspace": "w", "title": "시안", "updatedAt": now, "state": "done"}],
                  automations=[{"id": "au1", "name": "평일 오후 계획", "prompt": plan + "\n"}],
                  reads={oid: [{"kind": "message", "role": "user", "text": "표 머리 글씨를 줄여 주세요"}, {"kind": "message", "role": "user", "text": two},
                               {"kind": "message", "role": "user", "text": "  " + plan}, {"kind": "message", "role": "assistant", "text": "줄였습니다"}]})
        self.orca_board([{"no": 5, "title": "자리 표", "state": "run", "dispatch": ["ctx_1"], "workers": ["조사"]}])
        for _ in range(100):
            r, out = self.ask("/session-talk?id=" + oid)
            if r.status == 200 and json.loads(out).get("listed") and json.loads(out).get("read"):
                break
            time.sleep(0.1)
        got = [(m["r"], m.get("who") or m.get("name"), m.get("kind"), m.get("subject"), m["t"]) for m in json.loads(out)["msgs"]]
        self.assertEqual(got, [("u", None, None, None, "표 머리 글씨를 줄여 주세요"), ("m", "팀원 조사", "끝냄", "조사 끝 · 빈 자리 셋", "빈 자리 셋을 찾았습니다."),
                               ("m", "팀장", "질문", "색도 바꿀까요?", "지금 회색입니다."), ("auto", "평일 오후 계획", None, None, plan), ("a", None, None, None, "줄였습니다")], out)

    def test_session_room_mail_keeps_every_word(self):
        """A mail ends at its last rule of 60, so a rule in its words stays in them and words a
        person wrote after it are the person's; [URGENT] · [HIGH] stand before the kind; the board's own mail is what the
        person said on the board (its 「말:」), the person's line."""
        oid, now, rule = "eeee1111-2222-3333-4444-555566667777", int(time.time() * 1000), "─" * 60
        one = (f"──── From: STRUCTWORKER_AB (dispatch:ctx_1) [URGENT] (escalation) ────\nSubject: 막힘\n위 단계\n{'─' * 20}\n{rule}\n아래 단계\n"
               f'[Payload: {{"dispatchId":"ctx_1"}}]\n{rule}\n\n[Agent mail. Status never wakes]\n[Orca: this mail did not come from x]\n\n이것도 봐 주세요\n')
        two = (f"──── From: BOARD_7050 (board_7050) [HIGH] (handoff) ────\nSubject: [현황판] 5번: 색을 바꿔\n"
               f"현황판에서 사용자가 보냄 · 5번 「자리 표」 방 → 5번 팀원\n단추: 고쳐 주세요\n말: 색을 바꿔\n둘째 줄\n그림: /x/a.png\n\n현황판 카드 방에서 사용자가 보낸 말입니다.\n"
               f"{rule}\n\n[Agent mail. Status never wakes]")
        agents = json.load(open(os.path.join(self.fake, "orca.json")))["agents"]
        self.orca(agents=agents + [{"orcaSessionId": oid, "kind": "chat", "worktreeId": "r::" + self.proj, "workspace": "w", "title": "시안", "updatedAt": now, "state": "done"}],
                  reads={oid: [{"kind": "message", "role": "user", "text": one}, {"kind": "message", "role": "user", "text": two}]})
        self.orca_board([{"no": 5, "title": "자리 표", "state": "run", "dispatch": ["ctx_1"], "workers": ["조사"]}])
        for _ in range(100):
            r, out = self.ask("/session-talk?id=" + oid)
            if r.status == 200 and json.loads(out).get("listed") and json.loads(out).get("read"):
                break
            time.sleep(0.1)
        got = [(m["r"], m.get("who"), m.get("kind"), m.get("subject"), m["t"]) for m in json.loads(out)["msgs"]]
        self.assertEqual(got, [("m", "팀원 조사", "알림", "막힘", f"위 단계\n{'─' * 20}\n{rule}\n아래 단계"), ("u", None, None, None, "이것도 봐 주세요"),
                               ("u", None, None, None, "색을 바꿔\n둘째 줄")], out)

    A3 = "cccc1111-2222-3333-4444-555566667777"

    def accounts_board(self, env=None, **on):
        """An Orca board with three Claude accounts (the first in use; the second's organization named after its address,
        a personal one; the third to sign in again), two Claude sessions at work and one idle, and readings: the first's
        5 hours full, the second's Fable week full, the Mac's own login's week read long ago."""
        a1, a2 = "aaaa1111-2222-3333-4444-555566667777", "bbbb1111-2222-3333-4444-555566667777"
        now = int(time.time() * 1000)
        usage = os.path.join(self.dir, "readings.json")
        json.dump({"series": {f"local|claude|{a1}|session": {"windowMinutes": 300, "points": [[time.time() - 60, 100, time.time() + 3600]]},
                              f"local|claude|{a2}|fableWeekly": {"windowMinutes": 10080, "points": [[time.time() - 60, 100, time.time() + 86400 * 3]]},
                              "local|claude|default|weekly": {"windowMinutes": 10080, "points": [[time.time() - 86400 * 9, 40, time.time() - 86400 * 2]]}}}, open(usage, "w"))
        self.orca(accounts=[{"id": a1, "email": "first@example.com", "organizationName": "예시 회사", "authMethod": "subscription-oauth", "home": "/h/1"},
                            {"id": a2, "email": "second@example.com", "organizationName": "second@example.com's Organization", "authMethod": "subscription-oauth", "home": "/h/2"},
                            {"id": self.A3, "email": "third@example.com", "organizationName": "예시 회사", "authMethod": "subscription-oauth", "home": "/h/3", "needsSignIn": True}], active=a1,
                  agents=[{"orcaSessionId": i, "agent": "claude", "kind": "chat", "worktreeId": "r::" + self.proj, "workspace": "w", "title": t, "updatedAt": now, "state": st}
                          for i, t, st in (("lead-1111", "팀장 창", "working"), ("work-2222", "로그인 고침", "waiting"), ("idle-3333", "쉬는 창", "done"))])
        self.orca_board([], on=dict({"usage": usage}, **on), **(env or {}))
        return a1, a2

    def test_accounts_picked_only_by_the_board_page(self):
        """The board names the Claude account the agents use and picks another, from its own page only
        (Origin and this run's key), an account of Orca's list only, the command as a list of words; no address leaves."""
        a1, a2 = self.accounts_board(env={"BOARD_ACCT_WAIT": "1"})
        me, js = f"http://127.0.0.1:{self.port}", "application/json"
        calls = lambda: [json.loads(l) for l in open(os.path.join(self.fake, "account-calls"))] if os.path.exists(os.path.join(self.fake, "account-calls")) else []
        for _ in range(100):  # the first round has read the agents and the account in use
            d = json.loads(self.ask("/accounts")[1])
            if d.get("ok") and any(c[:2] == ["account", "list"] for c in calls()):
                break
            time.sleep(0.1)
        # an organization named after an address is a personal one, and the address stays in Orca; one to sign in again
        self.assertEqual((d["cur"], [(r["id"], r["name"], r["org"], bool(r.get("sign"))) for r in d["rows"]]),
                         (a1, [(a1, "first", "예시 회사", False), (a2, "second", "개인", False), (self.A3, "third", "예시 회사", True), ("system", "", "", False)]), d)
        self.assertEqual((d["use"][a1]["win"]["session"]["pct"], list(d["use"][a2]["win"]), list(d["use"]["system"]["win"])), (100, ["fableWeekly"], ["weekly"]))
        self.assertEqual(self.ask("/accounts", host="localhost")[0].status, 403)
        key = d["key"]
        post = lambda b, **h: self.ask("/account-select", data=json.dumps(b).encode(), **dict({"Origin": me, "Content_Type": js, "X_Board_Key": key}, **h))
        # another site, a local tool without the page (no Origin), the page without the key or with another
        for h in ({"Origin": "https://evil.example"}, {"X_Board_Key": ""}, {"X_Board_Key": "0" * 32}):
            self.assertEqual(post({"id": a2}, **h)[0].status, 403, h)
        self.assertEqual(self.ask("/account-select", data=json.dumps({"id": a2}).encode(), Content_Type=js, X_Board_Key=key)[0].status, 403)
        # an id Orca does not list, and one no list could hold: refused before any select
        self.assertEqual(post({"id": "dddd1111-2222-3333-4444-555566667777"})[0].status, 404)
        self.assertEqual(post({"id": "x; rm -rf ~"})[0].status, 400)
        # one Orca would not switch to until it is signed in again
        d = json.loads(post({"id": self.A3})[1])
        self.assertEqual((d["ok"], "다시 로그인" in d["why"]), (False, True), d)
        self.assertFalse([c for c in calls() if c[1] == "select"])
        r, out = post({"id": a2})
        d = json.loads(out)
        self.assertEqual((r.status, d["ok"], d["cur"]), (200, True, a2), out)
        self.assertEqual([c for c in calls() if c[1] == "select"], [["account", "select", "--agent", "claude", "--account", a2, "--json"]])
        # the sessions amid a turn go on under the account before until it ends: the lead and one worker, not the idle one
        self.assertEqual(d["before"], [{"id": a1, "n": 2, "lead": True}])
        agents = json.load(open(os.path.join(self.fake, "orca.json")))["agents"]
        self.orca(agents=[dict(a, state="done") if a["orcaSessionId"] == "work-2222" else a for a in agents])
        json.dump({"items": [{"no": 1, "title": "깨우기", "state": "run", "dispatch": ["ctx_wake"]}]}, open(os.path.join(self.board, "status.json"), "w"))  # a new worker wakes the round
        for _ in range(100):  # the worker's turn ended: Orca starts it under the account in use next time
            d = json.loads(self.ask("/accounts")[1])
            if d["before"] == [{"id": a1, "n": 1, "lead": True}]:
                break
            time.sleep(0.1)
        self.assertEqual(d["before"], [{"id": a1, "n": 1, "lead": True}])
        # Orca switched but answered after the board's limit: the list it reads then tells, not the limit
        open(os.path.join(self.fake, "slow-select"), "w").write("9")
        d = json.loads(post({"id": "system"})[1])
        self.assertEqual((d["ok"], d.get("cur")), (True, "system"), d)
        os.remove(os.path.join(self.fake, "slow-select"))
        # Orca refuses: said, the account stays
        open(os.path.join(self.fake, "refuse-select"), "w").close()
        d = json.loads(post({"id": a2})[1])
        self.assertEqual((d["ok"], "바꾸지 않았습니다" in d["why"]), (False, True), d)
        self.assertEqual(json.loads(self.ask("/accounts")[1])["cur"], "system")
        # no address in what the page got or in any file of the board
        for n in os.listdir(self.board):
            f = os.path.join(self.board, n)
            if os.path.isfile(f) and not os.path.exists(os.path.join(SRC, n)):  # what the board wrote, not its code
                self.assertNotIn(b"example.com", open(f, "rb").read(), n)
        self.assertNotIn("example.com", json.dumps(json.loads(self.ask("/accounts")[1])))
        # a plain board, or none of Orca: nothing of accounts
        self.start_again({})
        self.assertEqual(json.loads(self.ask("/accounts")[1]), {"ok": False})

    def test_accounts_unread_is_not_off(self):
        """An Orca that gives no list this time is not a board without accounts: the answer says it could not read
        ("later"), so the page keeps what it showed; plain stays plain."""
        open(os.path.join(self.fake, "hang-list"), "w").close()
        self.accounts_board()
        self.assertEqual(json.loads(self.ask("/accounts")[1]), {"ok": False, "later": True})
        self.start_again({})
        self.assertEqual(json.loads(self.ask("/accounts")[1]), {"ok": False})

    def test_accounts_in_the_top_bar(self):
        """In a real page (agent-browser): the account in use named in the top bar, full (한도 참); the list with
        what the board last read of each and, before a pick, what it does to the agents at work; a pick, after which the
        sessions still amid a turn under the account before show; a refusal under its row, and none when the list read
        after shows the pick made. A plain board keeps the top bar as it was."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        a1, a2 = self.accounts_board()
        sess = f"wbacc-{self.port}"
        run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
        js = lambda code: json.loads(json.loads(run("eval", code) or "null") or "null")
        self.addCleanup(run, "close")
        run("set", "viewport", "1440", "900")
        run("open", f"http://127.0.0.1:{self.port}/")
        def wait(code, what, n=40):
            for _ in range(n):
                got = js(code)
                if got:
                    return got
                time.sleep(0.25)
            self.fail(what + " " + json.dumps(js("JSON.stringify(document.getElementById('usew').outerHTML.slice(0,3000))"), ensure_ascii=False))
        top = "JSON.stringify(document.getElementById('use').innerText.replace(/\\s+/g,' ').trim())"
        wait("JSON.stringify(!!document.querySelector('#use .ua'))", "위 막대에 계정 이름이 없음")
        self.assertRegex(js(top), r"^Claude first 5시간 100% 한도 참 \d\d:\d\d 다시 참$")
        run("eval", "document.getElementById('use').click();document.querySelector('[data-acc-open]').click();1")
        rows = js("JSON.stringify([].map.call(document.querySelectorAll('#usepop .arow'),function(b){return [b.getAttribute('aria-checked'),b.querySelector('.a1').textContent,b.querySelector('.as').innerText.replace(/\\s+/g,' ').trim()]}))")
        self.assertEqual([r[:2] for r in rows], [["true", "first"], ["false", "second"], ["false", "third"], ["false", "이 맥의 기본 로그인"]], rows)
        self.assertRegex(rows[0][2], r"^한도 참 ?\d\d:\d\d 다시 참$")
        # the Fable week alone full is that line's, not 「한도 참」; one to sign in again cannot be picked
        self.assertEqual((rows[1][2], rows[2][2], rows[3][2]), ("Fable 주간 100% · 1분 전", "다시 로그인 필요", "9일 전 읽음 · 그 뒤 다시 참"))
        self.assertTrue(js("JSON.stringify(document.querySelector('#usepop .arow[data-acc=\"" + self.A3 + "\"]').disabled)"))
        # before a pick: what a pick does to the agents at work
        self.assertEqual(js("JSON.stringify(document.querySelector('#usepop .anote').textContent)"), "일하는 중인 팀장과 팀원은 하던 차례를 마친 뒤 새 계정으로 바뀝니다.")
        run("eval", "document.querySelector('#usepop .arow[data-acc=\"" + a2 + "\"]').click();1")
        wait("JSON.stringify(/아직 전 계정으로 일하는 중 2/.test(document.getElementById('use').innerText))", "바꾼 뒤 위 막대 표시가 없음")
        self.assertNotIn("한도 참", js(top))
        pop = js("JSON.stringify([].map.call(document.querySelectorAll('#usepop .acc'),function(s){return s.querySelector('h3').textContent+' / '+s.querySelector('.an').innerText.replace(/\\s+/g,' ')}))")
        self.assertEqual(pop, ["팀장과 팀원이 쓸 계정 / second 개인", "아직 전 계정으로 일하는 중 2 / first 팀장 · 팀원 1"])
        fable = js("JSON.stringify(document.querySelector('#usepop .acc .urow').innerText.replace(/\\s+/g,' ').trim())")
        self.assertRegex(fable, r"^Fable 주간 100% 한도 참 ")
        self.assertFalse(js("JSON.stringify(document.getElementById('usepop').hidden)"), "바꾼 뒤 창이 닫힘")
        # a read that fails keeps what the page showed
        run("eval", "window.__f=window.fetch;window.fetch=function(u,o){return u==='accounts'?Promise.reject(new Error('x')):window.__f(u,o)};loadAcc();1")
        time.sleep(0.5)
        self.assertTrue(js("JSON.stringify(!!document.querySelector('#use .ua'))"), "읽기 한 번 실패로 계정 표시가 사라짐")
        # nor when the board says Orca could not be read this time
        run("eval", "window.fetch=function(u,o){return u==='accounts'?Promise.resolve(new Response('{\"ok\":false,\"later\":true}')):window.__f(u,o)};loadAcc();1")
        time.sleep(0.5)
        self.assertTrue(js("JSON.stringify(!!document.querySelector('#use .ua'))"), "Orca 를 이번에 못 읽었는데 계정 표시가 사라짐")
        # the board said it failed, but Orca switched: the list read after says so and the failure goes
        run("eval", "window.fetch=function(u,o){return u==='account-select'?window.__f(u,o).then(function(){return new Response('{\"ok\":false,\"why\":\"x\"}')}):window.__f(u,o)};1")
        run("eval", "document.querySelector('[data-acc-open]').click();document.querySelector('#usepop .arow[data-acc=\"system\"]').click();1")
        wait("JSON.stringify(ACCS.cur==='system'&&!document.querySelector('#usepop .aerr'))", "바뀌었는데 실패 문구가 남음")
        run("eval", "window.fetch=window.__f;1")
        open(os.path.join(self.fake, "refuse-select"), "w").close()
        run("eval", "document.querySelector('[data-acc-open]').click();document.querySelector('#usepop .arow[data-acc=\"" + a2 + "\"]').click();1")
        err = wait("JSON.stringify((document.querySelector('#usepop .aerr')||{}).innerText||'')", "실패 까닭이 없음")
        self.assertIn("바꾸지 않았습니다", err)
        self.assertEqual(js("JSON.stringify(document.querySelector('#usepop .aerr').previousElementSibling.dataset.acc)"), a2)
        self.assertEqual(js("JSON.stringify(document.querySelector('#usepop .arow[aria-checked=true]').dataset.acc)"), "system")
        # a plain board: the top bar as before (the busiest account's use, no name, no list)
        self.start_again({"usage": os.path.join(self.dir, "readings.json")})
        run("open", f"http://127.0.0.1:{self.port}/")
        wait("JSON.stringify(!document.getElementById('usew').hidden&&/5시간/.test(document.getElementById('use').innerText))", "plain 에서 사용량이 안 보임")
        self.assertFalse(js("JSON.stringify(!!document.querySelector('#use .ua')||document.getElementById('usew').classList.contains('acc'))"))

    def test_session_room_reads_the_talk_orca_keeps(self):
        """A session room shows what the session said, read from Orca (`orca agent read`), for a chat session too, which
        leaves no transcript the board can find; tools and errors stay out. A slow or failing Orca stops only that room,
        which says why; the words are kept in no file."""
        oid, gone, now = "eeee1111-2222-3333-4444-555566667777", "ffff1111-2222-3333-4444-555566667777", int(time.time() * 1000)
        term = "abab1111-2222-3333-4444-555566667777"
        agents = json.load(open(os.path.join(self.fake, "orca.json")))["agents"]
        self.orca(agents=agents + [{"orcaSessionId": oid, "kind": "chat", "worktreeId": "r::" + self.proj,
                                    "workspace": "w", "title": "채팅", "updatedAt": now, "state": "done"},
                                   {"orcaSessionId": term, "kind": "terminal", "paneKey": "tA:l1", "worktreeId": "r::" + self.proj,
                                    "workspace": "w", "title": "터미널", "updatedAt": now, "state": "done"}],
                  reads={oid: [{"kind": "message", "role": "user", "text": "<system-reminder>x</system-reminder>표를 고쳐 주세요"},
                               {"kind": "tool", "name": "Bash", "state": "completed"},
                               {"kind": "error", "text": "API Error"},
                               {"kind": "message", "role": "assistant", "text": "고쳤습니다 보라색펭귄"}],
                         gone: [{"kind": "message", "role": "assistant", "text": "끝난 세션의 말"}]})
        self.orca_board([])
        for _ in range(100):
            r, out = self.ask("/session-talk?id=" + oid)
            if r.status == 200 and json.loads(out).get("listed"):
                break
            time.sleep(0.1)
        d = json.loads(out)
        self.assertTrue(d["read"], out)
        self.assertEqual([(m["r"], m["t"]) for m in d["msgs"]], [("u", "표를 고쳐 주세요"), ("a", "고쳤습니다 보라색펭귄")])
        self.assertEqual(open(os.path.join(self.fake, "read-limit")).read(), "100")
        # a session gone from the list: its past talk, nothing to send
        d = json.loads(self.ask("/session-talk?id=" + gone)[1])
        self.assertEqual((d["listed"], d["can"], [m["t"] for m in d["msgs"]]), (False, False, ["끝난 세션의 말"]))
        # the last hundred entries all tools: no words, and the room says the recent record has none (not 「주고받은 말이 아직 없습니다」)
        self.orca(reads={oid: [{"kind": "tool", "name": "Bash", "state": "completed"}] * 100})
        time.sleep(2.1)  # a read younger than two seconds answers again
        d = json.loads(self.ask("/session-talk?id=" + oid)[1])
        self.assertEqual((d["read"], d["msgs"], d["noWords"]), (True, [], True), d)
        # Orca refuses: the room says why where its talk would be, not 「기록을 찾지 못했습니다」
        self.orca(reads={})
        time.sleep(2.1)
        d = json.loads(self.ask("/session-talk?id=" + oid)[1])
        self.assertEqual((d["read"], d["msgs"], d["can"]), (False, [], False), d)
        self.assertIn("Orca", d["readWhy"])
        self.assertEqual(d["why"], "Orca 창이 없는 세션이라 보낼 수 없습니다")
        # a terminal session whose read alone is refused: the reason where its talk would be, the box stays open
        d = json.loads(self.ask("/session-talk?id=" + term)[1])
        self.assertEqual((d["read"], d["can"], d["why"]), (False, True, ""), d)
        self.assertIn("Orca", d["readWhy"])
        # Orca hangs: that room answers within its limit, the rest of the board at once; its box stays open (words being
        # written keep their place)
        self.orca(reads={term: [{"kind": "message", "role": "assistant", "text": "늦은 말"}]})
        open(os.path.join(self.fake, "slow-read"), "w").write("30")
        time.sleep(2.1)
        t0, box = time.time(), {}
        th = __import__("threading").Thread(target=lambda: box.update(d=json.loads(self.ask("/session-talk?id=" + term)[1])))
        th.start()
        time.sleep(0.5)
        t1 = time.time()
        self.assertEqual(self.ask("/status.json")[0].status, 200)
        self.assertLess(time.time() - t1, 2)
        th.join(20)
        self.assertFalse(th.is_alive(), "세션 방이 Orca 를 끝없이 기다림")
        self.assertLess(time.time() - t0, 15)
        self.assertEqual((box["d"]["read"], box["d"]["can"], box["d"]["why"]), (False, True, ""), box)
        self.assertIn("8초", box["d"]["readWhy"])
        os.remove(os.path.join(self.fake, "slow-read"))
        # the words live in no file of the board
        hit = subprocess.run(["grep", "-rl", "--exclude=setup-test.py", "보라색펭귄", self.board], capture_output=True, text=True).stdout
        self.assertEqual(hit, "", hit)

    def test_session_room_line_keeps_its_name_as_lines_come_and_go(self):
        """A line Orca read has no time, so the room names it by its words (BoardSessIds, kinds.js): 더 보기 opens that one
        line, and the same line keeps its name when lines are added before or after it or the oldest drop off."""
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not node:
            self.skipTest("node 없음")
        code = ("global.window=global;global.location={href:'http://127.0.0.1:1/',origin:'http://127.0.0.1:1'};global.document={addEventListener(){},querySelectorAll(){return []},hidden:true};"
                "const fs=require('fs');require('vm').runInThisContext(fs.readFileSync(process.argv[1],'utf8'));setTimeout(()=>process.exit(),50);"
                "console.log(JSON.stringify(JSON.parse(process.argv[2]).map(l=>BoardSessIds(l,'abcdef12-3333'))))")
        m = lambda r, t, at="": {"r": r, "t": t, "at": at}
        lines = [m("u", "긴 말 " * 50), m("a", "네"), m("u", "두 번째 긴 말"), m("a", "네")]
        cases = [lines, [m("u", "앞에 온 말")] + lines, lines + [m("a", "새 답")], lines[1:] + [m("u", "또")], [m("u", "시각 있는 말", "2027-01-01T10:00:00")]]
        out = subprocess.run([node, "-e", code, os.path.join(SRC, "kinds.js"), json.dumps(cases, ensure_ascii=False)], capture_output=True, text=True)
        ids = json.loads(out.stdout or "null")
        self.assertIsNotNone(ids, out.stderr)
        self.assertEqual(len(set(ids[0])), 4, ids[0])  # 「네」 twice: two names
        self.assertEqual(ids[1][1:], ids[0])  # a line before
        self.assertEqual(ids[2][:4], ids[0])  # a line after
        self.assertEqual(ids[3][:3], ids[0][1:])  # the oldest gone (the room keeps the last 30)
        self.assertEqual(ids[4], ["sabcdef12" + "2027-01-01T10:00:00u"])  # a line with a time keeps the name it had

    def test_session_room_sent_line_is_matched_only_after_it_went(self):
        """Review 222 #1: a line Orca read has no time, so a sent line is matched only with the record lines that came
        after the record it went on (BoardSessSettle, kinds.js): an old 「네」 does not take a new one away, 「네」 sent twice
        leaves once per record line, a picture sent alone waits for its own line, and the last-30 window moving on does
        not count as new lines."""
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not node:
            self.skipTest("node 없음")
        # each step: the record read now; prints the cids still waiting after it (the room's own list, in order)
        code = ("global.window=global;global.location={href:'http://127.0.0.1:1/',origin:'http://127.0.0.1:1'};global.document={addEventListener(){},querySelectorAll(){return []},hidden:true};"
                "const fs=require('fs');require('vm').runInThisContext(fs.readFileSync(process.argv[1],'utf8'));setTimeout(()=>process.exit(),50);"
                "const cases=JSON.parse(process.argv[2]);console.log(JSON.stringify(cases.map(c=>{let pend=c.pend.map(p=>Object.assign({sent:Date.now(),base:c.base,state:'sent'},p));"
                "return c.reads.map((r,i)=>{if(c.states)pend.forEach(p=>p.state=c.states[i]);const shown=BoardSessSettle(r,pend);pend=pend.filter(p=>shown.indexOf(p.cid)<0);return pend.map(p=>p.cid)})})))")
        u, a = (lambda t: {"r": "u", "t": t, "at": ""}), (lambda t: {"r": "a", "t": t, "at": ""})
        rec = [u("네"), a("좋아요")]
        old30 = [a("말 %d" % i) for i in range(29)] + [u("네")]
        cases = [
            # 「네」 once: the old 「네」 does not take it away; its own line does
            {"base": rec, "pend": [{"cid": "p1", "t": "네"}], "reads": [rec, rec + [u("네")]]},
            # 「네」 twice: one record line each, in the order sent; the second stays until its own line
            {"base": rec, "pend": [{"cid": "p1", "t": "네"}, {"cid": "p2", "t": "네"}], "reads": [rec + [u("네")], rec + [u("네")], rec + [u("네"), a("예"), u("네")]]},
            # a picture alone: an old [Image #1] line does not take it away
            {"base": [u("[Image #1]"), a("봤습니다")], "pend": [{"cid": "p1", "t": "", "pics": ["uploads/20270101-1-ab.png"]}],
             "reads": [[u("[Image #1]"), a("봤습니다")], [u("[Image #1]"), a("봤습니다"), u("[Image #1]")]]},
            # the window of the last 30 moved on (the oldest left) with no new line; then the line comes
            {"base": old30, "pend": [{"cid": "p1", "t": "네"}], "reads": [old30[2:], old30[3:] + [u("네")]]},
            # sent before any record was read (the read failed): the first record has it, counted from its end
            {"base": None, "pend": [{"cid": "p1", "t": "표를 고쳐 주세요"}], "reads": [rec + [u("표를 고쳐 주세요")]]},
            # sent before any record was read: while it is still going (보내는 중) it keeps no base, so the record that
            # already has it is not taken for its base (it would never leave, marked 「기록에 아직 없음」)
            {"base": None, "states": ["sending", "sent"], "pend": [{"cid": "p1", "t": "표를 고쳐 주세요"}], "reads": [rec + [u("표를 고쳐 주세요")]] * 2},
            # sent before any record was read, and the first record does not have it: that record is its base
            {"base": None, "pend": [{"cid": "p1", "t": "표를 고쳐 주세요"}], "reads": [rec, rec, rec + [u("표를 고쳐 주세요")]]},
            # two lines written the other way round: both found, each record line taken once
            {"base": rec, "pend": [{"cid": "p1", "t": "가나다"}, {"cid": "p2", "t": "라마바"}], "reads": [rec + [u("라마바"), u("가나다")]]},
        ]
        out = subprocess.run([node, "-e", code, os.path.join(SRC, "kinds.js"), json.dumps(cases, ensure_ascii=False)], capture_output=True, text=True)
        got = json.loads(out.stdout or "null")
        self.assertIsNotNone(got, out.stderr)
        self.assertEqual(got, [[["p1"], []], [["p2"], ["p2"], []], [["p1"], []], [["p1"], []], [[]], [["p1"], []], [["p1"], ["p1"], []], [[]]])

    def test_session_window_named_in_the_list_must_be_the_one_checked(self):
        """Review 218 (second) #1: a window the list names for a session (an older list) that is not the window Orca shows
        the session in now gets nothing: it is a shell since the session went on elsewhere."""
        oid, now = "dddd1111-2222-3333-4444-555566667777", int(time.time() * 1000)
        agents = json.load(open(os.path.join(self.fake, "orca.json")))["agents"]
        self.orca(agents=agents + [{"orcaSessionId": oid, "kind": "terminal", "terminalHandle": "term_old", "paneKey": "tA:l1", "worktreeId": "r::" + self.proj,
                                    "workspace": "w", "title": "세션", "updatedAt": now, "state": "done"}],
                  terms=[{"handle": "term_old", "tabId": "tA", "leafId": "l1"}, {"handle": "term_new", "tabId": "tB", "leafId": "l2"}], moved={oid: "tB:l2"})
        self.orca_board([])
        me, js = f"http://127.0.0.1:{self.port}", "application/json"
        for _ in range(100):
            r, out = self.ask("/session-talk?id=" + oid)
            if r.status == 200 and json.loads(out).get("listed"):
                break
            time.sleep(0.1)
        r, out = self.ask("/session-say", data=json.dumps({"id": oid, "text": "ls"}).encode(), Origin=me, Content_Type=js)
        self.assertEqual((r.status, json.loads(out)["ok"]), (200, False))
        self.assertFalse(os.path.exists(os.path.join(self.fake, "typed")), "옛 창에 글이 들어감")

    def test_card_room_words_never_go_into_a_window_without_its_agent(self):
        """Review 218 (second) #2: a card room's words are typed into the worker's terminal only while Orca shows an agent
        in it; a window left without its agent gets nothing, and the lead gets the words."""
        now = int(time.time() * 1000)
        s = json.load(open(os.path.join(self.fake, "orca.json")))
        worker = {"orcaSessionId": "wrk-3333", "kind": "terminal", "paneKey": "tW:l1", "worktreeId": "r::" + self.proj, "workspace": "w", "title": "팀원", "updatedAt": now, "state": "working"}
        self.orca(agents=s["agents"] + [worker], terms=[{"handle": "term_w1", "tabId": "tW", "leafId": "l1"}],
                  workers=[dict(s["workers"][0], terminal="term_w1")])
        say, sent = self.orca_board([{"no": 1, "title": "t", "state": "run", "dispatch": ["ctx_1"]}])
        typed = lambda: [json.loads(l) for l in open(os.path.join(self.fake, "typed"))] if os.path.exists(os.path.join(self.fake, "typed")) else []
        self.assertEqual(say({"no": 1, "text": "그냥 말", "cid": "c0"}), 204)
        self.assertEqual([a[a.index("--terminal") + 1] for a in typed()], ["term_w1"])
        self.orca(agents=s["agents"])  # the worker's agent ended; its window stays
        self.assertEqual(say({"no": 1, "text": "또 말", "cid": "c1"}), 204)
        self.assertEqual(len(typed()), 1, "에이전트 없는 창에 글이 들어감")
        self.assertEqual(sent()[-1][sent()[-1].index("--to") + 1], "orca_session_id:lead-1111")

    def test_decision_page_of_a_question_is_counted_once(self):
        """Review 218 #4 (6 in the mail): a decision page that is a card question's compare page (asks, answered or not)
        is not counted again on its own; one no card names is."""
        self.start({})
        feat = os.path.join(self.home, "features")
        open(os.path.join(feat, "d.html"), "w").write('<meta name="jy-kind" content="decision"><title>안 고르기</title>')
        st = os.path.join(self.board, "status.json")
        pages = lambda: json.loads(self.ask("/decisions")[1])["pages"]
        self.assertEqual([p["name"] for p in pages()], ["d.html"])
        json.dump({"items": [{"no": 1, "title": "t", "state": "wait", "asks": [{"id": "a", "q": "어느 안?", "compare": "/f/d.html"}]}]}, open(st, "w"))
        self.assertEqual(pages(), [])

    def test_board_answer_in_a_session_room_goes_to_the_lead(self):
        """Review 218 #1 in a real page (orca mode, agent-browser): 답 쓰기 (from the 결정함) while a session's room is open
        sends the answer to the lead, not into the session's window; a session that takes no words still lets it go."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        oid, mute, now = "bbbb1111-2222-3333-4444-555566667777", "cccc1111-2222-3333-4444-555566667777", int(time.time() * 1000)
        agents = json.load(open(os.path.join(self.fake, "orca.json")))["agents"]
        self.orca(agents=agents + [{"orcaSessionId": oid, "kind": "terminal", "paneKey": "tX:l1", "worktreeId": "r::" + self.proj,
                                    "workspace": "w", "title": "세션", "updatedAt": now, "state": "done"},
                                   {"orcaSessionId": mute, "kind": "chat", "worktreeId": "r::" + self.proj, "workspace": "w", "title": "창 없는 세션", "updatedAt": now, "state": "done"}])
        say, sent = self.orca_board([{"no": 1, "title": "t", "state": "wait", "asks": [{"id": "a", "q": "a 색은?"}, {"id": "b", "q": "b 이름은?"}]}])
        typed = lambda: [json.loads(l) for l in open(os.path.join(self.fake, "typed"))] if os.path.exists(os.path.join(self.fake, "typed")) else []
        to = lambda a: a[a.index("--to") + 1]
        sess = f"wbsess-{self.port}"
        run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
        js = lambda code: run("eval", code).strip('"')
        self.addCleanup(run, "close")
        def until(code, what, n=40):
            for _ in range(n):
                if js(code) == "true":
                    return
                time.sleep(0.5)
            self.fail(what)
        def sends(n, what):
            for _ in range(20):
                if len(sent()) >= n:
                    return sent()[n - 1]
                time.sleep(0.5)
            self.fail(what)
        # the 결정함's 답 쓰기 button for a question, pressed while the session's room is open
        reply = lambda k: js("(function(){var b=document.createElement('button');b.dataset.reply=" + json.dumps(k) + ";document.getElementById('chMineList').appendChild(b);b.click();b.remove()})();1")
        write = lambda w: js("(function(){var x=document.getElementById('chText');x.value=" + json.dumps(w) + ";x.dispatchEvent(new Event('input'));document.getElementById('chSend').click()})();1")
        run("open", f"http://127.0.0.1:{self.port}/")
        until("typeof sayTarget==='function'&&!!(window.LIVE&&LIVE.rooms!==undefined)", "현황판이 안 열림")
        js("sayTarget(" + json.dumps("s:" + oid) + ");1")
        until("document.getElementById('chText').placeholder.indexOf('세션에 보낼 말')>=0", "세션 방으로 안 보임")
        reply("1|a")
        until("!document.getElementById('chReply').hidden", "답 띠가 안 보임")
        # while the answer is written the box says it goes to the 팀장; × gives the session back at once
        self.assertEqual(js("document.getElementById('chTo').textContent.indexOf('팀장')>=0&&document.getElementById('chText').placeholder"), "답을 쓰세요")
        js("document.querySelector('#chReply [data-unreply]').click();1")
        self.assertEqual(js("String(document.getElementById('chText').placeholder.indexOf('세션에 보낼 말')>=0&&document.getElementById('chTo').textContent.indexOf('팀장')<0)"), "true")
        reply("1|a")
        write("파랑으로")
        self.assertEqual(to(sends(1, "답이 팀장에게 안 감")), "orca_session_id:lead-1111")
        self.assertEqual(typed(), [], "답이 세션 창에 들어감")
        # a session that takes no words (no Orca window): the answer is still written and goes
        js("sayTarget(" + json.dumps("s:" + mute) + ");1")
        until("document.getElementById('chText').disabled", "보낼 수 없는 세션인데 칸이 열림")
        reply("1|b")
        until("!document.getElementById('chText').disabled", "답 쓰기인데 칸이 닫힘")
        self.assertNotIn("보낼 수 없습니다", js("document.getElementById('chHint')?document.getElementById('chHint').textContent:''"))
        # the lead's window does not take it: the session's room says so under its box, with 다시 보내기
        self.orca(off=True)
        write("이름은 가")
        until("!!document.querySelector('#chLog .sans.bad [data-retry]')", "못 간 답이 세션 방에 안 보임")
        self.orca(off=False)
        js("document.querySelector('#chLog .sans.bad [data-retry]').click();1")
        self.assertEqual(to(sends(2, "말 못 받는 세션 방에서 답이 안 감")), "orca_session_id:lead-1111")
        until("!document.querySelector('#chLog .sans')", "간 답의 알림이 남음")
        self.assertEqual(typed(), [])

    def test_board_answer_that_did_not_go_goes_again(self):
        """Review 207b #1: a delivery that runs past its time limit, or a delivery command that cannot run, is a failure the
        page shows (502, a failed line with 다시 보내기); 다시 보내기 with the same cid then really goes to the lead."""
        say, sent = self.orca_board([{"no": 1, "title": "t", "state": "wait", "asks": [{"id": "a", "q": "색은?"}, {"id": "b", "q": "이름은?"}]}], BOARD_SEND_WAIT="1")
        slow = os.path.join(self.fake, "slow")
        open(slow, "w").write("4")  # the lead's window takes longer than the limit
        a = {"no": 1, "text": "결정 A(가)", "act": "A", "answer": True, "to": "lead", "pick": {"v": "A", "label": "가"}, "ask": "a", "q": "색은?", "cid": "c1"}
        self.assertEqual(say(a), 502)
        fail = json.load(open(os.path.join(self.board, "feed.json")))["1"][-1]
        self.assertEqual((fail.get("fail"), fail.get("cid"), fail.get("again", {}).get("ask")), (True, "c1", "a"), fail)
        os.remove(slow)
        self.assertEqual(say(a), 204)  # 다시 보내기: the same cid
        self.assertEqual([x[x.index("--to") + 1] for x in sent()], ["orca_session_id:lead-1111"])
        orca = os.path.join(self.dir, "bin", "orca")
        os.chmod(orca, 0o644)  # the delivery command cannot run
        b = dict(a, ask="b", q="이름은?", cid="c2")
        self.assertEqual(say(b), 502)
        os.chmod(orca, 0o755)
        self.assertEqual(say(b), 204)
        self.assertEqual(len(sent()), 2, sent())

    def test_board_answers_side_by_side_are_told_apart(self):
        """Review 207b, later 1 · 2 · 3 · 4: two questions with the same words take one answer each; an answer still on its
        way is 「going」, not 「went」 (the page shows it again if it fails); the same press on a question written again in
        the same place goes; an older page's answer that names no question settles none of a card's asks."""
        say, sent = self.orca_board([{"no": 1, "title": "t", "state": "wait", "asks": [{"id": "a", "q": "같은 말?"}, {"id": "b", "q": "같은 말?"}, {"id": "c", "q": "색은?", "options": []}]},
                                     {"no": 2, "title": "u", "state": "wait", "asks": [{"id": "x", "q": "가?"}]}])
        open(os.path.join(self.fake, "slow"), "w").write("2")
        pick = lambda v, cid, ask, q: {"no": 1, "text": f"결정 {v}", "act": v, "answer": True, "to": "lead", "pick": {"v": v}, "ask": ask, "q": q, "cid": cid}
        import threading
        def both(x, y):
            out = {}
            ts = [threading.Thread(target=lambda b=b: out.__setitem__(b["cid"] + str(id(b)), say(b))) for b in (x, y)]
            ts[0].start()
            time.sleep(0.5)
            ts[1].start()
            [t.join() for t in ts]
            return list(out.values())
        got = both(pick("A", "c1", "a", "같은 말?"), pick("B", "c2", "b", "같은 말?"))
        self.assertEqual(sorted(map(str, got)), ["204", "204"], got)  # (1) one answer each
        got = both(pick("A", "c3", "c", "색은?"), pick("B", "c4", "c", "색은?"))
        self.assertIn((409, {"why": "going", "cid": "c3"}), got, got)  # (2) the first is still on its way
        os.remove(os.path.join(self.fake, "slow"))
        self.assertEqual(len(sent()), 3, sent())
        # (3) 「추천대로 해」 again on a question written again in the same place within 20 seconds
        rec = lambda cid, q: {"no": 2, "text": "", "act": "추천대로 해", "answer": True, "to": "lead", "ask": "x", "q": q, "cid": cid}
        self.assertEqual(say(rec("c5", "가?")), 204)
        st = json.load(open(os.path.join(self.board, "status.json")))
        st["items"][1]["asks"][0]["q"] = "나?"
        json.dump(st, open(os.path.join(self.board, "status.json"), "w"))
        self.assertEqual(say(rec("c6", "나?")), 204)
        self.assertEqual(len(sent()), 5, sent())
        self.assertEqual([x.get("decide") for x in json.load(open(os.path.join(self.board, "feed.json")))["2"]], ["가?", "나?"])
        # (4) an older page: no question named, on a card with asks: the words go, no question is settled
        self.assertEqual(say({"no": 2, "text": "", "act": "추천대로 해"}), 204)
        last = json.load(open(os.path.join(self.board, "feed.json")))["2"][-1]
        self.assertEqual((last.get("decide"), last.get("ask")), (None, None), last)
        self.assertEqual(len(sent()), 6, sent())

    def test_board_page_written_answer_stays_an_answer(self):
        """Review 207b #2 · #3 in a real page of a card room whose worker takes the talk (orca mode, agent-browser): words
        written with 답 쓰기 stay that question's answer across another room; a question changed while writing, or an answer
        refused (409), keeps the band (「질문이 바뀌었습니다」) and sends nothing until a new question is picked or × is
        pressed; a pick in the pictures side by side, or on a button drawn before the question changed, sends nothing."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        two = [{"v": "A", "label": "가"}, {"v": "B", "label": "나"}]
        pics = []
        for n in ("x", "y"):
            pics.append(f"uploads/20260101-000000-0000000{'1' if n == 'x' else '2'}.png")
            open(self.mk(os.path.join(self.board, pics[-1])), "wb").write(b"\x89PNG\r\n\x1a\n" + b"0" * 32)
        asks = [{"id": "a", "q": "a 색은?"}, {"id": "b", "q": "b 이름은?"}, {"id": "c", "q": "c 글씨는?"},
                {"id": "d", "q": "d 그림은 어느 안으로 할까요?", "options": [dict(o, img=pics[i]) for i, o in enumerate(two)]},
                {"id": "e", "q": "e 단추는 어느 안으로 할까요?", "options": two}, {"id": "f", "q": "f 줄은 어느 안으로 할까요?", "options": two}]
        say, sent = self.orca_board([{"no": 1, "title": "t", "state": "run", "dispatch": ["ctx_1"], "asks": asks},
                                     {"no": 2, "title": "u", "state": "wait"}])
        st = os.path.join(self.board, "status.json")
        def ask_q(i, q):
            d = json.load(open(st))
            d["items"][0]["asks"][i]["q"] = q
            json.dump(d, open(st, "w"))
        fp = os.path.join(self.board, "feed.json")
        feed = lambda: json.load(open(fp)).get("1", []) if os.path.exists(fp) else []
        to = lambda a: a[a.index("--to") + 1]
        sess = f"wbtest-{self.port}"
        run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
        js = lambda code: run("eval", code).strip('"')
        self.addCleanup(run, "close")
        def until(code, what, n=40):
            for _ in range(n):
                if js(code) == "true":
                    return
                time.sleep(0.5)
            self.fail(what)
        def sends(n, what):  # the server writes a send once the delivery ends
            for _ in range(20):
                if len(sent()) >= n:
                    return sent()[n - 1]
                time.sleep(0.5)
            self.fail(what)
        write = lambda w: js("(function(){var x=document.getElementById('chText');x.value=" + json.dumps(w) + ";x.dispatchEvent(new Event('input'));document.getElementById('chSend').click()})();1")
        band = lambda: js("document.getElementById('chReply').hidden?'':document.getElementById('chReply').textContent")
        run("open", f"http://127.0.0.1:{self.port}/")
        until("!!document.querySelector('#chAsk .dzb')", "정할 것 띠가 안 보임")
        js("sayTarget(1);1")
        until("document.getElementById('chText').placeholder.indexOf('1번 팀원에게')>=0", "팀원 방으로 안 보임")
        # (A) 답 쓰기, another room and back: still that question's answer, to the lead
        js("document.querySelector('#chAsk [data-reply=\"1|a\"]').click();sayTarget(2);sayTarget(1);1")
        self.assertIn("a 색은?", band())
        write("파랑으로 해 주세요")
        self.assertEqual(to(sends(1, "답이 안 감")), "orca_session_id:lead-1111")
        self.assertEqual([x.get("decide") for x in feed() if x.get("cid")][-1:], ["a 색은?"])
        # (B) the question changes while writing: the band says so and nothing goes until the new one is picked
        js("(function(){document.querySelector('#chAsk [data-reply=\"1|b\"]').click();var x=document.getElementById('chText');x.value='길게';x.dispatchEvent(new Event('input'))})();1")
        ask_q(1, "b 이름은 무엇으로?")
        until("(document.querySelector('#chAsk [data-dz=\"1|b\"] .dq')||{}).textContent==='b 이름은 무엇으로?'", "바뀐 질문이 안 보임", 60)
        self.assertIn("질문이 바뀌었습니다", band())
        js("document.getElementById('chSend').click();1")
        time.sleep(2)
        self.assertEqual(len(sent()), 1, sent())
        js("document.querySelector('#chAsk [data-reply=\"1|b\"]').click();document.getElementById('chSend').click();1")
        self.assertEqual(to(sends(2, "새 질문의 답이 안 감")), "orca_session_id:lead-1111")
        self.assertEqual([x.get("decide") for x in feed() if x.get("cid")][-1:], ["b 이름은 무엇으로?"])
        # (C) refused (409): the words and the band come back; nothing goes until ×, then the words go as plain words
        js("document.querySelector('#chAsk [data-reply=\"1|c\"]').click();var F=window.fetch;window.fetch=function(u){if(u==='say'){window.fetch=F;"
           "return Promise.resolve(new Response(JSON.stringify({why:'changed'}),{status:409,headers:{'Content-Type':'application/json'}}))}return F.apply(this,arguments)};1")
        write("크게")
        until("document.getElementById('chText').value==='크게'", "거절된 글이 칸에 안 돌아옴", 10)
        self.assertIn("질문이 바뀌었습니다", band())
        js("document.getElementById('chSend').click();1")
        time.sleep(2)
        self.assertEqual(len(sent()), 2, sent())
        js("document.querySelector('#chReply [data-unreply]').click();document.getElementById('chSend').click();1")
        self.assertEqual(to(sends(3, "× 뒤 말이 안 감")), "dispatch:ctx_1")
        # (D) pictures side by side, the question changed while it was open: the pick sends nothing and says why
        js("document.querySelector('.dzside[data-side=\"1|d\"]').click();1")
        until("!!document.querySelector('.chat-side [data-spick=\"A\"]')", "크게 보기 창이 안 열림", 10)
        ask_q(3, "d 새 그림 질문은 어느 안으로 할까요?")
        until("(document.querySelector('#chAsk [data-dz=\"1|d\"] .dq')||{}).textContent.indexOf('새 그림')>=0", "바뀐 그림 질문이 안 보임", 60)
        js("document.querySelector('.chat-side [data-spick=\"A\"]').click();1")
        # (E) a button drawn before the question changed (the page knows the new words, the tray is not drawn again yet)
        js("(function(){var q=last.items[0].asks.filter(function(x){return x.id==='e'})[0];q.q='e 새 단추 질문은 어느 안으로 할까요?';"
           "document.querySelector('#chAsk .dzb[data-k=\"1|e\"][data-pick=\"A\"]').click()})();1")
        ask_q(4, "e 새 단추 질문은 어느 안으로 할까요?")
        time.sleep(7)
        self.assertEqual(len(sent()), 3, sent())
        self.assertEqual([x.get("decide") for x in feed() if "새 " in str(x.get("decide"))], [])  # neither new question was answered
        stale = lambda k: js(f"(document.querySelector('#chAsk [data-dz=\"{k}\"] .dzstale')||{{}}).textContent||''")
        self.assertIn("질문이 바뀌었습니다", stale("1|d"))
        self.assertIn("질문이 바뀌었습니다", stale("1|e"))
        # (F) another page's answer to it is on its way (409 going): hidden here, and shown again when that one fails
        js("var F=window.fetch;window.fetch=function(u){if(u==='say'){window.fetch=F;return Promise.resolve(new Response(JSON.stringify({why:'going',cid:'cz'}),"
           "{status:409,headers:{'Content-Type':'application/json'}}))}return F.apply(this,arguments)};document.querySelector('#chAsk .dzb[data-k=\"1|f\"][data-pick=\"A\"]').click();1")
        until("!document.querySelector('#chAsk [data-dz=\"1|f\"]')&&document.getElementById('chHint').textContent.indexOf('보내는 중')>=0", "가는 중인 답의 질문이 숨지 않음", 20)
        d = json.load(open(fp))
        d["1"].append({"id": "say-x-cz", "cid": "cz", "at": "2026-12-31T23:00:00", "dir": "사용자 → 팀장", "kind": "결정", "subject": "결정 A(가) (팀장 창에 못 보냄)", "fail": True})
        json.dump(d, open(fp, "w"), ensure_ascii=False)
        until("!!document.querySelector('#chAsk [data-dz=\"1|f\"]')", "다른 창의 답이 실패한 뒤 질문이 다시 안 나옴", 40)
        # (G) the recipient's × and back: the words written there are still that question's answer (review 207c)
        js("(function(){document.querySelector('#chAsk [data-reply=\"1|f\"]').click();var x=document.getElementById('chText');x.value='그대로';x.dispatchEvent(new Event('input'));"
           "document.getElementById('chToX').click();sayTarget(1)})();1")
        self.assertEqual(js("document.getElementById('chText').value"), "그대로")
        self.assertIn("f 줄은", band())

    def test_board_words_that_got_in_but_timed_out(self):
        """Review 207c, later 1 · 2: the words got into the window but the command ran past its limit. That is 「갔는지 모름」:
        words for the room's worker are not passed to the lead as well, the line says it could not check, and 다시 보내기
        says 「다시 보냄」 to whoever gets it."""
        say, sent = self.orca_board([{"no": 1, "title": "t", "state": "run", "dispatch": ["ctx_1"], "asks": [{"id": "a", "q": "색은?"}]}], BOARD_SEND_WAIT="1")
        late = os.path.join(self.fake, "slow-after")
        open(late, "w").write("3")
        to = lambda a: a[a.index("--to") + 1]
        last = lambda: json.load(open(os.path.join(self.board, "feed.json")))["1"][-1]
        self.assertEqual(say({"no": 1, "text": "그냥 말", "cid": "c1"}), 502)
        self.assertEqual([to(x) for x in sent()], ["dispatch:ctx_1"])  # not to the lead as well
        x = last()
        self.assertEqual((x.get("fail"), x.get("unknown"), x.get("dir"), x["subject"]), (True, True, "사용자 → 팀원", "그냥 말 (팀원에게 갔는지 모름)"), x)
        a = {"no": 1, "text": "결정 A(가)", "act": "A", "answer": True, "to": "lead", "pick": {"v": "A", "label": "가"}, "ask": "a", "q": "색은?", "cid": "c2"}
        self.assertEqual(say(a), 502)
        x = last()
        self.assertEqual((x.get("unknown"), x["subject"]), (True, "결정 A(가) (팀장 창에 갔는지 모름)"), x)
        os.remove(late)
        self.assertEqual(say(dict(x["again"], no=1, cid="c2", text="결정 A(가)")), 204)  # 다시 보내기
        self.assertEqual(len(sent()), 3, sent())
        m = sent()[-1]
        self.assertIn("다시 보냄", m[m.index("--subject") + 1])
        self.assertIn("다시 보냄", m[m.index("--body") + 1])
        self.assertEqual(say({"no": 1, "text": "또 다른 말", "cid": "c3"}), 204)  # a first send says nothing of it
        self.assertNotIn("다시 보냄", sent()[-1][sent()[-1].index("--body") + 1])

    def test_board_page_written_words_wait_for_a_held_pick(self):
        """Review 207c: words written with 답 쓰기, then a press on the same question, then Enter within the five seconds:
        the words do not go (the held pick is the answer), the page says so, and the words stay in the box."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        self.asks_board([{"no": 1, "title": "t", "state": "wait", "asks": [{"id": "a", "q": "a 제목은 어느 안으로 할까요?", "options": [{"v": "A", "label": "가"}, {"v": "B", "label": "나"}]}]}])
        fp = os.path.join(self.board, "feed.json")
        feed = lambda: json.load(open(fp)).get("1", []) if os.path.exists(fp) else []
        sess = f"wbtest-{self.port}"
        run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
        js = lambda code: run("eval", code).strip('"')
        self.addCleanup(run, "close")
        run("open", f"http://127.0.0.1:{self.port}/")
        for _ in range(60):
            if js("!!document.querySelector('#chAsk .dzb')") == "true":
                break
            time.sleep(0.5)
        js("sayTarget(1);document.querySelector('#chAsk [data-reply=\"1|a\"]').click();var x=document.getElementById('chText');x.value='제목은 더 크게';x.dispatchEvent(new Event('input'));"
           "document.querySelector('#chAsk .dzb[data-k=\"1|a\"][data-pick=\"A\"]').click();document.getElementById('chSend').click();1")
        self.assertIn("고른 답을 보내는 중", js("document.getElementById('chHint').textContent"))
        self.assertEqual(js("document.getElementById('chText').value"), "제목은 더 크게")
        for _ in range(30):  # the held pick goes after five seconds
            if [x for x in feed() if x.get("decide")]:
                break
            time.sleep(0.5)
        time.sleep(1)
        self.assertEqual([(x.get("pick") or {}).get("v") for x in feed() if not x.get("fail")], ["A"], feed())

    def test_board_held_answer_goes_once(self):
        """In a real page (agent-browser): a press goes after five seconds, once; 되돌리기 keeps it back; reloading or
        leaving the page sends it at once, and the next page does not send it again."""
        ab = shutil.which("agent-browser", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not ab:
            self.skipTest("agent-browser 없음")
        qs = {c: f"{c} 질문은 어느 안으로 할까요?" for c in "abcd"}
        self.asks_board([{"no": 1, "title": "t", "state": "wait", "asks": [{"id": c, "q": q, "options": [{"v": "A", "label": "가"}, {"v": "B", "label": "나"}]} for c, q in qs.items()]}])
        sess = f"wbtest-{self.port}"
        run = lambda *a: subprocess.run([ab, "--session", sess, *a], capture_output=True, text=True, timeout=60).stdout.strip()
        self.addCleanup(run, "close")
        page = f"http://127.0.0.1:{self.port}/"
        def ready():
            for _ in range(60):
                if run("eval", "!!document.querySelector('#chAsk .dzb')") == "true":
                    return
                time.sleep(0.5)
            self.fail("정할 것 띠가 안 보임")
        sent = lambda c: sum(1 for x in json.load(open(os.path.join(self.board, "feed.json"))).get("1", []) if x.get("decide") == qs[c]) if os.path.exists(os.path.join(self.board, "feed.json")) else 0
        press = lambda c: run("eval", f"document.querySelector('#chAsk .dzb[data-k=\"1|{c}\"][data-pick=\"B\"]').click();1")
        def arrives(c, n=30):  # a held answer goes after five seconds; a loaded machine may take a little longer
            for _ in range(n):
                if sent(c):
                    return
                time.sleep(0.5)
        run("open", page)
        ready()
        press("a")
        run("eval", "document.querySelector('#chAsk [data-undo=\"1|a\"]').click();1")  # 되돌리기
        press("b")  # left to run out
        time.sleep(5)
        arrives("b")
        self.assertEqual((sent("a"), sent("b")), (0, 1))
        press("c")
        run("eval", "location.reload();1")  # reloaded while held: goes at once
        arrives("c", 8)
        self.assertEqual(sent("c"), 1, "c")
        ready()
        press("d")
        run("open", "about:blank")  # the page closed while held
        arrives("d", 8)
        self.assertEqual(sent("d"), 1, "d")
        run("open", page)
        ready()
        time.sleep(6.5)  # the next page sends nothing again
        self.assertEqual([sent(c) for c in "abcd"], [0, 1, 1, 1])
        self.assertEqual(run("eval", "document.querySelector('#chAsk .ah').textContent.trim()").strip('"'), "정할 것 1접기")

    def test_terminal_puts_without_running(self):
        self.start({"terminal": True, "terminal_cwd": self.proj})
        open(os.path.join(self.home, ".zshrc"), "w").write("PS1='> '\n")
        secret = self.allowed()
        p = Page(self.term, secret)
        f = lambda n: os.path.join(self.proj, n)
        # breaking out of the paste (ESC[201~, C1 CSI) and a carriage return: all of it stays on the input line
        self.assertEqual(p.put("touch one\x1b[201~\r\x9b201~touch two\r\ntouch three\n\n"), "")
        time.sleep(1.5)
        self.assertEqual([n for n in os.listdir(self.proj) if n[0] == "t" or n == "one"], [])
        p.send(b"\x03")
        self.assertEqual(p.put("touch four\ntouch 다섯\n"), "")
        time.sleep(1)
        self.assertFalse(os.path.exists(f("four")))
        p.send(b"\r")
        p.until(lambda _: os.path.exists(f("four")) and os.path.exists(f("다섯")))
        # a running command, and a hidden question, do not get it
        p.send(b"sleep 30\r")
        time.sleep(1)
        self.assertEqual(p.put("touch six"), "busy")
        p.send(b"\x03")
        time.sleep(0.5)
        p.send(b"read -s 'pw?ask '; echo got-${#pw}\r")
        p.until(lambda p: p.out.count(b"ask ") > 1)
        self.assertEqual(p.put("touch six"), "busy")
        p.send(b"SECRET-9137\r")
        p.until(lambda p: b"got-11" in p.out)
        self.assertNotIn(b"SECRET-9137", p.out)
        # a big output arrives whole; a new size reaches the shell; a page that comes back finds the same shell
        p.send(b"seq 1 200000; echo MARK-$((40+2))\r")
        p.until(lambda p: b"MARK-42" in p.out[-300:], 40)
        self.assertIn(b"\r\n199999\r\n200000\r\n", p.out)
        p.send({"t": "size", "cols": 91, "rows": 33})
        p.send(b"stty size; V=kept\r")
        p.until(lambda p: b"33 91" in p.out)
        p.close()
        q = Page(self.term, secret, {"id": p.notes[0]["id"]}).until(lambda q: b"33 91" in q.out)
        q.send(b"echo V-$V; exit\r")
        q.until(lambda q: b"V-kept" in q.out and q.notes[-1]["t"] == "end")
        self.assertEqual(Page(self.term, secret, {"id": p.notes[0]["id"], "only": True}).until(lambda q: q.notes).notes[0]["t"], "none")
        # nothing of it is written in the board's folder
        for d, _, names in os.walk(self.board):
            for n in names:
                data = open(os.path.join(d, n), "rb").read()
                for w in (b"SECRET-9137", b"MARK-42", b"V-kept", secret.encode()):
                    self.assertFalse(w in data and n != "setup-test.py", (d, n))

    def test_terminal_shell_ends_after_the_page(self):
        code = ("import sys,time;sys.path.insert(0,sys.argv[1]);import terminal as t;t.KEEP=1;s=t.Shell('/',80,24);t.SHELLS[s.id]=s;time.sleep(5);"
                "print(s.dead, s.proc.poll() is not None, len(t.SHELLS))")
        self.assertEqual(subprocess.run([sys.executable, "-c", code, SRC], capture_output=True, text=True, env=self.env).stdout.split(), ["True", "True", "0"])


class Steps(New):
    """Which step a card is on: what its PR, its worker and the lead really did, never a guess from words."""

    PRE = """
import json, sys, server as s
s.ME = "Kim"
PRS, RUNS, MAIL, NOTE, PIPES, LIVE, ASKED = {}, {}, [], {}, [], [], []
def fake(*c):
    if "query" in c and "prs" in c: return [dict(PRS[n], id=n) for n in PRS if PRS[n]["state"] == "OPEN"]
    if "pipeline" in c: return PIPES
    if "get" in c: n = int(c[c.index("-r") + 2]); [f(n) for f in ASKED]; return dict(PRS[n], id=n, _statuses=RUNS.get(n, []))
    if "inbox" in c: return {"result": {"messages": MAIL}}
    if "worker-show" in c: return {"result": NOTE.get(c[c.index("--dispatch") + 1], {})}
    if "worker-list" in c: return {"result": {"workers": []}}
    return {"result": {}} if c[0] == s.ORCA else []
s.sh_json = fake
s.git = lambda path, *a: path.rsplit("/", 1)[-1]  # a folder is named after its branch here
def z(t): return "2026-05-0" + t + ":00+00:00"  # z("1T10:00")
def l(t): return s.local_time(z(t))
def pr(n, state="OPEN", dest="develop", at="1T00:00"): PRS[n] = {"title": "t", "state": state, "author": {"display_name": "Kim"}, "updated_on": z(at), "destination": {"branch": {"name": dest}}, "source": {"branch": {"name": "b%d" % n}, "commit": {"hash": "h%d" % n}}}
def run(n, no, at, state="SUCCESSFUL"): RUNS[n] = [{"key": "k", "state": state, "url": "x/%d" % no, "created_on": z(at), "updated_on": z(at), "commit": {"hash": "h%d" % n}}]
def note(text, at): NOTE["d1"] = {"progress": text, "progressUpdatedAt": z(at)}
def mail(typ, subject, at, mine=False): MAIL.append({"id": "m%d" % len(MAIL), "sequence": len(MAIL), "type": typ, "subject": subject, "created_at": z(at), "from_handle": "lead" if mine else "dispatch:d1", "to_handle": "dispatch:d1" if mine else "lead"})
def card(**kv): s.PHASE_SEEN.clear(); s.write_json(s.STATUS, {"items": [dict({"no": 1, "title": "t", "state": "run", "dispatch": ["d1"], "since": l("1T00:00")}, **kv)]})
def edit(**kv): d = json.load(open(s.STATUS)); d["items"][0].update(kv); s.write_json(s.STATUS, d)
def it(): return json.load(open(s.STATUS))["items"][0]
def go():
    s.sync_mail(); s.sync_notes(); live = {"prs": [], "pipes": [], "workers": LIVE}; s.collect_bb(live); s.sync_cards(live)
    assert live["ok"] if "ok" in live else True
    SEEN.append(it()); return s.stage_of(it())
SEEN = []
"""

    def steps(self, code):
        """What the code prints; every card it went through must also be on the same step on the pages (kinds.js)."""
        json.dump({"agents": "orca", "repo": "team/app", "run": "r", "envs": [{"branch": "develop", "name": "dev"}, {"branch": "release/", "name": "staging", "waits": True}]},
                  open(os.path.join(self.board, "config.json"), "w"))
        r = subprocess.run(["/usr/bin/python3", "-c", self.PRE + code + "\nprint(json.dumps([[x, s.stage_of(x)] for x in SEEN]))"], cwd=self.board, env=self.env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        out, seen = r.stdout.rstrip().rsplit("\n", 1)
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if node:
            js = ("global.window=global;global.location={href:'http://127.0.0.1:1/'};global.document={addEventListener(){},querySelectorAll(){return []},hidden:true};"
                  "const fs=require('fs'),K=require('vm').runInThisContext(fs.readFileSync('kinds.js','utf8')+';BoardKinds');"
                  "global.fetch=u=>Promise.resolve({ok:/^kinds/.test(u),json:()=>JSON.parse(fs.readFileSync('kinds.json'))});"
                  "K.load().then(()=>{console.log(JSON.stringify(JSON.parse(process.argv[1]).map(x=>K.where(x[0]))));process.exit()})")
            j = subprocess.run([node, "-e", js, seen], cwd=self.board, capture_output=True, text=True)
            self.assertEqual(j.returncode, 0, j.stderr)
            self.assertEqual(json.loads(j.stdout), [{"step": st, "checking": x["state"] == "ready"} for x, st in json.loads(seen)])
        return out.split("\n")

    def test_steps_an_old_check_does_not_undo_a_step_back(self):
        out = self.steps("""
card(phase="조사", pr=[7]); pr(7); run(7, 1, "1T10:00", "INPROGRESS"); print(go())
run(7, 1, "1T10:00"); note("[고치기] 검토에서 나온 것 고침", "1T11:00"); print(go()); print(go())
run(7, 2, "1T12:00", "INPROGRESS"); print(go())
edit(phase="고치기"); print(go()); print(go())          # the lead's own hand, without phase_at
run(7, 3, "1T13:00", "FAILED"); print(go())
""")
        self.assertEqual(out, ["검사", "고치기", "고치기", "검사", "고치기", "고치기", "고치기"])
        # a check that began before the step back, first seen after it
        out = self.steps("""
card(phase="고치기", phase_at=l("1T11:00"), pr=[7]); pr(7); run(7, 1, "1T10:59"); print(go()); print(go())
run(7, 2, "1T11:01"); print(go())
card(kind="screen", phase="고치기", phase_at=l("1T11:00")); pr(8); run(8, 5, "1T12:00"); edit(pr=[8]); print(go())
""")
        self.assertEqual(out, ["고치기", "고치기", "검사", "검사"])

    def test_steps_a_step_back_by_hand_waits_for_a_new_check(self):
        out = self.steps("""
import datetime
soon = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=5)).isoformat()
card(phase="검사", phase_at=l("1T09:00"), pr=[7]); pr(7); run(7, 1, "1T08:00"); print(go())
edit(phase="고치기"); print(go())
run(7, 2, "1T12:00"); print(go())                       # began long before the lead's edit
run(7, 3, "1T12:00"); RUNS[7][0]["created_on"] = soon; print(go())
""")
        self.assertEqual(out, ["검사", "고치기", "고치기", "검사"])

    def test_steps_merged_is_what_the_pr_says(self):
        out = self.steps("""
card(phase="검사", pr=[7]); pr(7); run(7, 1, "1T10:00")
note("dev 배포 전에 볼 것, 운영 자료도 봄", "1T11:00"); print(go())      # words of a worker
edit(short="develop 합침(#7) 할 차례, 운영은 다음"); print(go())       # or of the lead
pr(7, "MERGED"); print(go(), it()["short"].startswith("develop 합침(#7)"))
note("문서도 고침", "1T12:00"); print(go(), it()["short"])
note("[고치기] 다음 것", "1T12:30"); print(go())                        # new work after the merge
pr(8); edit(pr=[7, 8]); print(go())                                   # one more PR for the same card
""")
        self.assertEqual(out, ["검사", "검사", "합침 True", "합침 develop 합침(#7) · 문서도 고침", "고치기", "고치기"])

    def test_steps_every_pr_is_merged(self):
        out = self.steps("""
card(phase="검사", pr=[7, 8]); pr(7, "MERGED"); pr(8); print(go(), it()["state"])
pr(8, "MERGED"); print(go())
card(phase="검사", pr=[7, 8]); pr(8, "DECLINED"); print(go())          # given up: nothing to wait for
card(phase="검사", pr=[8]); print(go())
card(kind="tool", phase="검사", pr=[7, 9]); pr(9); print(go(), it()["state"])
pr(9, "MERGED"); print(go(), it()["state"])
card(phase="검사", pr=[10]); pr(10, "MERGED", "feature/x"); print(go()) # a feature's own work branch
pr(11, "MERGED", "release/v1", "2T00:00"); edit(pr=[10, 11]); print(go())         # and then the feature itself
""")
        self.assertEqual(out, ["검사 run", "합침", "합침", "검사", "검사 run", "끝남 done", "검사", "합침"])

    def test_steps_without_a_pr_only_the_lead_says_merged(self):
        out = self.steps("""
card(phase="검사"); note("develop 합침 끝, dev 배포 봄", "1T11:00"); print(go())
edit(short="검사 통과면 develop 합침"); print(go())
edit(short="develop 합침 · 다음 배포 기다림"); print(go())
note("문서 고침", "1T12:00"); print(go())
mail("worker_done", "끝", "1T13:00"); print(go(), it()["state"])
""")
        self.assertEqual(out, ["검사", "검사", "합침", "합침", "합침 ready"])

    def test_steps_an_order_does_not_take_the_card_back(self):
        out = self.steps("""
card(kind="screen", phase="허락", phase_at=l("1T10:00")); mail("handoff", "허락받음, 만들기", "1T11:00", True); print(go())
edit(phase="고치기"); mail("handoff", "한 가지 더", "1T12:00", True); print(go())
card(kind="branchfix", phase="푸시", phase_at=l("1T10:00")); mail("handoff", "푸시하세요", "1T13:00", True); print(go())
mail("status", "[고치기] 다시 고침", "1T14:00"); print(go())
""")
        self.assertEqual(out, ["허락", "고치기", "푸시", "고치기"])

    def test_steps_a_finished_worker_leaves_the_step(self):
        # the page side of it ({step, checking}) is compared in steps()
        out = self.steps("""
card(phase="고치기", pr=[7]); pr(7); mail("worker_done", "끝", "1T11:00"); print(go(), it()["state"], it()["phase"])
card(phase="검사", pr=[7]); pr(7, "MERGED", at="1T12:00"); print(go(), it()["state"])
mail("worker_done", "합쳤습니다", "1T13:00"); print(go(), it()["state"], it()["phase"])
card(phase="검사", state="ready", since=l("1T12:30"), pr=[7]); print(go(), it()["state"])   # ended after its merge: the lead has not looked yet
card(phase="검사", state="ready", since=l("1T11:30"), pr=[7]); print(go(), it()["state"])   # merged by the lead afterwards
""")
        self.assertEqual(out, ["고치기 ready 고치기", "합침 run", "합침 ready 검사", "합침 ready", "합침 run"])

    def test_steps_the_same_step_again_does_not_hide_a_check(self):
        out = self.steps("""
card(phase="고치기", phase_at=l("1T10:00"), pr=[7]); pr(7); run(7, 1, "1T11:00", "INPROGRESS"); note("[고치기] PR 열었습니다", "1T11:01"); print(go())
card(pr=[8]); pr(8); run(8, 1, "1T11:00"); mail("status", "[고치기] PR 열었습니다", "1T11:01"); print(go())   # no phase yet: 고치기 all the same
""")
        self.assertEqual(out, ["검사", "검사"])

    def test_steps_a_folder_of_several_cards(self):
        out = self.steps("""
def two(**a): s.write_json(s.STATUS, {"items": [dict({"no": 1, "title": "a", "state": "run", "dispatch": ["d1"], "since": l("1T00:00"), "phase": "검사"}, **a), {"no": 2, "title": "b", "state": "run", "dispatch": ["d2"], "since": l("1T00:00"), "phase": "고치기"}]})
def got(): go(); return [(x.get("pr") or [], s.stage_of(x)) for x in json.load(open(s.STATUS))["items"]]
def w(d, fin=False): return {"dispatch": d, "path": "/w/b8", "folder": "b8", "finished": fin}
pr(7, "MERGED"); pr(8)
two(pr=[7]); LIVE[:] = [w("d2"), w("d1", True)]; print(got())          # the ended worker of 1 still has its window
two(pr=[7]); LIVE[:] = [w("d2"), w("d1")]; print(got())                # both at work: the one started last
two(pr=[7]); LIVE[:] = [w("d1", True)]; print(got()[0])                # nobody at work there, and 1 is merged
two(); LIVE[:] = [w("d1", True)]; print(got()[0])                      # opened its PR and ended at once
""")
        self.assertEqual(out, ["[([7], '합침'), ([8], '고치기')]", "[([7], '합침'), ([8], '고치기')]", "([7], '합침')", "([8], '검사')"])

    # cards(...): cards 1, 2, … at work, worker d1 on card 1 and so on; w(...): a live worker of the one folder, whose branch is b8
    FOLDER = """
def cards(*xs): s.PHASE_SEEN.clear(); s.write_json(s.STATUS, {"items": [dict({"no": i, "title": "t", "state": "run", "phase": "고치기", "dispatch": ["d%d" % i], "since": l("1T00:00")}, **x) for i, x in enumerate(xs, 1)]})
def got(): go(); return [(x.get("pr") or [], s.stage_of(x)) for x in json.load(open(s.STATUS))["items"]]
def w(d, fin=False, **kv): return dict({"dispatch": d, "path": "/w/b8", "folder": "b8", "finished": fin}, **kv)
"""

    def test_steps_a_pr_of_another_card_is_not_taken(self):
        out = self.steps(self.FOLDER + """
pr(8); LIVE[:] = [w("d2"), w("d1", True)]
cards({"pr": [8], "phase": "검사"}, {}); print(got())
cards({"pr": [8], "state": "done"}, {}); print(got()[1])
cards({"pr": "#8", "state": "done"}, {"kind": "tool"}); print(got()[1])
pr(8, "MERGED"); print(got()[1], json.load(open(s.STATUS))["items"][1]["state"])
pr(8); cards({"pr": [8], "phase": "검사"}, {"pr": [8]}); print(got()[1])  # shared by the lead's own hand
cards({"dispatch": ["d2"]}, {}); print([x[0] for x in got()])          # one worker on two cards: one of them
""")
        self.assertEqual(out, ["[([8], '검사'), ([], '고치기')]", "([], '고치기')", "([], '고치기')", "([], '고치기') run", "([8], '고치기')", "[[8], []]"])

    def test_steps_a_worker_no_card_at_work_names_does_not_hide_the_others(self):
        out = self.steps(self.FOLDER + """
pr(8); LIVE[:] = [w("d2"), w("d1")]
cards({}); print(got()[0])                                             # on no card
cards({}, {"kind": "research", "phase": "조사"}); print(got())
cards({}, {"state": "done"}); print(got()[0])
cards({"dispatch": "d1"}, {"state": "done"}); print(got()[0])          # one name written by hand
LIVE[:] = [w("d2"), w("d1", True)]; cards({}); print(got()[0])         # and the card's own worker has ended
""")
        self.assertEqual(out, ["([8], '고치기')", "[([8], '고치기'), ([], '조사')]", "([8], '고치기')", "([8], '고치기')", "([8], '고치기')"])

    def test_steps_one_odd_card_does_not_stop_the_others(self):
        out = self.steps(self.FOLDER + """
pr(7, "MERGED"); pr(9, "MERGED")
for odd in ({"7": "develop"}, "develop", ["develop"], {"7": {"into": 5, "at": 5}}, {"7": {"into": "develop"}}):
    cards({"pr": [7], "merged": odd}, {"pr": [9]}); print(got(), json.load(open(s.STATUS))["items"][0]["merged"]["7"]["into"])
pr(8); run(8, 1, "1T10:00"); cards({"pr": [8], "checked": "x"}, {"pr": [9]}); print(got())
SEEN.clear()
for odd in ({"since": 5, "pr": [7]}, {"dispatch": 5}, {"kind": ["code"]}, {"no": [1]}):
    cards(odd, {"pr": [9]}); s.sync_cards({"prs": [], "workers": LIVE}); print(s.stage_of(json.load(open(s.STATUS))["items"][1]))
""")
        self.assertEqual(out, ["[([7], '합침'), ([9], '합침')] develop"] * 5 + ["[([8], '검사'), ([9], '합침')]"] + ["합침"] * 4)

    def test_steps_the_lead_says_the_merged_card_is_merged_again(self):
        out = self.steps("""
card(phase="검사", pr=[7]); pr(7, "MERGED", at="1T10:00"); go()
note("[조사] 합친 화면 확인 중", "1T11:00"); print(go())
edit(phase="합침", phase_at=l("1T11:30")); print(go(), "again" in it())
note("[고치기] 하나 더", "1T12:00"); print(go())
edit(phase="합침", phase_at=l("1T12:30")); s.PHASE_SEEN.clear(); print(go())                   # written while the server was off
note("[고치기] 또 하나", "1T13:00"); go(); pr(8); edit(phase="합침", pr=[7, 8]); print(go(), "again" in it())   # one is not merged
""")
        self.assertEqual(out, ["조사", "합침 False", "고치기", "합침", "검사 False"])

    def test_steps_the_worker_started_last_not_the_first_listed(self):
        out = self.steps(self.FOLDER + """
pr(8); a, b, c = "2026-05-01 10:00:00", "2026-05-01 11:00:00", "2026-05-01 12:00:00"
def who(*ws): LIVE[:] = ws; cards({}, {}); return [x[0] for x in got()].index([8]) + 1
print(who(w("d1", started=a), w("d2", started=b)), who(w("d2", started=b), w("d1", started=a)))
print(who(w("d1"), w("d2")), who(w("d1"), w("d2", started=b)))         # a time is missing: the order of the list
print(who(w("d1", started=a), w("d2", True, started=b)))               # at work before ended
print(who(w("d1", last="2026-05-01T10:00:00"), w("d2", last="2026-05-01T11:00:00")))
# where the time comes from: Orca's full record of a worker, asked for once
asked, no = [], [False]
def orca(*c):
    if "worker-list" in c: return {"result": {"workers": [{"liveness": "live", "dispatchId": d, "workspace": "/w/b8", "state": "ready"} for d in ("d1", "d2")]}}
    if "--full" in c: asked.append(c[c.index("--dispatch") + 1]); return None if no[0] else {"result": {"dispatch": {"dispatchedAt": a if asked[-1] == "d1" else b}}}
    return {"result": {"activity": "idle"}}
s.sh_json = orca; no[0] = True; print([x["started"] for x in s.orca_workers()])
no[0] = False; print([(x["started"], x["idle"]) for x in s.orca_workers()] == [(a, True), (b, True)], s.orca_workers() and asked)
""")
        self.assertEqual(out, ["2 2", "1 1", "1", "2", "['', '']", "True ['d1', 'd2', 'd1', 'd2']"])

    def test_steps_what_the_lead_writes_meanwhile_stays(self):
        out = self.steps("""
def lead(n):
    d = json.load(open(s.STATUS)); d["items"].append({"no": 2, "title": "new", "state": "todo"}); d["items"][0]["why"] = "x"
    d.setdefault("now", {}).setdefault("steps", []).append({"pr": 99}); s.write_json(s.STATUS, d); ASKED.clear()
card(phase="검사", pr=[7]); pr(7, "MERGED"); ASKED.append(lead); print(go(), len(json.load(open(s.STATUS))["items"]), it().get("why"))
d = json.load(open(s.STATUS)); d["now"] = {"steps": [{"pr": 7}]}; s.write_json(s.STATUS, d); ASKED.append(lead); s.sync_now()
print([bool(x.get("done")) for x in json.load(open(s.STATUS))["now"]["steps"]])
""")
        self.assertEqual(out, ["합침 2 x", "[True, False]"])

    def test_steps_a_change_by_hand_is_dated_on_the_card(self):
        out = self.steps("""
card(phase="검사", phase_at=l("1T09:00"), pr=[7]); pr(7); run(7, 1, "1T10:00"); go()
edit(phase="고치기"); go(); print(it()["phase_at"] > l("1T12:00"))
run(7, 2, "1T12:00"); s.PHASE_SEEN.clear(); print(go())                 # the server started again
d = json.load(open(s.STATUS)); [d["items"][0].pop(k) for k in ("phase_at", "checked")]; s.write_json(s.STATUS, d); print(go(), "phase_at" in it())
d = json.load(open(s.STATUS)); d["items"].append({"no": 2, "title": "n", "state": "run", "phase": "고치기", "pr": [8]}); pr(8); run(8, 3, "1T12:00"); s.write_json(s.STATUS, d); go()
print(s.stage_of(json.load(open(s.STATUS))["items"][1]))
""")
        self.assertEqual(out, ["True", "고치기", "고치기 True", "고치기"])

    def test_steps_the_last_merge_counts_not_the_highest_number(self):
        out = self.steps("""
card(phase="검사", pr=[7, 8]); pr(7, "MERGED", "develop", "2T00:00"); pr(8, "MERGED", "feature/x", "1T00:00"); print(go())
card(phase="검사", pr=[9, 10]); pr(9, "MERGED", "develop", "1T00:00"); pr(10, "MERGED", "feature/x", "2T00:00"); print(go())
""")
        self.assertEqual(out, ["합침", "검사"])

    def test_steps_a_check_run_again_is_a_new_one(self):
        # what Bitbucket really answers: the same address and first time, the pipeline's run_number and run_creation_date move
        out = self.steps("""
def again(no, at): PIPES[:] = [{"build_number": 1, "run_number": no, "created_on": "2026-05-01T10:00:00.391239033Z", "run_creation_date": "2026-05-0" + at + ":00.391239033Z", "target": {}, "state": {"name": "COMPLETED"}}]
card(phase="고치기", phase_at=l("1T09:00"), pr=[7]); pr(7); run(7, 1, "1T10:00", "FAILED"); again(1, "1T10:00"); print(go())
note("[조사] 왜 실패했는지 봄", "1T10:30"); print(go())
RUNS[7][0]["state"] = "INPROGRESS"; again(2, "1T11:00"); print(go())
note("[고치기] 더 고침", "1T12:00"); print(go()); print(go())
""")
        self.assertEqual(out, ["고치기", "조사", "검사", "고치기", "고치기"])

    def test_steps_new_work_after_a_merge(self):
        out = self.steps("""
card(phase="검사", pr=[7]); pr(7, "MERGED", at="1T10:00"); note("[고치기] 합치기 전에 고침", "1T09:00"); print(go())
note("[검사] 합친 뒤 확인함", "1T10:10"); print(go())
note("[고치기] 남은 것 고침", "1T11:00"); print(go())
note("[검사] 다시 봄", "1T11:30"); print(go())
pr(8, "MERGED", at="1T12:00"); edit(pr=[7, 8]); print(go())
edit(phase="고치기"); print(go())                                      # the lead's own hand
card(phase="검사", short="develop 합침"); note("그대로", "1T13:00"); print(go())
note("[고치기] 하나 더", "1T14:00"); print(go())
""")
        self.assertEqual(out, ["합침", "합침", "고치기", "검사", "합침", "고치기", "합침", "고치기"])

    def test_steps_a_merge_nobody_confirmed_is_not_one(self):
        out = self.steps("""
card(kind="screen", phase="합침", pr=[7]); pr(7); print(go())
card(phase="합침"); print(go())                                        # no PR to ask about: the lead's word
""")
        self.assertEqual(out, ["검사", "합침"])

    def page(self, js):
        """Runs js with the board's kinds.js (K) and graph.js (graph(items) gives its html) and returns what it printed."""
        node = shutil.which("node", path="/opt/homebrew/bin:/usr/local/bin:" + os.environ.get("PATH", ""))
        if not node:
            self.skipTest("node 없음")
        pre = ("global.window=global;global.location={href:'http://127.0.0.1:1/'};global.document={addEventListener(){},querySelectorAll(){return []},hidden:true};"
               "const fs=require('fs'),run=f=>require('vm').runInThisContext(fs.readFileSync(f,'utf8'),{filename:f});"
               "global.fetch=u=>Promise.resolve({ok:/^kinds/.test(u),json:()=>JSON.parse(fs.readFileSync('kinds.json'))});run('kinds.js');run('graph.js');const K=BoardKinds;"
               "const graph=items=>{const g={innerHTML:'',querySelector:()=>null,querySelectorAll:()=>[]},o={setAttribute(){},innerHTML:''};"
               "drawGraph({querySelector:q=>q==='.ggrid'?g:o,querySelectorAll:()=>[],getBoundingClientRect:()=>({width:1,left:0,top:0}),offsetWidth:1,scrollWidth:1,scrollHeight:1,scrollLeft:0,scrollTop:0},{items},{prs:[]},{});return g.innerHTML};"
               "K.load().then(()=>{" + js + ";process.exit()}).catch(e=>{console.error(e);process.exit(1)})")
        r = subprocess.run([node, "-e", pre], cwd=self.board, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        return r.stdout.rstrip().split("\n")

    def test_steps_the_graph_says_the_lead_looks_at_a_merged_card(self):
        out = self.page("""const c=(state,m)=>({no:1,title:'t',state,phase:'검사',pr:[7],merged:m?{7:{into:'develop',at:'2026-05-01T10:00:00'}}:{}});
[c('ready',1),c('run',1),c('ready',0)].forEach(x=>console.log((graph([x]).match(/팀장 확인 중/g)||[]).length))""")
        self.assertEqual(out, ["1", "0", "1"])

    def test_steps_a_card_that_waits_for_the_person_keeps_its_step(self):
        out = self.page("""const m={7:{into:'develop',at:'2026-05-01T10:00:00'}},say=x=>console.log(JSON.stringify(K.where(x)),(K.progress(x)||{}).now||'');
say({kind:'screen',state:'wait',phase:'허락'});say({kind:'screen',state:'user',phase:'검사',pr:[7],merged:m});say({kind:'screen',state:'wait'});
say({kind:'screen',state:'run',phase:'합침',pr:[7]});say({kind:'screen',state:'ready',phase:'고치기'})""")
        self.assertEqual(out, ['{"step":"허락","checking":false} 허락', '{"step":"합침","checking":false} 합침', '{"step":"접수","checking":false} ',
                               '{"step":"검사","checking":false} 검사', '{"step":"고치기","checking":true} 고치기'])


def side_by_side():
    """Every test in its own process, a few at a time: each has its own HOME and port."""
    from concurrent.futures import ThreadPoolExecutor
    names = ["New." + n for n in unittest.TestLoader().getTestCaseNames(New)]
    names += ["Terminal." + n for n in unittest.TestLoader().getTestCaseNames(Terminal) if n in vars(Terminal)]
    names += ["Steps." + n for n in unittest.TestLoader().getTestCaseNames(Steps) if n in vars(Steps)]
    with ThreadPoolExecutor(6) as ex:
        rs = list(ex.map(lambda n: subprocess.run([sys.executable, os.path.abspath(__file__), n], capture_output=True, text=True), names))
    for n, r in zip(names, rs):
        print(("실패  " if r.returncode else "건너뜀 " if "skipped=" in r.stderr else "통과  ") + n)  # a skipped test is not a pass
        if r.returncode:
            print(r.stderr)
    return 1 if any(r.returncode for r in rs) else 0


if __name__ == "__main__":
    if len(sys.argv) > 1:
        unittest.main()
    sys.exit(side_by_side())
