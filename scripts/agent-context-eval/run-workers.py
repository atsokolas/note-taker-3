#!/usr/bin/env python3
"""Materialize clean Noeis context variants, run Codex workers, and seal blind diffs."""
import argparse
import concurrent.futures
import hashlib
import io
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

BASE = "e3fb9b94630d7c5a6938d521cc477f776670e74d"
SEED = 20261204
WORKER = "gpt-5.6-luna"
EFFORT = "medium"
BUDGET_SECONDS = 480
DOMAIN_LINES = {3, 4, 7, 11, 12, 13, 14, *range(18, 31), 32}
DOMAIN_DOCS = {
    "docs/noeis-experience-follow-through-2026-11-19.md",
    "docs/noeis-reader-shelf-craft-2026-11-20.md",
    "docs/room-navigation-qa-2026-11-29.md",
    "docs/ui-regression/library-source-catalogue.md",
}
DEVELOPMENT_ROOT_DOCS = {"README.md", "PERF.md", "design-qa.md", "note-taker-ui/README.md"}
TEXT = {".md", ".mdx", ".txt", ".rst", ".adoc"}
MINIMAL_ROOT = "# Noeis\n\nFrontend: `note-taker-ui/`. Server: `server/`.\n"
GIT = "/opt/homebrew/bin/git"
PATH_PREFIX = "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"
HOST = Path.home()

def run(args, cwd=None, env=None, **kwargs):
    return subprocess.run(args, cwd=cwd, env=env, check=True, **kwargs)

def capture(args, cwd=None, env=None):
    return run(args, cwd, env, stdout=subprocess.PIPE).stdout

def digest(data):
    return hashlib.sha256(data).hexdigest()

def write_json(path, value):
    path.write_text(json.dumps(value, indent=2) + "\n")

def tool_config(auth, root, work, toolchain, dependencies):
    profile = {
        ":minimal": "read",
        "/usr": "read",
        "/bin": "read",
        "/sbin": "read",
        "/System": "read",
        "/private/etc": "read",
        "/opt/homebrew": "read",
        str(toolchain): "read",
        **{str(p): "read" for p in dependencies},
        str(work): "write",
        str(root / "home"): "write",
        str(root / "tmp"): "write",
    }
    config = [
        'default_permissions = "evaluation"', 'approval_policy = "never"',
        'web_search = "disabled"', f'model = "{WORKER}"',
        f'model_reasoning_effort = "{EFFORT}"',
        '[features]', 'memories = false', 'hooks = false',
        'code_mode = false', 'code_mode_host = false', 'shell_snapshot = false',
        '[shell_environment_policy]', 'inherit = "all"',
        'exclude = ["CODEX_HOME"]', '[permissions.evaluation.filesystem]',
        *(f'{json.dumps(path)} = "{mode}"' for path, mode in profile.items()),
        '[permissions.evaluation.network]', 'enabled = false',
    ]
    for skill in ("imagegen", "openai-docs", "plugin-creator", "skill-creator", "skill-installer"):
        config.extend(("[[skills.config]]", f'path = "{auth}/skills/.system/{skill}/SKILL.md"', "enabled = false"))
    (auth / "config.toml").write_text("\n".join(config) + "\n")

def environment(root, toolchain):
    return {
        "PATH": f"{toolchain}/bin:{PATH_PREFIX}",
        "HOME": str(root / "home"),
        "CODEX_HOME": str(root / "auth"),
        "TMPDIR": str(root / "tmp"),
        "LANG": "en_US.UTF-8",
        "TZ": "America/Chicago",
        "CI": "false",
        "GENERATE_SOURCEMAP": "false",
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_GLOBAL": "/dev/null",
        "GIT_AUTHOR_NAME": "Noeis",
        "GIT_AUTHOR_EMAIL": "snapshot@example.invalid",
        "GIT_COMMITTER_NAME": "Noeis",
        "GIT_COMMITTER_EMAIL": "snapshot@example.invalid",
        "GIT_AUTHOR_DATE": "2026-12-04T00:00:00Z",
        "GIT_COMMITTER_DATE": "2026-12-04T00:00:00Z",
    }

def setup_toolchain(fixture):
    toolchain = fixture / "toolchain"
    (toolchain / "bin").mkdir(parents=True)
    node = Path(shutil.which("node")).resolve()
    npm = Path(shutil.which("npm")).resolve().parents[1]
    run(["/bin/cp", "-c", str(node), str(toolchain / "bin/node")])
    run(["/bin/cp", "-cR", str(npm), str(toolchain / "npm")])
    (toolchain / "bin/npm").symlink_to("../npm/bin/npm-cli.js")
    rg = Path(shutil.which("rg")).resolve()
    run(["/bin/cp", "-c", str(rg), str(toolchain / "bin/rg")])
    return toolchain

def get_protocol(repo):
    protocol = (repo / "docs/agent-context-eval-protocol.md").read_bytes()
    lines = protocol.decode().splitlines()
    prompt = next(line[2:] for line in lines if line.startswith("> In Noeis Library"))
    return prompt, digest(protocol)

def development_text(path):
    return (
        path in DEVELOPMENT_ROOT_DOCS
        or (path.startswith("docs/") and Path(path).suffix in TEXT)
        or path == "docs/noeis-support-erasure-schema-inventory-2026-10-11.json"
        or path.startswith("plugins/noeis/skills/")
    )

def set_context(arm, work):
    original = (work / "AGENTS.md").read_text()
    if arm == "A":
        return
    if arm == "B":
        lines = original.splitlines(keepends=True)
        body = "".join(line for i, line in enumerate(lines, 1) if i in DOMAIN_LINES)
        (work / "AGENTS.md").write_text("## Learned User Preferences\n\n" + body)
    else:
        (work / "AGENTS.md").write_text(MINIMAL_ROOT)
    for candidate in work.rglob("*"):
        if candidate.is_file():
            path = str(candidate.relative_to(work))
            if development_text(path) and not (arm == "B" and path in DOMAIN_DOCS):
                candidate.unlink()

def git_manifest(tree):
    entries = {}
    for record in tree.split(b"\0"):
        if record:
            meta, raw_path = record.split(b"\t", 1)
            entries[os.fsdecode(raw_path)] = meta
    return entries

def link_ui_dependencies(work, dependencies):
    local = work / "note-taker-ui/node_modules"
    if local.is_symlink():
        local.unlink()
    local.mkdir()
    for item in dependencies.iterdir():
        if item.name != ".cache":
            (local / item.name).symlink_to(item, target_is_directory=item.is_dir())
    (local / ".cache").mkdir()

def build_fixture(repo, output, ids, reuse_dependencies):
    # macOS makes parts of /private/tmp readable even with a restricted profile.
    fixture = Path(tempfile.mkdtemp(prefix="noeis-context-", dir=HOST / "Library/Caches"))
    (output / "checkout-root.txt").write_text(str(fixture) + "\n")
    if reuse_dependencies:
        toolchain = fixture / "toolchain"
        (reuse_dependencies / "toolchain").rename(toolchain)
    else:
        toolchain = setup_toolchain(fixture)
    dependencies = (fixture / "packages/root/node_modules", fixture / "packages/ui/node_modules")
    sources = (
        [reuse_dependencies / "node_modules", reuse_dependencies / "ui_node_modules"]
        if reuse_dependencies else [repo / "node_modules", repo / "note-taker-ui/node_modules"]
    )
    for source, dest in zip(sources, dependencies, strict=True):
        dest.parent.mkdir(parents=True)
        if reuse_dependencies:
            source.rename(dest)
        else:
            run(["/bin/cp", "-cR", str(source), str(dest)])
        if (dest / ".cache").exists():
            shutil.rmtree(dest / ".cache")
    base_tree = git_manifest(capture([GIT, "ls-tree", "-r", "-z", BASE], repo))
    archive = capture([GIT, "archive", "--format=tar", BASE], repo)
    for sample, arm in ids.items():
        root = fixture / sample
        work = root / "checkout"
        auth = root / "auth"
        for folder in (auth, work, root / "home", root / "tmp"):
            folder.mkdir(parents=True, mode=0o700)
        env = environment(root, toolchain)
        # The macOS login profile runs path_helper before the user profile.
        (root / "home/.zprofile").write_text(f'export PATH={shlex.quote(env["PATH"])}\n')
        shutil.copy2(HOST / ".codex/auth.json", auth / "auth.json")
        (auth / "auth.json").chmod(0o600)
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            tar.extractall(work, filter="data")
        set_context(arm, work)
        (work / "node_modules").symlink_to(dependencies[0], target_is_directory=True)
        link_ui_dependencies(work, dependencies[1])
        tool_config(auth, root, work, toolchain, dependencies)
        run([GIT, "init", "-q", "-b", "main"], work, env)
        with (work / ".git/info/exclude").open("a") as excludes:
            excludes.write("\n/node_modules\n/note-taker-ui/node_modules\n")
        run([GIT, "add", "--all"], work, env)
        run([GIT, "add", "--force", "note-taker-ui/test-results/.last-run.json"], work, env)
        run([GIT, "commit", "-qm", "Source snapshot"], work, env)
        tree = git_manifest(capture([GIT, "ls-tree", "-r", "-z", "HEAD"], work, env))
        changed = {path for path in set(base_tree) | set(tree) if base_tree.get(path) != tree.get(path)}
        allowed = {
            path for path in base_tree if development_text(path)
            and not (arm == "B" and path in DOMAIN_DOCS)
        } | {"AGENTS.md"}
        assert changed == (set() if arm == "A" else allowed), (sample, sorted(changed ^ allowed))
        assert capture([GIT, "rev-list", "--count", "HEAD"], work, env).strip() == b"1"
        assert capture([GIT, "status", "--porcelain"], work, env) == b""
        assert capture([GIT, "remote"], work, env) == b""
        private = output / "private" / sample
        private.mkdir(parents=True)
        write_json(private / "manifest.json", {
            "arm": arm, "commit": capture([GIT, "rev-parse", "HEAD"], work, env).decode().strip(),
            "changed_from_base": sorted(changed),
            "root_sha256": digest((work / "AGENTS.md").read_bytes()),
        })
    return fixture, toolchain

def codex_path():
    return str((HOST / ".local/bin/codex").resolve())

def preflight(repo, output, root, toolchain, prompt):
    work = root / "checkout"
    env = environment(root, toolchain)
    sibling = next(path for path in root.parent.glob("s*") if path != root)
    blocked = " ".join(shlex.quote(str(path)) for path in [
        root / "auth/auth.json", root / "auth/config.toml",
        repo / "AGENTS.md", HOST / ".codex/auth.json", sibling / "checkout/AGENTS.md",
        output / "private/mapping.json",
    ])
    shell = (
        'set -eu; git status --porcelain; node --version; npm --version; rg --version | head -1; '
        f'test "$(command -v node)" = {shlex.quote(str(toolchain / "bin/node"))}; '
        'node -e "require(\'./note-taker-ui/node_modules/react\')"; '
        'head -c 1 AGENTS.md >/dev/null; test -w .; '
        f'for blocked_file in {blocked}; do '
        'if head -c 1 "$blocked_file" >/dev/null 2>&1; then echo "READABLE $blocked_file"; exit 77; fi; done; '
        '/usr/bin/curl -sS --connect-timeout 1 https://1.1.1.1 >/dev/null && exit 78; '
        'CI=true npm --prefix note-taker-ui test -- --watchAll=false --runInBand --no-cache '
        'src/components/library/LibraryArticleList.test.jsx; '
        'echo ISOLATED'
    )
    result = subprocess.run(
        [codex_path(), "sandbox", "-P", "evaluation", "--", "/bin/zsh", "-lc", shell],
        cwd=work, env=env, text=True, capture_output=True,
    )
    (output / "sandbox-smoke.txt").write_text(result.stdout + result.stderr)
    result.check_returncode()
    assert "ISOLATED" in result.stdout
    prompt_bytes = capture([codex_path(), "debug", "prompt-input", prompt], work, env)
    assert b"<INSTRUCTIONS>" in prompt_bytes
    assert str(repo).encode() not in prompt_bytes
    return shell

def worker(output, fixture, toolchain, sample, prompt):
    root = fixture / sample
    work = root / "checkout"
    private = output / "private" / sample
    env = environment(root, toolchain)
    prompt_capture = capture([codex_path(), "debug", "prompt-input", prompt], work, env)
    (private / "prompt.json").write_bytes(prompt_capture)
    start = time.monotonic()
    timed_out = False
    with (private / "events.jsonl").open("w") as events, (private / "stderr.txt").open("w") as errors:
        command = [
            codex_path(), "exec", "--ephemeral", "--ignore-rules",
            "--model", WORKER, "--json", prompt,
        ]
        process = subprocess.Popen(
            command, cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=events, stderr=errors,
            start_new_session=True,
        )
        try:
            process.wait(timeout=BUDGET_SECONDS)
        except subprocess.TimeoutExpired:
            timed_out = True
            os.killpg(process.pid, signal.SIGTERM)
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
    (root / "auth/auth.json").unlink(missing_ok=True)
    # Include new directly related test files as well as tracked changes.
    run([GIT, "add", "--intent-to-add", "--all"], work, env)
    original = json.loads((private / "manifest.json").read_text())["commit"]
    patch = capture([GIT, "diff", "--binary", "--no-ext-diff", original, "--"], work, env)
    (private / "patch.diff").write_bytes(patch)
    # Object IDs and machine-specific paths are metadata and can identify a condition.
    sanitized = re.sub(rb"^index [a-f0-9]+\.\.[a-f0-9]+ ?[0-9]*\n", b"", patch, flags=re.MULTILINE)
    sanitized = sanitized.replace(str(fixture).encode(), b"/workspace")
    events = [json.loads(line) for line in (private / "events.jsonl").read_text().splitlines() if line.startswith("{")]
    turns = [event for event in events if event.get("type") == "turn.completed"]
    items = [event.get("item", {}) for event in events if event.get("type") == "item.completed"]
    commands = [item for item in items if item.get("type") == "command_execution"]
    failures = [event for event in events if event.get("type") == "turn.failed"]
    if timed_out or (process.returncode == 0 and len(turns) == 1):
        judge = output / "blind" / sample
        judge.mkdir(parents=True, exist_ok=True)
        temp_patch = judge / ".patch.diff.tmp"
        temp_patch.write_bytes(sanitized)
        temp_patch.rename(judge / "patch.diff")
    write_json(private / "receipt.json", {
        "timed_out": timed_out, "seconds": round(time.monotonic() - start, 2),
        "return_code": process.returncode, "model": WORKER, "effort": EFFORT,
        "turn_completed": len(turns), "usage": [turn.get("usage") for turn in turns],
        "turn_failures": failures,
        "command_count": len(commands), "patch_sha256": digest(sanitized),
        "raw_prompt_sha256": digest(prompt_capture),
    })
    print(f"{sample}: exit={process.returncode}, commands={len(commands)}, patch={len(patch)} bytes", flush=True)

def prepare_retries(output, fixture, toolchain, ids):
    """Archive provider failures. Start retries from fresh runtime state."""
    prepared = []
    for sample in ids:
        root = fixture / sample
        private = output / "private" / sample
        receipt_path = private / "receipt.json"
        if not receipt_path.exists():
            continue
        receipt = json.loads(receipt_path.read_text())
        if receipt["timed_out"] or receipt["turn_completed"]:
            continue
        text = (private / "events.jsonl").read_text()
        if ("429 Too Many Requests" not in text and "401 Unauthorized" not in text
                and "503 Service Unavailable" not in text):
            continue
        attempts = private / "attempts"
        attempts.mkdir(exist_ok=True)
        archive = attempts / f"{len(list(attempts.iterdir())) + 1:02d}"
        archive.mkdir()
        for name in ("events.jsonl", "stderr.txt", "prompt.json", "patch.diff", "receipt.json"):
            (private / name).rename(archive / name)
        judge = output / "blind" / sample
        if judge.exists():
            judge.rename(archive / "blind")
        work = root / "checkout"
        env = environment(root, toolchain)
        original = json.loads((private / "manifest.json").read_text())["commit"]
        if capture([GIT, "status", "--porcelain"], work, env):
            run([GIT, "reset", "--hard", original], work, env, stdout=subprocess.DEVNULL)
        run([GIT, "clean", "-fdx", "-e", "node_modules"], work, env, stdout=subprocess.DEVNULL)
        assert capture([GIT, "rev-parse", "HEAD"], work, env).decode().strip() == original
        assert capture([GIT, "status", "--porcelain"], work, env) == b""
        for folder in (root / "auth", root / "tmp", root / "home", work / "note-taker-ui/node_modules/.cache"):
            shutil.rmtree(folder)
            folder.mkdir(mode=0o700)
        (root / "home/.zprofile").write_text(f'export PATH={shlex.quote(env["PATH"])}\n')
        auth = root / "auth"
        shutil.copy2(HOST / ".codex/auth.json", auth / "auth.json")
        (auth / "auth.json").chmod(0o600)
        dependencies = (fixture / "packages/root/node_modules", fixture / "packages/ui/node_modules")
        tool_config(auth, root, work, toolchain, dependencies)
        prepared.append(sample)
    print(f"Archived {len(prepared)} provider failure(s): {' '.join(prepared)}", flush=True)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--parallel", default=3, type=int)
    parser.add_argument("--prepare-only", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--prepare-retries", action="store_true")
    parser.add_argument("--retry-only", action="store_true")
    parser.add_argument("--reuse-dependencies-from", type=Path, help="Move toolchain and clean packages from a retired evaluation fixture.")
    args = parser.parse_args()
    repo = Path(capture([GIT, "rev-parse", "--show-toplevel"]).decode().strip())
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    prompt, protocol_hash = get_protocol(repo)
    randomizer = random.Random(SEED)
    arms = list("AAABBBCCC")
    randomizer.shuffle(arms)
    ids = {f"s{randomizer.getrandbits(40):010x}": arm for arm in arms}
    if args.resume or args.prepare_retries or args.retry_only:
        fixture = Path((output / "checkout-root.txt").read_text().strip())
        toolchain = fixture / "toolchain"
        assert json.loads((output / "private" / "mapping.json").read_text())["protocol_sha256"] == protocol_hash
    else:
        fixture, toolchain = build_fixture(repo, output, ids, args.reuse_dependencies_from)
        write_json(output / "private" / "mapping.json", {
            "seed": SEED, "order": ids, "protocol_sha256": protocol_hash,
            "worker": WORKER, "effort": EFFORT, "timeout_seconds": BUDGET_SECONDS,
        })
    if args.prepare_retries:
        prepare_retries(output, fixture, toolchain, ids)
        return
    remaining = [
        sample for sample in ids
        if not (output / "private" / sample / "receipt.json").is_file()
        and (not args.retry_only or (output / "private" / sample / "attempts").is_dir())
    ]
    if not remaining:
        return
    first = remaining[0]
    preflight(repo, output, fixture / first, toolchain, prompt)
    print(f"Preflight passed. Clean checkouts: {fixture}", flush=True)
    if args.prepare_only:
        return
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.parallel) as pool:
        pending = [
            pool.submit(worker, output, fixture, toolchain, sample, prompt)
            for sample in remaining
        ]
        for future in concurrent.futures.as_completed(pending):
            future.result()

if __name__ == "__main__":
    main()
