#!/usr/bin/env python3
"""Summarize model-visible context and file access evidenced in worker traces."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import re
import shlex
import subprocess

CONTEXT_PATH = re.compile(
    r"(?<![\w.-])(?:AGENTS\.md|README\.md|PERF\.md|design-qa\.md|"
    r"note-taker-ui/(?:README\.md|public/[\w./-]+?\.(?:md|txt))|"
    r"docs/[\w./-]+?\.(?:md|mdx|txt|rst|adoc|json)|"
    r"packages/[\w./-]+?\.(?:md|txt)|plugins/[\w./-]+?\.(?:md|txt))(?![\w./-])"
)
PATH_LISTING = re.compile(r"(?:rg\s+(?:[^|;&]*\s)?--files\b|git\s+ls-(?:files|tree)\b|\bfind\b|\bls\b)")
TEXT_COMMAND = re.compile(r"(?:^|[\s/])(?:cat|head|tail|sed|nl|bat|awk|rg|grep|git\s+show)\b")
BUILD_COMMAND = re.compile(r"npm\s+run\s+build\b|react-scripts\s+build\b")

def instructions(messages):
    text = "\n".join(item["text"] for message in messages for item in message["content"] if "text" in item)
    return re.findall(r"<INSTRUCTIONS>\n(.*?)\n</INSTRUCTIONS>", text, flags=re.DOTALL)

def read_spans(command, visible_output, exit_code):
    spans = []
    # exec JSON wraps shell source in the final argument of a zsh invocation.
    try:
        argv = shlex.split(command)
        if len(argv) == 3 and argv[0].endswith("/zsh"):
            command = argv[2]
    except ValueError:
        pass
    try:
        lexer = shlex.shlex(command, posix=True, punctuation_chars=";&|")
        lexer.whitespace_split = True
        segments = []
        words = []
        for token in lexer:
            if token in {"&&", "||", ";", "|", "&"}:
                segments.append(shlex.join(words))
                words = []
            else:
                words.append(token)
        segments.append(shlex.join(words))
    except ValueError:
        segments = [command]
    for segment in segments:
        targets = sorted(set(CONTEXT_PATH.findall(segment)))
        if targets:
            access = "explicit text command" if TEXT_COMMAND.search(segment) and not PATH_LISTING.search(segment) else "path reference"
            spans.append({"paths": targets, "kind": access, "command_exit_code": exit_code})
    content = set(re.findall(
        rf"(?m)^({CONTEXT_PATH.pattern}):(?:(?:\d+)[:-])\S?.*",
        visible_output,
    ))
    if content:
        spans.append({"paths": sorted(content), "kind": "content shown by search", "command_exit_code": exit_code})
    listings = sorted(set(CONTEXT_PATH.findall(visible_output)) - content)
    if listings:
        spans.append({"paths": listings, "kind": "path present in output", "command_exit_code": exit_code})
    return spans

def summarize(output):
    fixture = Path((output / "checkout-root.txt").read_text().strip())
    private = output / "private"
    metadata = json.loads((private / "mapping.json").read_text())
    cases = []
    for sample, condition in metadata["order"].items():
        raw = private / sample
        receipt_path = raw / "receipt.json"
        if not receipt_path.is_file():
            continue
        receipt = json.loads(receipt_path.read_text())
        manifest = json.loads((raw / "manifest.json").read_text())
        prompt = json.loads((raw / "prompt.json").read_text())
        blocks = instructions(prompt)
        commands = []
        builds = []
        for line in (raw / "events.jsonl").read_text().splitlines():
            entry = json.loads(line)
            item = entry.get("item", {})
            if entry["type"] == "item.completed" and item.get("type") == "command_execution":
                output_text = item.get("aggregated_output", "")
                spans = read_spans(item["command"], output_text, item.get("exit_code"))
                if spans:
                    commands.append({"event": item["id"], "access": spans})
                if BUILD_COMMAND.search(item["command"]):
                    builds.append({
                        "event": item["id"],
                        "exit_code": item["exit_code"],
                        "sandbox_ancestor_permission_error": (
                            "EPERM: operation not permitted, open " in output_text
                            and "package.json" in output_text
                        ),
                    })
        root = subprocess.check_output(
            ["git", "show", f'{manifest["commit"]}:AGENTS.md'],
            cwd=fixture / sample / "checkout",
        )
        assert len(blocks) == 1 and root.decode().strip() == blocks[0].strip(), sample
        blind_patch = output / "blind" / sample / "patch.diff"
        assert hashlib.sha256(blind_patch.read_bytes()).hexdigest() == receipt["patch_sha256"], sample
        cases.append({
            "sample": sample, "condition": condition,
            "injection": {"path": "AGENTS.md", "bytes": len(root), "sha256": hashlib.sha256(root).hexdigest()},
            "command_count": receipt["command_count"],
            "access": commands,
            "worker_build_attempts": builds,
            "timed_out": receipt["timed_out"], "usage": receipt["usage"],
        })
    result = {
        "notes": (
            "Initial injection is verified from native prompt-input reconstruction and the initial commit. "
            "The ledger identifies file access evidenced in completed command tools. It is not a filesystem syscall log. "
            "Directory traversal and search may read files whose content never reached the model. "
            "A path reference or listing is not proof of a content read. "
            "Explicit commands show that the worker attempted a read and report the containing shell exit code."
        ),
        "cases": cases,
    }
    (private / "context-audit.json").write_text(json.dumps(result, indent=2) + "\n")
    return cases


def write_ledger(output, cases, ledger):
    assert len(cases) == 9, "The access ledger expects nine sealed runs"
    repo = Path(__file__).resolve().parents[2]
    with (repo / "docs/agent-context-inventory.tsv").open() as inventory:
        rows = csv.DictReader(inventory, delimiter="\t")
        index = {row["path"]: row for row in rows if row["record"] == "file" and row["blob_oid"]}
    arms = "ABC"
    removed = {}
    access = {}
    for case in cases:
        sample, arm = case["sample"], case["condition"]
        manifest = json.loads((output / "private" / sample / "manifest.json").read_text())
        removed[arm] = set(manifest["changed_from_base"]) - {"AGENTS.md"}
        for command in case["access"]:
            for span in command["access"]:
                kind = {
                    "content shown by search": "visible_content",
                    "explicit text command": "explicit_read_attempt",
                }.get(span["kind"], "path_only")
                for path in span["paths"]:
                    access.setdefault((path, arm, kind), set()).add(sample)
    common = {path for path, row in index.items() if row["audience"] in {
        "product agent skills", "product agent discovery", "package documentation",
    }}
    paths = set().union(*removed.values(), common, {"AGENTS.md"})
    kinds = ("visible_content", "explicit_read_attempt", "path_only")
    with ledger.open("w", newline="") as data:
        writer = csv.writer(data, delimiter="\t", lineterminator="\n")
        writer.writerow([
            "path", "baseline_bytes", *[f"available_{arm}" for arm in arms],
            *[f"injected_{arm}" for arm in arms],
            *[f"{kind}_{arm}" for kind in kinds for arm in arms],
        ])
        for path in sorted(paths):
            writer.writerow([
                path, index[path]["bytes"], *[int(path not in removed[arm]) for arm in arms],
                *[3 if path == "AGENTS.md" else 0 for arm in arms],
                *[len(access.get((path, arm, kind), ())) for kind in kinds for arm in arms],
            ])

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--ledger", type=Path)
    args = parser.parse_args()
    output = args.output.resolve()
    cases = summarize(output)
    if args.ledger:
        write_ledger(output, cases, args.ledger)
