#!/usr/bin/env python3
"""EXAMPLE (Muse custom connector). Other agents: keep the HTTPS+Bearer calls, replace the credential injection with your own.

Call the Muse<->Antigravity bridge on the user's Windows PC via tailnet.

Usage:
  agy.py status|diagnose|screen|tasks
  agy.py result <task-id>
  agy.py send "<task text>"
  agy.py stop
"""
import json
import os
import sys
import urllib.parse
import urllib.request

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

HOST = "<your-machine>.<your-tailnet>.ts.net"
BASE = f"https://{HOST}"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def tunnel_proxy():
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy") or ""
    if not proxy:
        raise RuntimeError("HTTPS_PROXY not set; cannot reach tailnet")
    parts = urllib.parse.urlsplit(proxy)
    netloc = parts.hostname or ""
    if parts.username:
        auth = parts.username + (f":{parts.password}" if parts.password else "") + "@"
        netloc = auth + netloc
    return urllib.parse.urlunsplit((parts.scheme, f"{netloc}:3130", "", "", ""))


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    if data:
        req.add_header("content-type", "application/json")
    add_surrogate_to_request(req, "custom.antigravity-bridge", allowed_hosts=[HOST])
    opener = urllib.request.build_opener(
        NoRedirect(), urllib.request.ProxyHandler({"https": tunnel_proxy()})
    )
    try:
        with opener.open(req, timeout=30) as resp:
            return read_json_response(resp)
    except urllib.error.HTTPError as e:
        return {"http_status": e.code, "body": e.read().decode("utf-8", "replace")[:2000]}


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    cmd = sys.argv[1]
    if cmd in ("status", "diagnose", "screen", "tasks"):
        out = call("GET", "/" + cmd)
    elif cmd == "result":
        out = call("GET", "/result?id=" + urllib.parse.quote(sys.argv[2]))
    elif cmd == "send":
        out = call("POST", "/send", {"task": sys.argv[2]})
    elif cmd == "stop":
        out = call("POST", "/stop", {})
    else:
        print(__doc__)
        return 2
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
