"""The board's terminal: the person's own login shell in a window of the board page (config.json "terminal": true).

A terminal can do anything on this Mac, so:
- off unless config.json turns it on;
- it has an address of its own, http://<32 random letters>.localhost:<a free port>, both new at each start, that serves a fixed handful
  of files and nothing else. The board shows that page in a frame. Whatever runs on the board's address is another
  origin to the browser: it can ask for a command to be put on the input line, but it cannot read the screen, type, or
  press Enter;
- a page has to prove that it holds this run's secret, which is made at the start and kept in memory only. A browser
  gets it once, after the person allows that app in a macOS dialog; the page keeps it as a key that cannot be read back.
  Address and secret both change with the server, so nothing another account left in the browser beforehand is of use (it
  can hold ports while the board is off, and a script a page leaves behind stays with its address). Another account's program is refused, and a container shows up in the
  dialog under the name of what carries its connection;
- a command from a chat box is only put on the input line, inside a bracketed paste and without control characters:
  the person presses Enter. What was typed before the page showed the command is thrown away, here as well as there;
- nothing that goes through here is written anywhere. The last output stays in memory, to draw a reloaded page again.

The page speaks WebSocket (/ws): binary frames are what is typed and what the shell prints, text frames are JSON.
"""
import base64
import ctypes
import fcntl
import hashlib
import hmac
import json
import os
import pwd
import re
import secrets
import select
import signal
import socket
import struct
import subprocess
import sys
import termios
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
KEEP = 600  # seconds a shell lives on after its page went away
MOST = 8  # shells at once
HOLD = 512 * 1024  # bytes sent and not yet drawn by the page before the shell has to wait
PAST = 256 * 1024  # bytes of output kept for a page that comes back
PUT_MAX = 20000
SHELLS = {}
LOCK = threading.Lock()

# makes the pty the shell's own terminal; python ignores SIGPIPE, and the shell would inherit that
START = ("import fcntl,os,signal,sys,termios;fcntl.ioctl(0,termios.TIOCSCTTY,0);"
         "[signal.signal(s,signal.SIG_DFL) for s in (signal.SIGPIPE,signal.SIGXFSZ)];os.execv(sys.argv[1],[sys.argv[2]])")


LOOPBACK = ("127.0.0.1", "::1")


def allowed(h, me):
    """Only the terminal's own page at http://<me>. h: the request handler."""
    return (h.client_address[0] in LOOPBACK and h.headers.get("Host") == me and h.headers.get("Origin") == "http://" + me
            and h.headers.get("Sec-Fetch-Site", "same-origin") == "same-origin")


def clean(text):
    """A command as it may go on the input line: no control characters (an ESC could end the paste, an Enter would run
    it), nothing invisible or turning the text around, no empty lines at the ends."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
    text = re.sub("[\x00-\x09\x0b-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ud800-\udfff]", "", text)
    return text.strip("\n").rstrip()


def program(pid):
    """The file a process runs, "" when it cannot be told (another account's, or gone)."""
    buf = ctypes.create_string_buffer(4096)
    n = ctypes.CDLL(None).proc_pidpath(int(pid), buf, 4096)
    return os.fsdecode(buf.raw[:n]) if n > 0 else ""


SHELLS_KNOWN = ("zsh", "bash", "fish", "sh", "ksh", "tcsh", "csh")
VERSIONS = {}


def keeps_lines(path):
    """Whether this shell holds several pasted lines on its input line: told by its name and version, since anything it
    prints can claim so. An unknown shell does not."""
    least = {"zsh": (5, 1), "bash": (5, 1), "fish": (3, 0)}.get(os.path.basename(path))
    if not least:
        return False
    if path not in VERSIONS:
        try:
            said = subprocess.run([path, "--version"], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=3, env={"PATH": "/usr/bin:/bin"}).stdout
            VERSIONS[path] = tuple(map(int, re.search(r"(\d+)\.(\d+)", said).groups()))
        except Exception:
            return False
    return VERSIONS[path] >= least


class Shell:
    def __init__(self, cwd, cols, rows):
        me = pwd.getpwuid(os.getuid())
        sh = me.pw_shell if os.access(me.pw_shell or "", os.X_OK) else "/bin/zsh"
        env = {k: os.environ[k] for k in ("TMPDIR", "SSH_AUTH_SOCK", "__CF_USER_TEXT_ENCODING") if k in os.environ}
        env.update(HOME=os.environ.get("HOME") or me.pw_dir, USER=me.pw_name, LOGNAME=me.pw_name, SHELL=sh, PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
                   LANG=os.environ.get("LANG") or "ko_KR.UTF-8", TERM="xterm-256color", COLORTERM="truecolor", TERM_PROGRAM="work-board")
        self.id = secrets.token_urlsafe(16)
        self.fd, tty = os.openpty()
        try:
            a = termios.tcgetattr(tty)
            a[0] |= 0x4000  # IUTF8: backspace takes a whole Korean letter in programs that read plain lines
            termios.tcsetattr(tty, termios.TCSANOW, a)
            self.size(cols, rows)
            os.set_blocking(self.fd, False)
            cwd = cwd if os.path.isdir(cwd) else env["HOME"]
            self.proc = subprocess.Popen([sys.executable, "-I", "-c", START, sh, "-" + os.path.basename(sh)], stdin=tty, stdout=tty, stderr=tty,
                                         cwd=cwd, env=env, start_new_session=True)
        except BaseException:
            os.close(self.fd)
            raise
        finally:
            os.close(tty)
        self.cond = threading.Condition(threading.RLock())
        self.ws, self.left, self.unread = None, time.time(), 0
        self.past, self.tail = bytearray(), b""
        self.paste, self.met = False, False  # bracketed paste is on · its first prompt was seen
        self.pen, self.spoke = threading.RLock(), 0  # one writer at a time · when it last printed something
        self.dead = False
        threading.Thread(target=self.pump, daemon=True).start()

    def size(self, cols, rows):
        cols, rows = max(2, min(1000, int(cols))), max(1, min(500, int(rows)))
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def front(self):
        """The process group the terminal belongs to right now (the shell's own at a prompt)."""
        try:
            return os.tcgetpgrp(self.fd)
        except OSError:
            return -1

    def editing(self):
        """The shell itself waits at its input line: it owns the terminal and reads key by key (a program, a password
        question or the shell's "read" would take what is put as its own input)."""
        try:
            f = termios.tcgetattr(self.fd)[3]
        except (OSError, termios.error):
            return False
        return self.front() == self.proc.pid and not f & (termios.ICANON | termios.ECHO)

    def pump(self):
        """What the shell prints goes to the page; ends with the shell, or KEEP seconds after the page went away."""
        try:
            while not self.dead:
                with self.cond:
                    if self.ws and self.unread > HOLD:
                        self.cond.wait(1)
                        continue
                    if not self.ws and time.time() - self.left > KEEP:
                        break
                if not select.select([self.fd], [], [], 0.5)[0]:
                    if self.proc.poll() is not None:
                        break
                    continue
                data, over = b"", False
                while len(data) < 65536:  # macOS hands out 1 KB at a time: take what is there as one frame
                    try:
                        some = os.read(self.fd, 65536)
                    except BlockingIOError:
                        break
                    except OSError:
                        some = b""
                    if not some:
                        over = True
                        break
                    data += some
                with self.cond:
                    self.spoke = time.monotonic()
                    seen = self.tail + data
                    for m in re.finditer(rb"\x1b\[\?2004([hl])", seen):
                        self.paste = m[1] == b"h"
                    self.tail = seen[-7:]
                    self.past += data
                    if len(self.past) > 2 * PAST:
                        del self.past[:-PAST]
                    if self.ws:
                        self.unread += len(data)
                        self.tell(data)
                if over:
                    break
        except Exception:
            pass
        self.close()

    def tell(self, data):
        try:
            self.ws.send(data)
        except OSError:
            self.leave(self.ws)

    def join(self, ws, cols, rows):
        """This page shows the shell from now on; another page that did is told so."""
        with self.cond:
            if self.dead:
                return False
            old, self.ws = self.ws, ws
            if old:
                old.end({"t": "taken"})
            past = bytes(self.past) + (b"\x1b[?2004h" if self.paste else b"")
            self.unread = len(past)
            self.tell({"t": "open", "id": self.id, "past": len(past)})
            if past and self.ws:
                self.tell(past)
            self.size(cols, rows)
            self.cond.notify_all()
        if past:
            try:
                os.killpg(self.front(), signal.SIGWINCH)  # a full-screen program draws itself again
            except (OSError, ValueError):
                pass
        return True

    def leave(self, ws):
        with self.cond:
            if self.ws is ws:
                self.ws, self.left = None, time.time()
                self.cond.notify_all()

    def drawn(self, n):
        with self.cond:
            self.unread = max(0, self.unread - max(0, int(n)))
            self.cond.notify_all()

    def type(self, data):
        """Writes all of it before anything else gets in: a Ctrl+C in the middle of a put would end the paste, and the
        shell would run the lines still to come. How much of it the shell took."""
        size = len(data)
        with self.pen:
            end = time.time() + 5
            while data and time.time() < end and not self.dead:  # a program that never reads must not hold the line for good
                if select.select([], [self.fd], [], 0.5)[1]:
                    try:
                        data = data[os.write(self.fd, data[:1024]):]
                    except BlockingIOError:
                        time.sleep(0.01)
        return size - len(data)

    def put(self, text, ws):
        """Puts a command on the input line without running it, while this page still shows the shell. "" when done, else why not."""
        if len(text) > PUT_MAX:
            return "big"
        text = clean(text)
        if not text:
            return "empty"
        many = "\n" in text
        # a shell just started is still reading its settings: wait for its first prompt
        end = time.time() + (0.5 if self.met else 10)
        while not self.editing():
            if self.dead or self.ws is not ws or time.time() > end:
                return "busy"
            time.sleep(0.05)
        self.met = True
        path = program(self.proc.pid)
        if os.path.basename(path) not in SHELLS_KNOWN:
            return "busy"  # "exec vim", "exec ssh": the shell's process is another program now, which acts on single letters
        able = keeps_lines(path)
        end = time.time() + 1
        while able and not self.paste and time.time() < end:
            time.sleep(0.05)
        if many and not able:
            return "lines"  # an old shell: a line break would run the line before it
        with self.pen:
            if not self.editing() or self.ws is not ws or able and not self.paste:
                return "busy"  # such a shell without its paste mode is asking a question (read -k)
            began = time.monotonic()
            data = b"\x1b[200~" + text.encode() + b"\x1b[201~" if able else text.encode()
            took = self.type(data)
            if took < len(data):
                return "part" if took else "busy"
        # done when the shell has shown it, however slow it is: until then no Enter gets through
        while not self.dead and self.ws is ws and (self.spoke < began or time.monotonic() - self.spoke < 0.1 and time.monotonic() - began < 5):
            time.sleep(0.02)
        return ""

    def close(self):
        with LOCK:
            SHELLS.pop(self.id, None)
        with self.cond:
            if self.dead:
                return
            self.dead = True
            front, ws, self.ws = self.front(), self.ws, None
            self.past.clear()
            if ws:
                ws.end({"t": "end"})
            for g in {front, self.proc.pid}:
                try:
                    if g > 1:
                        os.killpg(g, signal.SIGHUP)
                except OSError:
                    pass
            os.close(self.fd)
        try:
            self.proc.wait(3)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(self.proc.pid, signal.SIGKILL)
            except OSError:
                pass
            self.proc.wait()


class Socket:
    """The server's side of one WebSocket (RFC 6455), as much as the board page needs."""
    def __init__(self, sock, rfile):
        self.sock, self.rfile, self.lock = sock, rfile, threading.Lock()
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_SNDTIMEO, struct.pack("ll", 20, 0))

    def frame(self, op, data):
        n = len(data)
        head = bytes([0x80 | op]) + (bytes([n]) if n < 126 else b"\x7e" + struct.pack(">H", n) if n < 65536 else b"\x7f" + struct.pack(">Q", n))
        with self.lock:
            self.sock.sendall(head + data)

    def send(self, x):
        self.frame(1, json.dumps(x).encode()) if isinstance(x, dict) else self.frame(2, x)

    def end(self, x):
        try:
            self.send(x)
            self.frame(8, b"")
            self.sock.shutdown(socket.SHUT_WR)  # the page closes the rest, after it has read everything
        except OSError:
            pass

    def take(self, n):
        data = self.rfile.read(n)
        if len(data) < n:
            raise EOFError
        return data

    def read(self):
        """The next message: bytes, or a dict for a JSON one; None at the end."""
        kind, whole = 0, b""
        while True:
            a, b = self.take(2)
            op, n = a & 15, b & 127
            if n > 125:
                n = struct.unpack(">H", self.take(2))[0] if n == 126 else struct.unpack(">Q", self.take(8))[0]
            if not b & 128 or n + len(whole) > 4 << 20:
                return None  # a browser always masks
            mask = self.take(4)
            data = self.take(n)
            if n:
                data = (int.from_bytes(data, "big") ^ int.from_bytes((mask * (n // 4 + 1))[:n], "big")).to_bytes(n, "big")
            if op == 8:
                return None
            if op == 9:
                self.frame(10, data)
                continue
            if op == 10:
                continue
            kind, whole = op or kind, whole + data
            if a & 128:
                return whole if kind == 2 else json.loads(whole)


def shell_for(first, cwd):
    """The page's own shell when it still lives, else a new one ("only": no new one)."""
    with LOCK:
        s = SHELLS.get(str(first.get("id") or ""))
        if s or first.get("only"):
            return s
        idle = sorted((x for x in SHELLS.values() if not x.ws), key=lambda x: x.left)
        full = len(SHELLS) >= MOST
    if full:
        if not idle:
            return None
        idle[0].close()
    s = Shell(cwd, first["cols"], first["rows"])
    with LOCK:
        SHELLS[s.id] = s
    return s


def caller(client, port):
    """The process of this account at the other end of a connection to <port>, 0 when there is none: it is another
    account's (lsof shows no other's), or it cannot be told. client: the connection's client_address."""
    host, peer = "[::1]" if client[0] == "::1" else "127.0.0.1", client[1]
    try:
        out = subprocess.run(["/usr/sbin/lsof", "-nP", "-a", "-u", str(os.getuid()), f"-iTCP:{int(peer)}", "-Fpn"], capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.TimeoutExpired):
        return 0
    pid = 0
    for line in out.splitlines():
        if line[0] == "p":
            pid = int(line[1:])
        elif line == f"n{host}:{peer}->{host}:{port}":
            return pid
    return 0


def listener(port):
    """Whether a process of this account holds this port."""
    try:
        return bool(subprocess.run(["/usr/sbin/lsof", "-nP", "-a", "-u", str(os.getuid()), f"-iTCP:{port}", "-sTCP:LISTEN", "-t"], capture_output=True, text=True, timeout=10).stdout.strip())
    except (OSError, subprocess.TimeoutExpired):
        return True  # it cannot be told: no alarm


def app(pid):
    """The name of the app a process belongs to, "" when it is not one."""
    m = re.search(r"/([^/]+)\.app/", program(pid)) if pid else None
    return re.sub(r"[^\w .()-]", "", m[1])[:60] if m else ""


ASKING = threading.Lock()
REFUSED = {}  # app -> until when it is not asked about again


def permit(client, port):
    """Asks the person, outside any browser, whether this app may open the terminal. One question at a time."""
    who = app(caller(client, port))
    if not who or not ASKING.acquire(blocking=False):
        return False
    try:
        if time.time() < REFUSED.get(who, 0):
            return False
        text = f"「{who}」 앱이 현황판 터미널을 열려고 합니다. 터미널은 이 컴퓨터에서 내가 할 수 있는 일을 모두 할 수 있습니다. 방금 현황판에서 「터미널」을 누르지 않았다면 막으세요."
        ask = ('activate\nset r to display dialog "' + text + '" with title "현황판 터미널" buttons {"막기", "허용"} default button "막기" with icon caution giving up after 60\n'
               "return button returned of r\n")
        try:
            said = subprocess.run(["osascript", "-"], input=ask, capture_output=True, text=True, timeout=75).stdout.strip()
        except (OSError, subprocess.TimeoutExpired):
            said = ""
        if said != "허용":
            REFUSED[who] = time.time() + 60
        return said == "허용"
    finally:
        ASKING.release()


def known(h, ws, port, secret):
    """The page's first message once it has proved that it holds the secret; None when it has not."""
    nonce = secrets.token_hex(32)
    h.connection.settimeout(15)  # a stranger does not keep a thread
    ws.send({"t": "who", "nonce": nonce})
    first = ws.read()
    if first and first["t"] == "pair":
        if not permit(h.client_address, port):
            ws.end({"t": "refused"})
            return None
        ws.send({"t": "secret", "secret": secret})
        first = ws.read()
    sign = lambda x: hmac.new(bytes.fromhex(secret), x.encode(), hashlib.sha256).hexdigest()
    if not first or not hmac.compare_digest(sign("page " + nonce).encode(), str(first.get("proof")).encode()):
        ws.end({"t": "stranger"})
        return None
    h.connection.settimeout(None)
    ws.send({"t": "me", "proof": sign("server " + str(first.get("nonce"))[:100])})  # the page types into nothing else
    return first


def serve(h, me, port, cwd, secret):
    """GET /ws"""
    nonce = h.headers.get("Sec-WebSocket-Key") or ""
    if not allowed(h, me) or (h.headers.get("Upgrade") or "").lower() != "websocket" or not nonce:
        h.send_error(403)
        return
    h.close_connection = True
    ok = base64.b64encode(hashlib.sha1((nonce + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
    ws = s = None
    try:  # nothing typed or printed may reach server.log, so no error of this part is reported there
        h.connection.sendall(("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                              f"Sec-WebSocket-Accept: {ok}\r\n\r\n").encode())
        ws = Socket(h.connection, h.rfile)
        first = known(h, ws, port, secret)
        if not first:
            return
        s = shell_for(first, cwd)
        if not s or not s.join(ws, first["cols"], first["rows"]):
            ws.end({"t": "none" if first.get("only") else "full"})
            return
        held = False  # from a put until the page has shown it: what is typed meanwhile was meant for something else
        def put(text):
            try:
                ws.send({"t": "put", "why": s.put(text, ws)})
            except OSError:
                pass
        while True:
            m = ws.read()
            if m is None:
                break
            if isinstance(m, bytes):
                if not held or m == b"\x03":
                    s.type(m)
            elif m["t"] == "size":
                s.size(m["cols"], m["rows"])
            elif m["t"] == "drawn":
                s.drawn(m["n"])
            elif m["t"] == "put" and not held:
                held = True
                threading.Thread(target=put, args=(str(m["text"]),), daemon=True).start()
            elif m["t"] == "shown":
                held = False
    except Exception:
        pass
    finally:
        if s:
            s.leave(ws)


FILES = {"/": ("term-frame.html", "text/html"), "/term-frame.js": ("term-frame.js", "text/javascript"), "/xterm/xterm.js": ("xterm/xterm.js", "text/javascript"),
         "/xterm/addon-fit.js": ("xterm/addon-fit.js", "text/javascript"), "/xterm/xterm.css": ("xterm/xterm.css", "text/css")}


class Door(BaseHTTPRequestHandler):
    """The terminal's own address: its page, the files that page needs, and /ws. Nothing here comes from a card, a talk or a folder."""
    def log_message(self, *a):
        pass

    def end_headers(self):
        me = self.server.me
        self.send_header("Content-Security-Policy", f"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src ws://{me}; img-src data:; "
                         f"base-uri 'none'; form-action 'none'; frame-ancestors http://127.0.0.1:{self.server.board}")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        if self.client_address[0] not in LOOPBACK or self.headers.get("Host") != self.server.me:
            return self.send_error(403)
        if self.path == "/ws":
            return serve(self, self.server.me, self.server.server_port, self.server.cwd, self.server.secret)
        if self.path not in FILES:
            return self.send_error(404)
        name, kind = FILES[self.path]
        data = open(os.path.join(HERE, name), "rb").read().replace(b"{{board}}", str(self.server.board).encode())
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class House(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False  # not beside someone who holds the port on every address


class House6(House):
    address_family = socket.AF_INET6


def start(board, cwd):
    """Opens the terminal's address for the board on this port, and returns it (<name>.localhost:<port>). A browser takes
    such a name to 127.0.0.1 or ::1 as it likes, so both are held or there is no terminal."""
    for tries in range(5, 0, -1):
        four = House(("127.0.0.1", 0), Door)
        try:
            six = House6(("::1", four.server_port), Door)
            break
        except OSError:  # someone else has the other half of this port
            four.server_close()
            if tries == 1:
                raise
    me, secret = f"{secrets.token_hex(16)}.localhost:{four.server_port}", secrets.token_hex(32)
    for house in (four, six):
        house.me, house.board, house.cwd, house.secret = me, board, cwd, secret
        threading.Thread(target=house.serve_forever, daemon=True).start()
    return me
