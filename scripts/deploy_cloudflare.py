#!/usr/bin/env python3
"""Pure-Python Cloudflare Deployment Script for Wusper Parkour.
Deploys:
  1. Cloudflare Pages project 'wusper-parkour' (direct upload of public/)
  2. Custom domain 'parkour.wusper.com' + CNAME DNS record
  3. Cloudflare Worker 'wusper-parkour-mp' with Durable Objects (ParkourRoom, LobbyRegistry)
  4. Worker routes: parkour.wusper.com/api/* and parkour.wusper.com/ws/*
Reads CF_ACCOUNT_ID and CF_API_TOKEN from environment variables.
"""

import base64
import hashlib
import json
import mimetypes
import os
import sys
import urllib.error
import urllib.request
import uuid

UA = "Mozilla/5.0 (compatible; Google-Agent; +https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)"
PROJECT_NAME = "wusper-parkour"
WORKER_NAME = "wusper-parkour-mp"
DOMAIN = "parkour.wusper.com"
ZONE_NAME = "wusper.com"


def cf_request(method, url, token, payload=None, raw_body=None, content_type="application/json"):
    headers = {
        "Authorization": f"Bearer {token}",
        "User-Agent": UA,
    }
    data = None
    if raw_body is not None:
        data = raw_body
        headers["Content-Type"] = content_type
    elif payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            try:
                return resp.status, json.loads(raw) if raw else {}
            except Exception:
                return resp.status, {"raw": raw[:200]}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw}
        return e.code, body


def build_multipart(parts):
    """parts: list of (name, filename_or_None, content_type, bytes_data)"""
    boundary = "----WusperBoundary" + uuid.uuid4().hex
    chunks = []
    for name, filename, ctype, data in parts:
        chunks.append(f"--{boundary}\r\n".encode("utf-8"))
        disp = f'Content-Disposition: form-data; name="{name}"'
        if filename:
            disp += f'; filename="{filename}"'
        chunks.append((disp + "\r\n").encode("utf-8"))
        if ctype:
            chunks.append(f"Content-Type: {ctype}\r\n".encode("utf-8"))
        chunks.append(b"\r\n")
        chunks.append(data)
        chunks.append(b"\r\n")
    chunks.append(f"--{boundary}--\r\n".encode("utf-8"))
    return b"".join(chunks), f"multipart/form-data; boundary={boundary}"


def deploy_pages(account_id, token, public_dir):
    base = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/pages/projects"
    st, proj = cf_request("GET", f"{base}/{PROJECT_NAME}", token)
    if st == 404:
        st, proj = cf_request("POST", base, token, {"name": PROJECT_NAME, "production_branch": "main"})
        if st not in (200, 201):
            raise RuntimeError(f"Create Pages project failed: {st} {proj}")
        print(f"Created Cloudflare Pages project: {PROJECT_NAME}")
    else:
        print(f"Found Cloudflare Pages project: {PROJECT_NAME}")

    # Collect files and compute manifest hashes (Blake3/SHA256-32hex compatible with Pages Direct Upload)
    file_records = []
    manifest = {}
    for dirpath, _, filenames in os.walk(public_dir):
        for fn in sorted(filenames):
            full = os.path.join(dirpath, fn)
            rel = "/" + os.path.relpath(full, public_dir).replace("\\", "/")
            with open(full, "rb") as f:
                raw = f.read()
            ext = os.path.splitext(fn)[1].lstrip(".").lower()
            # Cloudflare Pages asset hash: first 32 hex chars of sha256(base64 + ext)
            b64 = base64.b64encode(raw).decode("ascii")
            h = hashlib.sha256((b64 + ext).encode("utf-8")).hexdigest()[:32]
            ctype = mimetypes.guess_type(fn)[0] or "application/octet-stream"
            manifest[rel] = h
            file_records.append((h, b64, ctype, rel))

    # Get upload JWT
    st, jwt_resp = cf_request("GET", f"{base}/{PROJECT_NAME}/upload-token", token)
    if st != 200 or not jwt_resp.get("success"):
        raise RuntimeError(f"Failed to get Pages upload token: {st} {jwt_resp}")
    jwt = jwt_resp["result"]["jwt"]

    # Check missing hashes
    all_hashes = list({r[0] for r in file_records})
    st, miss_resp = cf_request(
        "POST",
        "https://api.cloudflare.com/client/v4/pages/assets/check-missing",
        jwt,
        {"hashes": all_hashes},
    )
    missing = set(miss_resp.get("result", all_hashes)) if st == 200 else set(all_hashes)
    print(f"Pages assets total={len(file_records)}, uploading={len(missing)}")

    # Upload missing assets in batches
    to_upload = [
        {"key": h, "value": b64, "metadata": {"contentType": ctype}, "base64": True}
        for (h, b64, ctype, _) in file_records
        if h in missing
    ]
    batch_size = 8
    for i in range(0, len(to_upload), batch_size):
        batch = to_upload[i : i + batch_size]
        st, up_resp = cf_request(
            "POST",
            "https://api.cloudflare.com/client/v4/pages/assets/upload",
            jwt,
            batch,
        )
        if st != 200 or not up_resp.get("success"):
            raise RuntimeError(f"Asset upload batch failed: {st} {up_resp}")

    # Upsert hashes
    cf_request(
        "POST",
        "https://api.cloudflare.com/client/v4/pages/assets/upsert-hashes",
        jwt,
        {"hashes": all_hashes},
    )

    # Create deployment with manifest multipart
    body, ctype = build_multipart([
        ("manifest", None, "application/json", json.dumps(manifest).encode("utf-8")),
        ("branch", None, "text/plain", b"main"),
    ])
    st, dep = cf_request(
        "POST",
        f"{base}/{PROJECT_NAME}/deployments",
        token,
        raw_body=body,
        content_type=ctype,
    )
    if st not in (200, 201) or not dep.get("success"):
        raise RuntimeError(f"Pages deployment failed: {st} {dep}")
    dep_url = dep["result"].get("url")
    print(f"Cloudflare Pages deployed: {dep_url}")
    return dep_url


def configure_domain_and_dns(account_id, token):
    # Attach custom domain to Pages
    base = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/pages/projects/{PROJECT_NAME}/domains"
    st, doms = cf_request("GET", base, token)
    existing = [d["name"] for d in doms.get("result", [])] if st == 200 else []
    if DOMAIN not in existing:
        st, res = cf_request("POST", base, token, {"name": DOMAIN})
        print(f"Attach Pages custom domain {DOMAIN}: {st} {res.get('success')}")
    else:
        print(f"Pages custom domain {DOMAIN} already attached.")

    # Configure DNS CNAME for parkour.wusper.com -> wusper-parkour.pages.dev
    st, zdata = cf_request("GET", f"https://api.cloudflare.com/client/v4/zones?name={ZONE_NAME}", token)
    if st != 200 or not zdata.get("result"):
        raise RuntimeError(f"Could not find zone {ZONE_NAME}: {st} {zdata}")
    zone_id = zdata["result"][0]["id"]

    st, dns = cf_request("GET", f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records?name={DOMAIN}", token)
    records = dns.get("result", []) if st == 200 else []
    target = f"{PROJECT_NAME}.pages.dev"
    if not records:
        st, cr = cf_request(
            "POST",
            f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records",
            token,
            {"type": "CNAME", "name": DOMAIN, "content": target, "proxied": True, "ttl": 1},
        )
        print(f"Created DNS CNAME {DOMAIN} -> {target}: {st} {cr.get('success')}")
    else:
        rec_id = records[0]["id"]
        if records[0].get("content") != target:
            st, cr = cf_request(
                "PUT",
                f"https://api.cloudflare.com/client/v4/zones/{zone_id}/dns_records/{rec_id}",
                token,
                {"type": "CNAME", "name": DOMAIN, "content": target, "proxied": True, "ttl": 1},
            )
            print(f"Updated DNS CNAME {DOMAIN} -> {target}: {st} {cr.get('success')}")
        else:
            print(f"DNS CNAME {DOMAIN} -> {target} already configured.")
    return zone_id


def deploy_worker_and_routes(account_id, zone_id, token, worker_path):
    with open(worker_path, "rb") as f:
        worker_code = f.read()

    # Check if worker already exists (to decide whether to include v1 DO migration)
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/workers/scripts/{WORKER_NAME}"
    st_check, _ = cf_request("GET", url, token)

    metadata = {
        "main_module": "index.js",
        "compatibility_date": "2025-11-01",
        "bindings": [
            {"type": "durable_object_namespace", "name": "PARKOUR_ROOMS", "class_name": "ParkourRoom"},
            {"type": "durable_object_namespace", "name": "LOBBY_REGISTRY", "class_name": "LobbyRegistry"},
        ],
    }
    if st_check == 404:
        metadata["migrations"] = {
            "new_tag": "v1",
            "new_sqlite_classes": ["ParkourRoom", "LobbyRegistry"],
        }

    body, ctype = build_multipart([
        ("metadata", None, "application/json", json.dumps(metadata).encode("utf-8")),
        ("index.js", "index.js", "application/javascript+module", worker_code),
    ])
    st, res = cf_request("PUT", url, token, raw_body=body, content_type=ctype)
    if st not in (200, 201) or not res.get("success"):
        # Retry with standard new_classes if new_sqlite_classes not supported on plan
        if st_check == 404:
            metadata["migrations"] = {
                "new_tag": "v1",
                "new_classes": ["ParkourRoom", "LobbyRegistry"],
            }
            body, ctype = build_multipart([
                ("metadata", None, "application/json", json.dumps(metadata).encode("utf-8")),
                ("index.js", "index.js", "application/javascript+module", worker_code),
            ])
            st, res = cf_request("PUT", url, token, raw_body=body, content_type=ctype)
    if st not in (200, 201) or not res.get("success"):
        raise RuntimeError(f"Worker deploy failed: {st} {res}")
    print(f"Deployed Cloudflare Worker + Durable Objects: {WORKER_NAME}")

    # Bind Worker routes on parkour.wusper.com/api/* and parkour.wusper.com/ws/*
    routes_url = f"https://api.cloudflare.com/client/v4/zones/{zone_id}/workers/routes"
    st, rdata = cf_request("GET", routes_url, token)
    existing_patterns = {r["pattern"] for r in rdata.get("result", [])} if st == 200 else set()
    for pat in (f"{DOMAIN}/api/*", f"{DOMAIN}/ws/*"):
        if pat not in existing_patterns:
            st, rres = cf_request("POST", routes_url, token, {"pattern": pat, "script": WORKER_NAME})
            print(f"Bound Worker route {pat} -> {WORKER_NAME}: {st} {rres.get('success')}")
        else:
            print(f"Worker route {pat} already bound.")


def main():
    account_id = os.environ.get("CF_ACCOUNT_ID", "").strip()
    token = os.environ.get("CF_API_TOKEN", "").strip()
    if not account_id or not token:
        print("ERROR: CF_ACCOUNT_ID and CF_API_TOKEN environment variables are required.", file=sys.stderr)
        sys.exit(1)

    root_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    public_dir = os.path.join(root_dir, "public")
    worker_path = os.path.join(root_dir, "worker", "index.js")

    deploy_pages(account_id, token, public_dir)
    zone_id = configure_domain_and_dns(account_id, token)
    deploy_worker_and_routes(account_id, zone_id, token, worker_path)
    st_p, pres = cf_request(
        "POST",
        f"https://api.cloudflare.com/client/v4/zones/{zone_id}/purge_cache",
        token,
        {"purge_everything": True},
    )
    print(f"Purged Cloudflare zone cache: {st_p} {pres.get('success')}")
    print(f"ALL DONE! Live at https://{DOMAIN}")


if __name__ == "__main__":
    main()
