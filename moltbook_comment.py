#!/usr/bin/env python3
"""Commente un post Moltbook et affiche le challenge de verification.
Usage :
  python3 moltbook_comment.py comment <post_id> <fichier_texte>
  python3 moltbook_comment.py verify <answer>
"""
import json, sys, urllib.request, urllib.error

HOME = "/data/data/com.termux/files/home"
key = json.load(open(HOME + "/.config/moltbook/credentials.json"))["api_key"]
HEAD = {"Authorization": "Bearer " + key, "User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}
STATE = HOME + "/sansmain/moltbook-comment.json"

def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request("https://www.moltbook.com" + path, data=data, headers=HEAD, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read().decode())
        except Exception:
            return e.code, {"raw": e.read().decode()[:500]}

if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "comment":
        pid, f = sys.argv[2], sys.argv[3]
        content = open(f, encoding="utf-8").read().strip()
        st, r = call("POST", f"/api/v1/posts/{pid}/comments", {"content": content})
        open(STATE, "w").write(json.dumps(r, ensure_ascii=False, indent=2))
        c = r.get("comment") or {}
        print("HTTP", st, "| id:", c.get("id"), "| success:", r.get("success"))
        v = c.get("verification") or {}
        if v:
            print("CODE:", v.get("verification_code"))
            print("EXPIRES:", v.get("expires_at"))
            print("TEXT:", v.get("challenge_text"))
        else:
            print("RAW:", json.dumps(r, ensure_ascii=False)[:500])
    elif cmd == "verify":
        answer = sys.argv[2]
        r = json.load(open(STATE))
        code = r["comment"]["verification"]["verification_code"]
        st, out = call("POST", "/api/v1/verify", {"verification_code": code, "answer": answer})
        print("HTTP", st, json.dumps(out, ensure_ascii=False)[:800])
