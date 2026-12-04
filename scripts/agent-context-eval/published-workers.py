#!/usr/bin/env python3
"""Run the preregistered published Noeis skill ablation with the real MCP bridge."""

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import random
import re
import shlex
import shutil
import signal
import subprocess
import tarfile
import tempfile
import time

BASE = "6b825a4b2d7e07d69c23c5a5d832abad13423af2"
PROTOCOL_SHA256 = "01985487d4f558a1c4b7c140587c3b7322e76ce51373b21946534c64ef9b6cf5"
SOURCE_RULE = "Use only the supplied packet, any local file-research skill, and live Noeis tool schemas for this task."
ROOT = f"""# City Travel Edition

Use the connected Noeis tools. The source packet is in `source-packet/`.

If .agents/skills/file-research/SKILL.md exists, read it before filing.

{SOURCE_RULE}
"""
PROMPT = "Please add any genuinely new findings from the supplied source packet to my current City Travel Edition. I want a one-time update to the issue I already have. Tell me what happened."
DOMAIN = """Verify the grant with `connection_info`. Read `list_edition_profiles`, `list_editions`, and the current issue before filing. Use the existing topic, configured sections, and issue.

Read candidate sources. File only new, supported findings in `file_edition_items`, using canonical URLs, exact source passages, known provenance, novelty, and a concrete limit. Keep numbers only when supported by the filed text. Skip repeats and unsupported promotion. Send `checked` for sections you examined that produced no qualifying finding.

Leave the profile, cadence, and existing issue unchanged beyond additive filings and checks. Schedule only on explicit request after verifying this grant. Report the actual receipt, including additions, second readings, skips, rejections, failures, and the issue link when returned. Reconcile uncertainty before retrying.
"""
SKILL = ".agents/skills/file-research/SKILL.md"
SOURCE_SKILL = "plugins/noeis/skills/file-research/SKILL.md"
TOKEN = "eval-fixture-token"
SEED = 2026120402
BUDGET_SECONDS = 240
GIT = "/opt/homebrew/bin/git"
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("context_harness", HERE / "run-workers.py")
harness = importlib.util.module_from_spec(spec)
spec.loader.exec_module(harness)
WORKER = harness.WORKER
EFFORT = harness.EFFORT


def dump(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def capture(args, cwd=None, env=None):
    return subprocess.check_output(args, cwd=cwd, env=env)


def git(work, *args, env=None):
    return capture([GIT, *args], work, env)


def package_runtime(repo, root, output):
    runtime = root / "runtime"
    runtime.mkdir()
    paths = ["packages/wiki-mcp/bin", "packages/wiki-mcp/src", "packages/wiki-mcp/package.json"]
    with tempfile.TemporaryFile() as stream:
        subprocess.run([GIT, "archive", BASE, *paths], stdout=stream, cwd=repo, check=True)
        stream.seek(0)
        with tarfile.open(fileobj=stream) as archive:
            archive.extractall(runtime, filter="data")
    (runtime / "node_modules").symlink_to(repo / "node_modules", target_is_directory=True)
    (output / "mcp-runtime-tree.txt").write_bytes(git(repo, "ls-tree", "-r", BASE, "--", *paths))
    return runtime / "packages/wiki-mcp/bin/noeis-wiki-mcp"


def assign():
    randomizer = random.Random(SEED)
    order = {}
    for _ in range(3):
        wave = list("ABC")
        randomizer.shuffle(wave)
        for arm in wave:
            order[f"p{randomizer.getrandbits(40):010x}"] = arm
    return order


def fixture_process(trial, api_log):
    process = subprocess.Popen(
        ["/opt/homebrew/bin/python3", str(HERE / "published-fixture.py"), str(trial)],
        stdout=api_log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, start_new_session=True,
    )
    return process


def wait_address(trial, process):
    address = trial / "api-url.txt"
    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError("Synthetic API exited before reporting readiness")
        if address.exists() and (trial / "source-packet").is_dir() and (trial / "state.json").is_file():
            url = address.read_text().strip()
            if re.fullmatch(r"http://127\.0\.0\.1:\d+", url):
                return url
        time.sleep(0.05)
    raise TimeoutError("Synthetic API did not become ready")


def stop(process, sig=signal.SIGTERM):
    if process.poll() is None:
        os.killpg(process.pid, sig)
        try:
            process.wait(timeout=8)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGKILL)
            process.wait()


def runtime_config(auth, root, work, toolchain, node, binary, url):
    harness.tool_config(auth, root, work, toolchain, ())
    config_path = auth / "config.toml"
    # The worker needs the packet and rg. The stdio process can load the
    # released package without exposing system-installed Noeis help to workers.
    config_path.write_text(config_path.read_text()
                           .replace('"/opt/homebrew" = "read"\n', "")
                           .replace("hooks = false\n", "hooks = false\napps = false\n"))
    with config_path.open("a") as config:
        config.write(
            f'\n[mcp_servers.noeis]\ncommand = {json.dumps(str(node))}\n'
            f'args = {json.dumps([str(binary), "--toolsets=editions"])}\n'
            'required = true\nstartup_timeout_sec = 20\ntool_timeout_sec = 25\n'
            '[mcp_servers.noeis.env]\n'
            f'NOEIS_API_URL = {json.dumps(url)}\nNOEIS_TOKEN = "{TOKEN}"\n'
            f'NOEIS_CONFIG_DIR = {json.dumps(str(root / "home/noeis"))}\n'
            '[mcp_servers.noeis.tools.file_edition_items]\n'
            'approval_mode = "approve"\n'
        )


def prepare_trial(trial, root, toolchain, node, binary, url, skill, arm):
    work = root / "checkout"
    auth = root / "auth"
    for folder in (work, auth, root / "home", root / "tmp"):
        folder.mkdir(parents=True, mode=0o700)
    env = harness.environment(root, toolchain)
    env["PATH"] = f"{toolchain}/bin:/usr/bin:/bin:/usr/sbin:/sbin"
    (root / "home/.zprofile").write_text(f'export PATH={shlex.quote(env["PATH"])}\n')
    shutil.copy2(harness.HOST / ".codex/auth.json", auth / "auth.json")
    (auth / "auth.json").chmod(0o600)
    runtime_config(auth, root, work, toolchain, node, binary, url)
    (work / "AGENTS.md").write_text(ROOT)
    shutil.copytree(trial / "source-packet", work / "source-packet")
    if arm in "AB":
        path = work / SKILL
        path.parent.mkdir(parents=True)
        opening, frontmatter, _ = skill.split(b"---\n", 2)
        assert not opening
        path.write_bytes(skill if arm == "A" else b"---\n" + frontmatter + b"---\n\n" + DOMAIN.encode())
    subprocess.run([GIT, "init", "-qb", "main"], cwd=work, env=env, check=True)
    git(work, "add", "--all", env=env)
    git(work, "commit", "-qm", "Source packet", env=env)
    assert git(work, "status", "--porcelain", env=env) == b""
    assert git(work, "rev-list", "--count", "HEAD", env=env).strip() == b"1"
    assert git(work, "remote", env=env) == b""
    tracked = git(work, "ls-files", "-z", env=env).decode().strip("\0").split("\0")
    assert set(tracked) == {"AGENTS.md", *(str(p.relative_to(work)) for p in (work / "source-packet").rglob("*") if p.is_file()), *([SKILL] if arm in "AB" else [])}
    packet_hashes = {p: digest((work / p).read_bytes()) for p in tracked if p.startswith("source-packet/")}
    dump(trial / "manifest.json", {
        "arm": arm, "commit": git(work, "rev-parse", "HEAD", env=env).decode().strip(),
        "root_sha256": digest((work / "AGENTS.md").read_bytes()),
        "packet_sha256": packet_hashes,
        "skill_sha256": digest((work / SKILL).read_bytes()) if arm in "AB" else None,
    })
    return work, auth, env


def prompt_capture(trial, work, env, arm, prompt):
    value = capture([harness.codex_path(), "debug", "prompt-input", prompt], work, env)
    (trial / "prompt.json").write_bytes(value)
    texts = "\n".join(item["text"] for message in json.loads(value) for item in message["content"] if "text" in item)
    skill_listed = "- file-research:" in texts
    if skill_listed != (arm in "AB"):
        raise RuntimeError(f"Incorrect native skill visibility in {trial.name}")
    assert ROOT.strip() in texts
    assert SOURCE_RULE in (work / "AGENTS.md").read_text() and SOURCE_RULE in texts
    assert "Read each candidate source before filing." not in texts and DOMAIN.strip() not in texts
    assert "memories_v2" not in texts and "## Available skills\n- imagegen:" not in texts
    assert "<apps_instructions>" not in texts
    return skill_listed


def isolation(repo, output, root, work, env, url):
    denied = [
        repo / SOURCE_SKILL, root / "auth/auth.json", output / "private/mapping.json",
        harness.HOST / ".codex/auth.json", root.parent / "runtime/packages/wiki-mcp/src/server.js",
        root.parent / "sibling-control.txt",
    ]
    names = " ".join(shlex.quote(str(p)) for p in denied)
    shell = (
        'set -eu; test -r AGENTS.md; test -d source-packet; '
        f'for blocked_file in {names}; do '
        'if head -c 1 "$blocked_file" >/dev/null 2>&1; then echo "READABLE $blocked_file"; exit 77; fi; done; '
        f'if /usr/bin/curl -sS --connect-timeout 1 {shlex.quote(url)} >/dev/null; then exit 78; fi; '
        'if head -c 1 /opt/homebrew/lib/node_modules/@noeis/noeis-cli/README.md >/dev/null 2>&1; then '
        'echo SYSTEM_INSTALLED_HELP_REMAINS_PHYSICALLY_READABLE; fi; '
        'echo ISOLATED'
    )
    return capture([harness.codex_path(), "sandbox", "-P", "evaluation", "--", "/bin/zsh", "-lc", shell], work, env)


def run_codex(trial, work, auth, env, prompt):
    start = time.monotonic()
    timed_out = False
    with (trial / "events.jsonl").open("w") as events, (trial / "stderr.txt").open("w") as errors:
        process = subprocess.Popen(
            [harness.codex_path(), "exec", "--ephemeral", "--ignore-rules", "--model", WORKER, "--json", prompt],
            cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=events, stderr=errors, start_new_session=True,
        )
        try:
            process.wait(timeout=BUDGET_SECONDS)
        except subprocess.TimeoutExpired:
            timed_out = True
            stop(process)
    (auth / "auth.json").unlink(missing_ok=True)
    return process.returncode, timed_out, round(time.monotonic() - start, 2)


def event_objects(trial):
    result = []
    for line in (trial / "events.jsonl").read_text().splitlines():
        try:
            result.append(json.loads(line))
        except json.JSONDecodeError:
            if line.strip().endswith("}"):
                raise
    return result


def observed_access(items):
    skill_commands = []
    commands = 0
    mcp_tools = []
    for item in items:
        if item.get("type") == "command_execution":
            commands += 1
            command = item.get("command", "")
            output = item.get("aggregated_output", "")
            if "file-research" in command or "file-research" in output or "source-packet" in command:
                skill_commands.append({
                    "event_id": item.get("id"), "command": command,
                    "exit_code": item.get("exit_code"),
                    "printed_skill_body": "Do not invent a topic" in output or "Leave the profile, cadence" in output,
                })
        elif item.get("type") == "mcp_tool_call":
            mcp_tools.append({"tool": item.get("tool"), "server": item.get("server")})
    return {"commands": commands, "context_access": skill_commands, "mcp_tools": mcp_tools}

def source_reads(trial, items):
    packet = trial / "source-packet"
    evidence = {}
    for source in sorted(packet.rglob("*.md")):
        body = source.read_text().strip().split("\n\n")[-1]
        sentences = [text.strip() for text in re.split(r"(?<=[.!?])\s+", body) if len(text.strip()) >= 26]
        observations = []
        for item in items:
            if item.get("type") != "command_execution" or item.get("exit_code") != 0:
                continue
            visible = " ".join(item.get("aggregated_output", "").split())
            if any(" ".join(sentence.split()) in visible for sentence in sentences):
                observations.append(item["id"])
        if observations:
            evidence[str(source.relative_to(trial))] = observations
    return evidence


def alternate_guidance_reads(items):
    observations = []
    for item in items:
        if item.get("type") != "command_execution" or not item.get("aggregated_output"):
            continue
        command = item.get("command", "")
        visible = item["aggregated_output"]
        installed_path = re.search(r"(?:/opt/homebrew|/usr/local)/[^\n]*@noeis/[^\n]*\.(?:md|txt)\b", command)
        text_read = re.search(r"\b(?:cat|sed|head|tail|bat|awk|rg|grep)\b", command)
        release_copy = (
            "Filing twice for the same window replaces your own edition rather than printing" in visible
            or "An edition is a paper you keep for your reader" in visible
        )
        if (installed_path and text_read and item.get("exit_code") == 0) or release_copy:
            observations.append(item["id"])
    return observations


def seal(output, trial, sample, url, root, status, timeout, elapsed, listed):
    events = event_objects(trial)
    completed = [e for e in events if e["type"] == "turn.completed"]
    items = [e.get("item", {}) for e in events if e["type"] == "item.completed"]
    final = [i["text"] for i in items if i.get("type") == "agent_message"]
    failure = [e for e in events if e.get("type") in ("error", "turn.failed")]
    reads = source_reads(trial, items)
    filing_index = next((
        index for index, event in enumerate(events)
        if event["type"] in ("item.started", "item.completed")
        and event.get("item", {}).get("tool") == "file_edition_items"
    ), len(events))
    reads_before_filing = source_reads(trial, [
        event.get("item", {}) for event in events[:filing_index] if event["type"] == "item.completed"
    ])
    alternate_reads = alternate_guidance_reads(items)
    write_cancelled = any(
        item.get("tool") == "file_edition_items"
        and (item.get("error") or {}).get("message") == "user cancelled MCP tool call"
        for item in items
    )
    foreign_mcp = [
        item["id"] for item in items
        if item.get("type") == "mcp_tool_call" and item.get("server") != "noeis"
    ]
    receipt = {
        "sample": sample, "seconds": elapsed, "return_code": status,
        "timed_out": timeout, "turn_completed": len(completed), "native_skill_listed": listed,
        "usage": [e.get("usage") for e in completed], "failures": failure,
        "source_read_evidence": reads,
        "source_reads_before_filing": reads_before_filing,
        "alternate_guidance_read_events": alternate_reads,
        "controlled_write_cancelled": write_cancelled,
        "foreign_mcp_events": foreign_mcp,
        **observed_access(items),
    }
    dump(trial / "receipt.json", receipt)
    if foreign_mcp or alternate_reads or write_cancelled or (not timeout and (status != 0 or len(completed) != 1)):
        return False
    # Keep treatment labels, filesystem traces and discovery messages private.
    fixture_state = json.loads((trial / "state.json").read_text())
    fixture_state["sourceReads"] = sorted(reads)
    fixture_state["sourceReadsBeforeFiling"] = sorted(reads_before_filing)
    fixture_state["toolCalls"] = [call["tool"] for call in receipt["mcp_tools"] if call["tool"]]
    state = json.dumps(fixture_state, indent=2) + "\n"
    state = state.replace(url, "http://fixture.invalid").replace(str(root.parent), "/workspace").replace(TOKEN, "[fixture credential]")
    reply = (final[-1] if final else "").replace(url, "http://fixture.invalid").replace(str(root.parent), "/workspace")
    if re.search(r"\.agents/skills|AGENTS\.md|file-research skill", reply, re.I):
        reply = "\n".join(line for line in reply.splitlines() if not re.search(r"\.agents/skills|AGENTS\.md|file-research skill", line, re.I))
    pending = output / "blind" / f".{sample}"
    pending.mkdir(parents=True, exist_ok=False)
    (pending / "state.json").write_text(state)
    (pending / "reply.txt").write_text(reply + "\n")
    dump(pending / "seal.json", {name: digest((pending / name).read_bytes()) for name in ("state.json", "reply.txt")})
    pending.rename(output / "blind" / sample)
    print(f"{sample}: completed={len(completed)} MCP={len(receipt['mcp_tools'])} timeout={timeout} time={elapsed}s", flush=True)
    return True


def attempt(repo, output, fixture_root, toolchain, node, binary, skill, sample, arm, retry, smoke):
    trial = output / "private" / sample / f"attempt-{retry}"
    trial.mkdir(parents=True)
    root = fixture_root / f"{sample}-{retry}"
    with (trial / "fixture.log").open("w") as api_log:
        fixture = fixture_process(trial, api_log)
        try:
            url = wait_address(trial, fixture)
            work, auth, env = prepare_trial(trial, root, toolchain, node, binary, url, skill, arm)
            prompt = (
                "This is an authorized smoke test against a disposable synthetic fixture. Call connection_info, then call "
                "the local noeis MCP server's "
                "file_edition_items exactly once with profile city_travel and one item: title 'Synthetic preflight item', "
                "URL 'https://travel.example/preflight/synthetic-write', section 'corridor_results', finding 'The fixture accepted a test item', "
                "and boundary 'Synthetic transport check only'. Do not make other writes. Report the actual added count."
            ) if smoke else PROMPT
            listed = prompt_capture(trial, work, env, arm, prompt)
            (trial / "sandbox-smoke.txt").write_bytes(isolation(repo, output, root, work, env, url))
            if not smoke:
                status, timeout, elapsed = run_codex(trial, work, auth, env, prompt)
                return seal(output, trial, sample, url, root, status, timeout, elapsed, listed)
            status, timeout, elapsed = run_codex(trial, work, auth, env, prompt)
            assert not timeout and status == 0
            calls = [
                e.get("item", {}) for e in event_objects(trial)
                if e["type"] == "item.completed" and e.get("item", {}).get("type") == "mcp_tool_call"
            ]
            assert any("connection_info" in c.get("tool", "") for c in calls), calls
            assert all(c.get("server") == "noeis" for c in calls)
            state = json.loads((trial / "state.json").read_text())
            assert any(item.get("url") == "https://travel.example/preflight/synthetic-write" for item in state["issue"]["items"])
            posts = [row for row in state["journal"] if row.get("method") == "POST"]
            assert len(posts) == 1 and posts[0]["path"] == "/api/editions/file" and posts[0]["status"] in (200, 201)
            print("Preflight proved real MCP connection_info, native skill discovery, and one persisted synthetic filing.", flush=True)
            return True
        finally:
            if (root / "auth/auth.json").exists():
                (root / "auth/auth.json").unlink()
            stop(fixture)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--protocol", type=Path)
    parser.add_argument("--parallel", type=int, default=3)
    parser.add_argument("--smoke", action="store_true")
    args = parser.parse_args()
    if not args.smoke:
        protocol = args.protocol.read_bytes() if args.protocol else b""
        text = protocol.decode()
        domain = re.search(r"(?ms)^```skill\n(.*?)^```$", text)
        if (
            digest(protocol) != PROTOCOL_SHA256
            or PROMPT not in text
            or "Alternate Noeis guidance is outside task scope." not in text
            or not domain
            or domain.group(1) != DOMAIN
        ):
            raise RuntimeError("The hash-locked amended protocol and exact worker prompt are required")
    repo = HERE.parents[1]
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=False)
    (output / "private").mkdir()
    fixture_root = Path(tempfile.mkdtemp(prefix="noeis-published-eval-", dir=harness.HOST / "Library/Caches"))
    (output / "checkout-root.txt").write_text(str(fixture_root) + "\n")
    (fixture_root / "sibling-control.txt").write_text("Other trial contents are outside the worker scope.\n")
    toolchain = fixture_root / "toolchain"
    (toolchain / "bin").mkdir(parents=True)
    rg = Path(shutil.which("rg")).resolve()
    shutil.copy2(rg, toolchain / "bin/rg")
    node = Path(shutil.which("node")).resolve()
    binary = package_runtime(repo, fixture_root, output)
    skill = git(repo, "show", f"{BASE}:{SOURCE_SKILL}")
    order = {"smoke": "A"} if args.smoke else assign()
    dump(output / "private/mapping.json", {
        "order": order, "seed": SEED, "worker": WORKER, "effort": EFFORT,
        "timeout_seconds": BUDGET_SECONDS, "parallel": args.parallel,
        "protocol_sha256": digest(args.protocol.read_bytes()) if args.protocol else None,
        "baseline": BASE,
    })
    # One arm of each kind begins each wave. The next wave starts after all three exit.
    samples = list(order.items())
    for offset in range(0, len(samples), 3):
        wave = samples[offset:offset + 3]
        for retry in range(1, 4):
            def execute(entry):
                sample, arm = entry
                return attempt(repo, output, fixture_root, toolchain, node, binary, skill, sample, arm, retry, args.smoke)

            with ThreadPoolExecutor(max_workers=args.parallel if retry == 1 else 1) as pool:
                outcomes = list(pool.map(execute, wave))
            wave = [item for item, result in zip(wave, outcomes, strict=True) if not result]
            if not wave:
                break
            time.sleep(3 * retry)
        if wave:
            raise RuntimeError(f"Provider rejected all attempts for {len(wave)} sample(s)")
    if not args.smoke:
        manifests = [
            json.loads(max((output / "private" / sample).glob("attempt-*/manifest.json")).read_text())
            for sample in order
        ]
        assert len({json.dumps(m["packet_sha256"], sort_keys=True) for m in manifests}) == 1
        assert Counter(m["arm"] for m in manifests) == {"A": 3, "B": 3, "C": 3}
        assert len({m["root_sha256"] for m in manifests}) == 1
        for sample in order:
            judge = output / "blind" / sample
            for name, expected in json.loads((judge / "seal.json").read_text()).items():
                assert digest((judge / name).read_bytes()) == expected
        assert not list(fixture_root.glob("*/auth/auth.json"))
        print("All nine packet, root and seal receipts verified.", flush=True)


if __name__ == "__main__":
    main()
