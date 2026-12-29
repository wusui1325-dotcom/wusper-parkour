#!/usr/bin/env python3
"""Pure-Python GitHub Repository Creator & Pusher (Git Data API).
Reads GITHUB_PAT from environment variable. Never hardcode tokens in source files.
"""

import base64
import json
import os
import sys
import urllib.error
import urllib.request

UA = "Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)"
REPO_NAME = os.environ.get("GITHUB_REPO", "wusper-parkour")
REPO_DESC = "3D sunny urban railway parkour game inspired by Subway Surfers with real-time Cloudflare Durable Objects multiplayer, AI race, and 2P split-screen."
HOMEPAGE = "https://parkour.wusper.com"


def gh_request(method, url, token, payload=None):
    headers = {
        "Authorization": f"token {token}",
        "Accept": "application/vnd.github+json",
        "User-Agent": UA,
    }
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw}
        return e.code, body


def collect_files(root_dir):
    files = []
    for dirpath, dirnames, filenames in os.walk(root_dir):
        dirnames[:] = [d for d in dirnames if d not in {".git", "__pycache__", "node_modules", ".wrangler"}]
        for fn in sorted(filenames):
            if fn.startswith(".env") or fn.endswith(".pyc"):
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, root_dir).replace("\\", "/")
            files.append((rel, full))
    return files


def main():
    token = os.environ.get("GITHUB_PAT", "").strip()
    if not token:
        print("ERROR: GITHUB_PAT environment variable is required.", file=sys.stderr)
        sys.exit(1)

    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    st, user = gh_request("GET", "https://api.github.com/user", token)
    if st != 200:
        print("ERROR: Failed to authenticate GitHub user:", st, user, file=sys.stderr)
        sys.exit(1)
    owner = user["login"]
    print(f"Authenticated as GitHub user: {owner}")

    # Create repository if it does not exist
    st, repo = gh_request("GET", f"https://api.github.com/repos/{owner}/{REPO_NAME}", token)
    if st == 404:
        st, repo = gh_request(
            "POST",
            "https://api.github.com/user/repos",
            token,
            {
                "name": REPO_NAME,
                "description": REPO_DESC,
                "homepage": HOMEPAGE,
                "private": False,
                "auto_init": True,
            },
        )
        if st not in (200, 201):
            print("ERROR: Failed to create repo:", st, repo, file=sys.stderr)
            sys.exit(1)
        print(f"Created public repository: {repo['html_url']}")
    else:
        print(f"Using existing repository: {repo['html_url']}")

    # Fetch current main branch ref
    st, ref = gh_request("GET", f"https://api.github.com/repos/{owner}/{REPO_NAME}/git/ref/heads/main", token)
    if st != 200:
        print("ERROR: Could not read main ref:", st, ref, file=sys.stderr)
        sys.exit(1)
    parent_sha = ref["object"]["sha"]

    # Upload every file as a Git blob
    files = collect_files(root_dir)
    tree_entries = []
    for rel, full in files:
        with open(full, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        st, blob = gh_request(
            "POST",
            f"https://api.github.com/repos/{owner}/{REPO_NAME}/git/blobs",
            token,
            {"content": b64, "encoding": "base64"},
        )
        if st != 201:
            print(f"ERROR: Failed to create blob for {rel}:", st, blob, file=sys.stderr)
            sys.exit(1)
        tree_entries.append({
            "path": rel,
            "mode": "100644",
            "type": "blob",
            "sha": blob["sha"],
        })
        print(f"  Blob uploaded: {rel}")

    # Create full Git tree (without base_tree so deleted/stale files are clean)
    st, tree = gh_request(
        "POST",
        f"https://api.github.com/repos/{owner}/{REPO_NAME}/git/trees",
        token,
        {"tree": tree_entries},
    )
    if st != 201:
        print("ERROR: Failed to create tree:", st, tree, file=sys.stderr)
        sys.exit(1)

    # Create commit
    commit_msg = os.environ.get(
        "COMMIT_MSG",
        "Initial release: Wusper Parkour 3D subway runner with Cloudflare multiplayer",
    )
    st, commit = gh_request(
        "POST",
        f"https://api.github.com/repos/{owner}/{REPO_NAME}/git/commits",
        token,
        {
            "message": commit_msg,
            "tree": tree["sha"],
            "parents": [parent_sha],
        },
    )
    if st != 201:
        print("ERROR: Failed to create commit:", st, commit, file=sys.stderr)
        sys.exit(1)

    # Update main branch ref
    st, upd = gh_request(
        "PATCH",
        f"https://api.github.com/repos/{owner}/{REPO_NAME}/git/refs/heads/main",
        token,
        {"sha": commit["sha"], "force": False},
    )
    if st != 200:
        print("ERROR: Failed to update refs/heads/main:", st, upd, file=sys.stderr)
        sys.exit(1)

    print(f"SUCCESS: Pushed {len(tree_entries)} files to https://github.com/{owner}/{REPO_NAME} (commit {commit['sha'][:7]})")


if __name__ == "__main__":
    main()
