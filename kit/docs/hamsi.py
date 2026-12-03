#!/usr/bin/env python3
"""Hamsi's script: gets a task from Hamsi and sends the work back.

Run it from the project folder (python3 on macOS and Linux):

  python docs/hamsi.py start KEY    the task: what to do, how, and what to read
  python docs/hamsi.py done KEY     send your report (stdin, -f FILE or -m TEXT)
  python docs/hamsi.py list         your open tasks
  python docs/hamsi.py run KEY      Claude Code or Codex takes the task's agent steps, one after another
  python docs/hamsi.py watch        run the tasks you start with "Run on my computer" in Hamsi
  python docs/hamsi.py login        save Hamsi's address and your token on this computer
  python docs/hamsi.py update       get the latest version of this script from Hamsi

Standard library only. Hamsi's address comes from HAMSI_URL, docs/hamsi.json or
login; your token from HAMSI_TOKEN or login (saved in ~/.hamsi/config.json, never
in the repository).
"""

VERSION = 2

import argparse
import getpass
import json
import os
import pathlib
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

DOCS = pathlib.Path(__file__).resolve().parent  # the docs folder this script is in
ROOT = DOCS.parent  # the code folder Claude Code works in
HOME = pathlib.Path.home() / ".hamsi"
CONFIG = HOME / "config.json"
KEY = re.compile(r"^(?:[A-Za-z][A-Za-z0-9]*-)?\d{1,9}$")
# What may reach Claude Code's command line: a plain model ID, and rules without the
# characters cmd.exe acts on (a Windows claude.cmd runs through cmd.exe).
MODEL = re.compile(r"^[A-Za-z0-9._:\[\]-]{1,80}$")
UNSAFE = re.compile(r"[\"'`%&|<>^!\r\n]")
# How hard the model thinks: Claude Code's --effort, Codex's model_reasoning_effort.
EFFORT = {"claude": re.compile(r"^(low|medium|high|xhigh|max)$"), "codex": re.compile(r"^(minimal|low|medium|high|xhigh)$")}


class Stop(Exception):
    """Something Hamsi (or this script) says in words; the command stops there."""


def say(text=""):
    print(text, flush=True)


def utf8():
    # Turkish Windows prints in cp1254 otherwise, and ş, ğ, ı come out wrong.
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass


def read_json(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def settings():
    """Hamsi's address, your token for it, and this project's slug."""
    project = read_json(DOCS / "hamsi.json")
    mine = read_json(CONFIG)
    url = (os.environ.get("HAMSI_URL") or project.get("url") or mine.get("url") or "").rstrip("/")
    token = os.environ.get("HAMSI_TOKEN") or (mine.get("tokens") or {}).get(url) or ""
    return url, token, project.get("project") or ""


def task_key(value):
    value = str(value or "").strip().upper()
    if not KEY.match(value):
        raise Stop("Hamsi: give a task key, like TASK-0012.")
    return value


def call(method, path, body=None, auth=True, timeout=60):
    """One request to Hamsi. Text comes back as text, JSON as data; an error stops the command."""
    url, token, _ = settings()
    if not url:
        raise Stop("Hamsi: no address yet. Run: python " + script() + " login")
    if auth and not token:
        raise Stop("Hamsi: no token for " + url + ". Run: python " + script() + " login")
    headers = {
        "X-Hamsi-Client": str(VERSION),
        "X-Hamsi-Host": socket.gethostname()[:120],
        "X-Hamsi-Via": os.environ.get("HAMSI_VIA", "hamsi.py"),
        "Accept": "text/plain, application/json",
    }
    if auth:
        headers["Authorization"] = "Bearer " + token
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url + path, data=data, method=method, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as res:
            payload = res.read().decode("utf-8", "replace")
            kind = res.headers.get("Content-Type", "")
            latest = res.headers.get("X-Hamsi-Latest")
    except urllib.error.HTTPError as err:
        text = err.read().decode("utf-8", "replace").strip()
        try:
            text = json.loads(text).get("error", text)
        except (ValueError, AttributeError):
            pass
        raise Stop(text if text.startswith("Hamsi") else "Hamsi: %s (%s)" % (text or err.reason, err.code))
    except (urllib.error.URLError, OSError) as err:
        raise Stop("Hamsi: could not reach %s (%s)." % (url, getattr(err, "reason", err)))
    if latest:
        print("(A newer hamsi.py is out: python %s update)" % script(), file=sys.stderr, flush=True)
    return json.loads(payload) if "json" in kind else payload


def script():
    """This script as Claude Code runs it from the code folder: docs/hamsi.py."""
    try:
        return DOCS.relative_to(ROOT).as_posix() + "/hamsi.py"
    except ValueError:
        return str(pathlib.Path(__file__).resolve())


# ---------------------------------------------------------------- start, done, list


def cmd_start(args):
    say(call("GET", "/api/agent/tasks/%s/brief" % task_key(args.key)).rstrip())


def read_report(args):
    # PowerShell's UTF-8 pipe and some editors start the text with a byte order mark: drop it.
    if args.message:
        return args.message.lstrip("\ufeff")
    if args.file:
        return pathlib.Path(args.file).read_text(encoding="utf-8-sig", errors="replace")
    if not sys.stdin.isatty():
        return sys.stdin.buffer.read().decode("utf-8-sig", "replace")
    raise Stop("Hamsi: give the report on stdin, with -f FILE or with -m TEXT.")


def docs_file(rel):
    """A file inside this docs folder, or None: never an absolute, UNC, drive or ../ path."""
    rel = str(rel or "").replace("\\", "/")
    if not rel or rel.startswith("/") or re.match(r"^[A-Za-z]:", rel) or ".." in rel.split("/"):
        return None
    path = (DOCS / rel).resolve()
    try:
        path.relative_to(DOCS.resolve())
    except ValueError:
        return None
    return path


def send_report(key, report):
    """Send a report to Hamsi, with the files this step must bring (the design, a bug fix's lab test)."""
    state = call("GET", "/api/agent/tasks/%s/state" % key)
    files = {}
    for want in state.get("expects") or []:
        path = docs_file(want.get("path"))
        if path is not None and path.is_file():
            files[want["field"]] = path.read_text(encoding="utf-8", errors="replace")
    return call("POST", "/api/agent/tasks/%s/report" % key, {"report": report, "files": files}).rstrip()


def cmd_done(args):
    key = task_key(args.key)
    report = read_report(args).strip()
    if not report:
        raise Stop("Hamsi: the report is empty.")
    say(send_report(key, report))


def cmd_list(args):
    say(call("GET", "/api/agent/tasks").rstrip())


# ---------------------------------------------------------------- the runner


def find_claude():
    found = shutil.which("claude")
    if not found:
        home = pathlib.Path.home() / ".local" / "bin" / ("claude.exe" if os.name == "nt" else "claude")
        if home.exists():
            found = str(home)
    if not found:
        raise Stop("Hamsi: Claude Code is not installed on this computer (there is no 'claude' command).")
    return found


def find_codex():
    found = shutil.which("codex")
    if not found:
        raise Stop("Hamsi: Codex is not installed on this computer (there is no 'codex' command).")
    return found


def tool_line(part):
    """One short line for a tool Claude Code uses: Bash: npm test, Edit: src/app.js."""
    name = part.get("name") or "tool"
    data = part.get("input") or {}
    detail = data.get("command") or data.get("file_path") or data.get("path") or data.get("pattern") or data.get("description") or ""
    detail = str(detail).strip().splitlines()[0] if str(detail).strip() else ""
    return ("%s: %s" % (name, detail[:110])) if detail else name


def run_claude(state, prompt, resume=None):
    """Claude Code on the task's step, in this code folder, with only the tools Hamsi allows."""
    model = str(state.get("model") or "")
    effort = str(state.get("effort") or "")
    rules = [str(r) for r in state.get("allow") or []]
    if (model and not MODEL.match(model)) or any(UNSAFE.search(r) for r in rules) or (resume and not re.match(r"^[A-Za-z0-9-]{1,80}$", str(resume))):
        raise Stop("Hamsi: the model or a tool rule has characters that cannot go on a command line. Nothing ran.")
    command = [
        find_claude(),
        "-p",
        "--output-format", "stream-json",
        "--verbose",
        "--permission-mode", "dontAsk",
        "--allowedTools", ",".join(state.get("allow") or []),
        "--max-turns", str(state.get("maxTurns") or 80),
    ]
    if state.get("model"):
        command += ["--model", state["model"]]
    if EFFORT["claude"].match(effort):
        command += ["--effort", effort]
    if resume:
        command += ["--resume", resume]
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8", HAMSI_VIA="runner")
    started = time.time()
    # The prompt goes in on stdin: a Windows .cmd launcher would mangle it as an argument.
    proc = subprocess.Popen(
        command,
        cwd=str(ROOT),
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    proc.stdin.write(prompt)
    proc.stdin.close()
    result = {}
    for line in proc.stdout:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            say("  " + line[:300])
            continue
        if msg.get("type") == "assistant":
            for part in (msg.get("message") or {}).get("content") or []:
                if part.get("type") == "tool_use":
                    say("  · " + tool_line(part))
        elif msg.get("type") == "result":
            result = msg
    code = proc.wait()
    result["seconds"] = round(time.time() - started)
    result["exit"] = code
    return result


def codex_line(item):
    """One short line for what Codex does: Bash: npm test, Edit: src/app.js."""
    if item.get("type") == "command_execution":
        return "Bash: %s" % str(item.get("command") or "").strip().splitlines()[0][:110] if str(item.get("command") or "").strip() else "Bash"
    if item.get("type") == "file_change":
        paths = [str(c.get("path") or "") for c in item.get("changes") or [] if isinstance(c, dict)]
        return "Edit: %s" % ", ".join(p for p in paths if p)[:110] if paths else "Edit"
    if item.get("type") == "mcp_tool_call":
        return "%s" % (item.get("tool") or "tool")
    return None


def run_codex(state, prompt, resume=None):
    """Codex on the task's step, in this code folder. It writes only inside it (workspace-write)
    and asks nobody: what it cannot do there, it says in its report."""
    model = str(state.get("model") or "")
    effort = str(state.get("effort") or "")
    if (model and not MODEL.match(model)) or (resume and not re.match(r"^[A-Za-z0-9-]{1,80}$", str(resume))):
        raise Stop("Hamsi: the model has characters that cannot go on a command line. Nothing ran.")
    handle, last = tempfile.mkstemp(prefix="hamsi-codex-", suffix=".md")
    os.close(handle)
    command = [find_codex(), "exec"]
    if resume:
        command += ["resume", resume]
    # It writes only inside the code folder; resume takes that as a setting, not as --sandbox.
    command += ["--json", "--skip-git-repo-check", "-o", last, "-c", "sandbox_mode=workspace-write"]
    if model:
        command += ["-m", model]
    if EFFORT["codex"].match(effort):
        command += ["-c", "model_reasoning_effort=%s" % effort]
    command.append("-")
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8", HAMSI_VIA="runner")
    started = time.time()
    proc = subprocess.Popen(
        command,
        cwd=str(ROOT),
        env=env,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    proc.stdin.write(prompt)
    proc.stdin.close()
    result = {"num_turns": 0}
    for line in proc.stdout:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except ValueError:
            say("  " + line[:300])
            continue
        kind = msg.get("type")
        if kind == "thread.started":
            result["session_id"] = msg.get("thread_id")
        elif kind == "item.started" or kind == "item.completed":
            item = msg.get("item") or {}
            # A command shows when it starts; a file change once it is made.
            if (kind == "item.started") == (item.get("type") == "command_execution"):
                said = codex_line(item)
                if said:
                    say("  · " + said)
        elif kind == "turn.completed":
            result["num_turns"] += 1
        elif kind in ("turn.failed", "error"):
            result["is_error"] = True
            result["result"] = str((msg.get("error") or {}).get("message") or msg.get("message") or "Codex stopped")
    code = proc.wait()
    try:
        text = pathlib.Path(last).read_text(encoding="utf-8", errors="replace")
    finally:
        try:
            os.remove(last)
        except OSError:
            pass
    if not result.get("is_error"):
        result["result"] = text
        if code:
            result["is_error"] = True
            result["result"] = text or "exit code %s" % code
    result["seconds"] = round(time.time() - started)
    result["exit"] = code
    return result


def run_agent(state, prompt, resume=None):
    """Claude Code or Codex, as the task says."""
    return run_codex(state, prompt, resume) if state.get("runsWith") == "codex" else run_claude(state, prompt, resume)


def run_step(key, state):
    """One agent step: the brief to Claude Code, Claude's last message to Hamsi as the report.
    When Hamsi does not take it (a missing lab test, no verdict), Claude gets one more go in the same session."""
    brief = call("GET", "/api/agent/tasks/%s/brief?for=runner" % key)
    result = run_agent(state, brief)
    turns, cost, seconds = result.get("num_turns") or 0, result.get("total_cost_usd") or 0, result.get("seconds") or 0
    said = ""
    for attempt in range(2):
        report = "" if result.get("is_error") else str(result.get("result") or "").strip()
        if not report:
            break
        try:
            said = send_report(key, report)
            break
        except Stop as err:
            if attempt or not result.get("session_id"):
                say(str(err))
                break
            say("  Hamsi did not take the report: %s" % str(err).replace("Hamsi: ", ""))
            result = run_agent(state, "Hamsi did not take your report: %s\nFix that, then reply with the whole report again." % str(err).replace("Hamsi: ", ""), resume=result.get("session_id"))
            turns += result.get("num_turns") or 0
            cost += result.get("total_cost_usd") or 0
            seconds += result.get("seconds") or 0
    usage = call("POST", "/api/agent/tasks/%s/usage" % key, {"since": state.get("now"), "turns": turns, "cost": cost, "seconds": seconds})
    if not usage.get("finished"):
        # Claude Code says why in its result: "Failed to authenticate…", too many turns…
        why = str(result.get("result") or "").strip() if result.get("is_error") else ""
        why = why or result.get("subtype") or ("exit code %s" % result.get("exit"))
        raise Stop("Hamsi: the agent stopped without sending its report (%s). Hamsi recorded it." % why[:300])
    say("  " + said.replace("\n", "\n  "))
    say("  done in %ss%s" % (seconds, (", $%.2f" % cost) if cost else ""))


def run_task(key, wait=False, max_steps=8):
    """Take the task's agent steps one after another, until it is a person's turn."""
    # Hamsi's record says these steps ran unattended.
    os.environ["HAMSI_VIA"] = "runner"
    steps = 0
    while True:
        state = call("GET", "/api/agent/tasks/%s/state" % key)
        if state.get("paused"):
            raise Stop("Hamsi: an admin paused the agents. Nothing runs until they are switched back on.")
        if state.get("turn") != "agent" or not state.get("yours"):
            say(state.get("message") or "%s is not waiting for your agent." % key)
            if wait and state.get("turn") == "person":
                say("Waiting for a person in Hamsi… (Ctrl+C to stop)")
                while call("GET", "/api/agent/tasks/%s/state" % key).get("step") == state.get("step"):
                    time.sleep(15)
                continue
            return
        if state.get("runsWith") not in (None, "claude", "codex"):
            raise Stop("Hamsi: %s runs on %s, and the runner runs Claude Code and Codex only." % (key, state.get("runsWith")))
        if steps >= max_steps:
            say("Stopped after %d agent steps. Run it again to go on." % steps)
            return
        steps += 1
        # ▸ TASK-0007 · Work · ui-build · claude-opus-5-5 · max
        who = state.get("skillTitle") or state.get("skill") or state.get("agentTitle") or "agent"
        model = state.get("model") or "default model"
        say("▸ %s · %s · %s · %s%s" % (key, state.get("stageLabel") or "", who, model, (" · %s" % state["effort"]) if state.get("effort") else ""))
        run_step(key, state)


def cmd_run(args):
    run_task(task_key(args.key), wait=args.wait, max_steps=args.steps)


def cmd_watch(args):
    _, _, project = settings()
    if not project:
        raise Stop("Hamsi: docs/hamsi.json names no project. Install the kit again from Hamsi.")
    # Claude Code or Codex: each task says which; one of them is enough to start.
    try:
        find_claude()
    except Stop:
        find_codex()
    say("Hamsi runner on %s for %s. Start a task in Hamsi with 'Run on my computer'. Ctrl+C stops." % (socket.gethostname(), project))
    told = False
    while True:
        try:
            queue = call("GET", "/api/agent/queue?project=" + urllib.parse.quote(project))
        except Stop as err:
            say(str(err))
            time.sleep(30)
            continue
        if queue.get("paused") and not told:
            say("An admin paused the agents. Waiting.")
        told = bool(queue.get("paused"))
        for key in queue.get("tasks") or []:
            try:
                if call("POST", "/api/agent/tasks/%s/claim" % key, {}).get("ok"):
                    run_task(key)
            except Stop as err:
                say(str(err))
        time.sleep(queue.get("poll") or 10)


# ---------------------------------------------------------------- login, update


def cmd_login(args):
    url_now, _, _ = settings()
    url = (args.url or input("Hamsi's address [%s]: " % (url_now or "http://localhost:4747")).strip() or url_now or "http://localhost:4747").rstrip("/")
    token = (args.token or getpass.getpass("Your token (Hamsi → Profile → Claude Code connection → Create token): ")).strip()
    os.environ["HAMSI_URL"] = url
    os.environ["HAMSI_TOKEN"] = token
    me = call("GET", "/api/agent/whoami")
    mine = read_json(CONFIG)
    tokens = mine.get("tokens") or {}
    tokens[url] = token
    HOME.mkdir(parents=True, exist_ok=True)
    with open(CONFIG, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"url": url, "tokens": tokens}, f, indent=2)
    try:
        os.chmod(CONFIG, 0o600)
    except OSError:
        pass
    say("Signed in to %s as %s (@%s). Saved in %s." % (url, me.get("name"), me.get("username"), CONFIG))


def cmd_update(args):
    new = call("GET", "/api/kit/hamsi.py", auth=False)
    if "VERSION = " not in new or "def cmd_start" not in new:
        raise Stop("Hamsi: that does not look like hamsi.py. Nothing changed.")
    me = pathlib.Path(__file__).resolve()
    if new == me.read_text(encoding="utf-8"):
        say("hamsi.py is up to date.")
        return
    with open(me, "w", encoding="utf-8", newline="\n") as f:
        f.write(new)
    say("Updated %s." % me)


def main(argv=None):
    utf8()
    parser = argparse.ArgumentParser(prog="hamsi.py", description="Gets a task from Hamsi and sends the work back.")
    sub = parser.add_subparsers(dest="command")
    p = sub.add_parser("start", help="the task: what to do, how, and what to read")
    p.add_argument("key")
    p.set_defaults(fn=cmd_start)
    p = sub.add_parser("done", help="send your report (stdin, -f FILE or -m TEXT)")
    p.add_argument("key")
    p.add_argument("-f", "--file")
    p.add_argument("-m", "--message")
    p.set_defaults(fn=cmd_done)
    p = sub.add_parser("list", help="your open tasks")
    p.set_defaults(fn=cmd_list)
    p = sub.add_parser("run", help="Claude Code or Codex takes the task's agent steps, one after another")
    p.add_argument("key")
    p.add_argument("--wait", action="store_true", help="wait for a person's approval and go on")
    p.add_argument("--steps", type=int, default=8, help="at most this many agent steps (8)")
    p.set_defaults(fn=cmd_run)
    p = sub.add_parser("watch", help="run the tasks you start with 'Run on my computer' in Hamsi")
    p.set_defaults(fn=cmd_watch)
    p = sub.add_parser("login", help="save Hamsi's address and your token on this computer")
    p.add_argument("url", nargs="?")
    p.add_argument("token", nargs="?")
    p.set_defaults(fn=cmd_login)
    p = sub.add_parser("update", help="get the latest version of this script from Hamsi")
    p.set_defaults(fn=cmd_update)
    args = parser.parse_args(argv)
    if not getattr(args, "fn", None):
        parser.print_help()
        return 2
    try:
        args.fn(args)
    except Stop as err:
        print(str(err), file=sys.stderr, flush=True)
        return 1
    except KeyboardInterrupt:
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
