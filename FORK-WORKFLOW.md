# Maintaining the custom Pagefind fork

<!-- CUSTOM CHANGE: guide for the fork's local and test-build workflow. -->

This guide describes the intended workflow for the custom Pagefind fork. The GitHub Actions workflow is new: its first run and each target's output must be checked before relying on it. Quartz integration and exact-match highlighting are separate tasks.

## Repositories and local changes

The WSL checkout used during development is `~/projects/pagefind`. The fork is <https://github.com/tarasHQ/pagefind>. The original Pagefind repository is <https://github.com/Pagefind/pagefind>.

Do not replace the checkout or copy another repository over it. Preserve staged and unstaged work when switching branches or updating from upstream. The current patch was developed on upstream commit `189c45f2c8544937d685aad71b0a5f3020f34f97`, not on the official 1.6.0 release tag.

### One-time remote setup

First check the current remotes:

```bash
cd ~/projects/pagefind
git remote -v
git status --short
```

If `origin` still points to the original Pagefind repository and no remote called `upstream` exists, the following commands rename that remote and add the fork as `origin`. They do not change files, staging or commits:

```bash
git remote rename origin upstream
git remote add origin https://github.com/tarasHQ/pagefind.git
git remote -v
```

If the remotes already differ, inspect them before changing anything. GitHub may require authentication before a push. Do not paste credentials or access tokens into remote URLs or documentation.

## Local changes and tests

Make and review changes in the WSL checkout. Keep `CUSTOM CHANGE` markers and unrelated work intact. Useful inspection commands are:

```bash
git status --short
git --no-pager diff --cached --stat  # staged changes
git --no-pager diff --stat           # unstaged tracked changes
git --no-pager diff --cached          # complete staged diff
```

New untracked files appear in `git status`, not in the ordinary diff. Stage only the files you intend to commit. `git add` changes the staging area; it does not upload files. Commit and push only when ready. GitHub Actions cannot build local uncommitted changes.

The established local full-build commands, after installing the prerequisites described in `CONTRIBUTING.md`, are:

```bash
just install-npm
just build
cargo test --manifest-path pagefind_web/Cargo.toml --release
(cd pagefind_web_js && npm test)
npx -y toolproof@0.18.0 --skiphooks --path pagefind/integration_tests/exact_phrase --concurrency 1 --timeout 45 --browser-timeout 30
```

Browser tests need a working Chrome executable. `--skiphooks` assumes the current source has already been fully built. `just build` generates browser assets before building `target/release/pagefind` with extended language support. The WASM build clears `pagefind/vendor/wasm/*`; do not keep irreplaceable files there. Some install/build commands can update lockfiles, so review Git status afterward.

## Run a custom test build on GitHub

The workflow is `.github/workflows/custom-build.yml`. It is manual: it does not publish a release, create a tag, or publish packages. GitHub requires a manually dispatched workflow to exist on the repository's default branch before it can be started from the Actions page. Commit and push the workflow and desired source changes first; do not assume local staged work is included.

1. On the fork, open **Actions → Custom binary builds → Run workflow**. If prompted, enable Actions for the fork.
2. Select the branch or tag to build. The workflow checks out the commit selected for that run. Record the commit shown by the run; if a branch moves later, use the recorded commit, not its current tip, to identify the build.
3. Enter the upstream version you have synced to, followed by `-custom`, for example `1.7.0-custom` (no `v` prefix). If the source includes commits beyond that upstream release, explain the difference in the release notes. Repeated test builds can use the same version; use the source commit, Actions run and checksums to tell them apart. A matching version name does not mean the files are identical.
4. Start the run and wait for every target. The matrix builds standard and extended archives for Windows x64 and ARM64, Linux x64 and ARM64, macOS x64 and ARM64, and FreeBSD x64. These are the upstream release targets; availability and successful builds have not yet been verified for this fork.
5. On the completed run page, download the `custom-<target>` artifacts you want. Each successful target uploads two `.tar.gz` archives, `SHA256SUMS.txt`, and `BUILD-INFO.txt`. Artifacts are retained for 30 days, subject to repository and GitHub settings; save anything needed longer elsewhere.
6. Review the run summary and build logs. An individual target can upload an artifact even if another target fails. A complete release candidate requires all intended targets to succeed. On Linux x64 the workflow runs the web Rust tests, JS tests, Pagefind library tests, and the exact-phrase browser suite for both binary variants. Other targets are built, but this workflow does not establish that they run correctly. Test downloaded binaries on the systems you plan to use.

Each archive contains a `pagefind` executable (`pagefind.exe` on Windows). The extended variant adds word segmentation support for Chinese, Japanese and Thai; it is the variant used in the previous local tests. Both variants contain the browser assets produced during their build. Use the executable itself to generate the matching website assets.

The SHA-256 checksums detect accidental changes to downloaded archives; they do not independently prove who built them. On Linux, after extracting an Actions artifact into a directory containing its two archives and `SHA256SUMS.txt`:

```bash
sha256sum -c SHA256SUMS.txt
```

`BUILD-INFO.txt` records the commit, target, run link and tool versions. The workflow follows upstream's moving stable/nightly Rust toolchains and `npm install` approach: records are useful for diagnosis, but builds are not guaranteed to be reproducible. Inspect the run logs for failures, toolchain details and dependency changes. Checksums identify the produced files, not a guarantee that another build will produce identical bytes.

For a later manual release, keep the exact tested files and their checksums, and ensure the chosen tag points to the source commit recorded by that build. Release creation is not automated or implemented here.

## Existing upstream workflows in the fork

`.github/workflows/test.yml` also runs automatically on pushes to `main` and pull requests targeting `main`. After a successful push to `main`, it attempts an upstream staging-docs deployment using a secret. The fork may not have that secret, and this job may fail; do not configure upstream deployment credentials merely to make it pass. Review or disable that workflow in the fork if it is not wanted.

Do not run upstream `.github/workflows/release.yml` as the fork's release process without reviewing and adapting it: it includes package publication, documentation deployment, credentials and upstream-specific operations. The custom build workflow does none of those things.

## Bringing in upstream changes later

When ready to update, first preserve and commit your work or otherwise back it up, and ensure you understand the working-tree state. Fetching does not merge changes:

```bash
git status --short
git fetch upstream --tags
git log --oneline --decorate --max-count=15 upstream/main
```

Review the upstream changes before merging. Merge a deliberately chosen upstream commit or release into your custom branch, resolve conflicts carefully, and rerun local and GitHub tests. Do not blindly reset the fork to upstream: that could discard your patch. After updating, confirm the custom workflow still matches upstream's build scripts and supported targets.
