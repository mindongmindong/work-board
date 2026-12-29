#!/usr/bin/env python3
"""Installs the board from nothing on a pretend new computer and breaks its links one by one: python3 setup-test.py
One test: python3 setup-test.py New.test_doctor_orca. An empty HOME, a pretend launchctl · orca · twg · osascript, a private tmux socket and a free port: this machine's
service, settings, windows and port 7050 are never touched."""
import json, os, pty, re, select, shutil, signal, socket, subprocess, sys, tempfile, time, unittest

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
    ok({"workers": [{"dispatchId": x["dispatchId"], "taskId": "t", "liveness": "live", "state": "ready", "workspace": "r::" + d} for x in w]})
if k == "orchestration run-list": ok({"runs": s["runs"]})
if k == "orchestration run-show": ok({}) if any(r["id"] == opt("--id") for r in s["runs"]) else bad()
if k == "orchestration run-current": ok({"runId": s["current"].get(os.environ.get("ORCA_AGENT_SESSION_ID", ""))})
if k == "orchestration send": open(d + "/sent", "a").write(json.dumps(a, ensure_ascii=False) + "\n"); ok({})
if k == "orchestration task-list": ok({"tasks": []})
if k == "orchestration inbox": ok({"messages": []})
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


def side_by_side():
    """Every test in its own process, a few at a time: each has its own HOME and port."""
    from concurrent.futures import ThreadPoolExecutor
    names = ["New." + n for n in unittest.TestLoader().getTestCaseNames(New)]
    with ThreadPoolExecutor(6) as ex:
        rs = list(ex.map(lambda n: subprocess.run([sys.executable, os.path.abspath(__file__), n], capture_output=True, text=True), names))
    for n, r in zip(names, rs):
        print(("통과  " if r.returncode == 0 else "실패  ") + n)
        if r.returncode:
            print(r.stderr)
    return 1 if any(r.returncode for r in rs) else 0


if __name__ == "__main__":
    if len(sys.argv) > 1:
        unittest.main()
    sys.exit(side_by_side())
