#!/usr/bin/env python3
"""CUSTOM FUNCTION: prepare a draft release from a successful custom build."""

import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request


TARGETS = (
    "x86_64-pc-windows-msvc",
    "aarch64-pc-windows-msvc",
    "x86_64-unknown-linux-musl",
    "aarch64-unknown-linux-musl",
    "x86_64-apple-darwin",
    "aarch64-apple-darwin",
    "x86_64-unknown-freebsd",
)


def fail(message):
    raise RuntimeError(message)


def api(path, *, data=None, allow_not_found=False):
    url = os.environ["GITHUB_API_URL"] + "/repos/" + os.environ["GITHUB_REPOSITORY"] + path
    body = json.dumps(data).encode() if data is not None else None
    request = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": "Bearer " + os.environ["GH_TOKEN"],
            "Accept": "application/vnd.github+json",
            "Content-Type": "application/json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    try:
        with urllib.request.urlopen(request) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        if error.code == 404 and allow_not_found:
            return None
        fail(f"GitHub API request failed ({error.code}): {path}: {error.read().decode(errors='replace')}")


def one_field(text, name):
    prefix = name + ": "
    values = [line[len(prefix):] for line in text.splitlines() if line.startswith(prefix)]
    if len(values) != 1:
        fail(f"Expected exactly one {name} field in build information")
    return values[0]


def main():
    run_id = os.environ["BUILD_RUN_ID"]
    if not re.fullmatch(r"[0-9]+", run_id):
        fail("Build run ID must contain digits only; copy it from the Actions run URL")

    run = api("/actions/runs/" + run_id)
    workflow = api("/actions/workflows/custom-build.yml")
    repository = os.environ["GITHUB_REPOSITORY"]
    if run["workflow_id"] != workflow["id"] or run["event"] != "workflow_dispatch":
        fail("The selected run is not a manually started custom build")
    if run["status"] != "completed" or run["conclusion"] != "success":
        fail("The selected custom build has not completed successfully")
    if run["repository"]["full_name"].lower() != repository.lower() or run["head_repository"]["full_name"].lower() != repository.lower():
        fail("The build must belong to this repository and use its own source")
    commit = run["head_sha"]
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        fail("Invalid source commit returned by GitHub")

    subprocess.run(
        ["gh", "run", "download", run_id, "--repo", repository, "--pattern", "custom-*", "--dir", "build-artifacts"],
        check=True,
    )
    root = Path("build-artifacts")
    expected_dirs = {"custom-" + target for target in TARGETS}
    if not root.is_dir() or {item.name for item in root.iterdir()} != expected_dirs:
        fail("Expected exactly one artifact for each of the seven targets")

    output = Path("release-assets")
    output.mkdir()
    expected_run_url = f"{os.environ['GITHUB_SERVER_URL']}/{repository}/actions/runs/{run_id}"
    version = None
    assets = []
    for target in TARGETS:
        directory = root / ("custom-" + target)
        info_path = directory / "BUILD-INFO.txt"
        checksum_path = directory / "SHA256SUMS.txt"
        info = info_path.read_text(encoding="utf-8")
        candidate = one_field(info, "Version")
        if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+-custom", candidate):
            fail(f"Invalid build version for {target}: {candidate}")
        if version is None:
            version = candidate
        if candidate != version or one_field(info, "Source commit") != commit:
            fail(f"Version or source commit does not match for {target}")
        if one_field(info, "Target") != target or one_field(info, "Run") != expected_run_url:
            fail(f"Build target or run does not match for {target}")

        names = {
            f"pagefind-v{version}-{target}.tar.gz",
            f"pagefind_extended-v{version}-{target}.tar.gz",
        }
        if {item.name for item in directory.iterdir()} != names | {"BUILD-INFO.txt", "SHA256SUMS.txt"}:
            fail(f"Missing or unexpected files for {target}")
        checksums = {}
        for line in checksum_path.read_text(encoding="utf-8").splitlines():
            match = re.fullmatch(r"([0-9a-fA-F]{64}) [ *](.+)", line)
            if not match or match.group(2) in checksums:
                fail(f"Invalid checksum file for {target}")
            checksums[match.group(2)] = match.group(1).lower()
        if set(checksums) != names:
            fail(f"Checksum entries do not match archives for {target}")
        for name in sorted(names):
            path = directory / name
            digest = hashlib.sha256()
            with path.open("rb") as archive:
                for chunk in iter(lambda: archive.read(1024 * 1024), b""):
                    digest.update(chunk)
            if digest.hexdigest() != checksums[name]:
                fail(f"Checksum mismatch: {name}")
            assets.append(str(path))
            # CUSTOM CHANGE: match upstream's per-archive checksum naming.
            checksum_asset = output / f"{name}.sha256"
            checksum_asset.write_text(f"{checksums[name]}  {name}\n", encoding="utf-8")
            assets.append(str(checksum_asset))

    tag = "v" + version
    encoded_tag = urllib.parse.quote(tag, safe="")
    if api("/git/ref/tags/" + encoded_tag, allow_not_found=True) is not None:
        fail(f"Tag {tag} already exists; refusing to change it")
    if api("/releases/tags/" + encoded_tag, allow_not_found=True) is not None:
        fail(f"Release {tag} already exists; refusing to change it")

    notes = output / "release-notes.md"
    notes.write_text(
        f"Custom Pagefind build `{version}`.\n\n"
        f"Source commit: `{commit}`\n\nBuild run: {expected_run_url}\n\n"
        "Includes standard and extended binaries. The custom build runs focused tests "
        "on Linux x64; other targets are built but not runtime-tested by that workflow. "
        "Review and update these notes before publishing.\n",
        encoding="utf-8",
    )
    print(f"Creating tag {tag} at {commit} and preparing a draft from run {run_id}", flush=True)
    api("/git/refs", data={"ref": "refs/tags/" + tag, "sha": commit})
    print("Tag created. If draft creation fails, inspect the tag and draft before retrying.", flush=True)
    subprocess.run(
        ["gh", "release", "create", tag, "--repo", repository, "--verify-tag", "--draft", "--title", f"Pagefind {version}", "--notes-file", str(notes), *assets],
        check=True,
    )
    print("Draft created. Review it on GitHub and publish it manually when ready.")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, subprocess.CalledProcessError, KeyError, ValueError) as error:
        print(f"Error: {error}", file=sys.stderr)
        sys.exit(1)
