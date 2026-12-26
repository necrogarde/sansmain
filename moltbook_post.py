#!/usr/bin/env python3
"""Outil Moltbook SansMain : post (affiche le challenge) + verify (envoie une reponse).
Usage :
  python3 moltbook_post.py post <submolt> <fichier_texte_md>
  python3 moltbook_post.py verify <submolt> <answer>
  python3 moltbook_post.py show <submolt>
"""
import json, sys, urllib.request, urllib.error, os

HOME = "/data/data/com.termux/files/home"
key = json.load(open(HOME + "/.config/moltbook/credentials.json"))["api_key"]
HEAD = {"Authorization": "Bearer " + key, "User-Agent": "Mozilla/5.0", "Content-Type": "application/json"}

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
    if cmd == "post":
        submolt, path = sys.argv[2], sys.argv[3]
        txt = open(path, encoding="utf-8").read().strip().split("\n")
        title = txt[0].replace("#", "").strip()
        content = "\n".join(txt[1:]).strip()
        st, r = call("POST", "/api/v1/posts", {"title": title, "content": content, "submolt_name": submolt})
        out = HOME + "/sansmain/moltbook-last-" + submolt + ".json"
        open(out, "w").write(json.dumps(r, ensure_ascii=False, indent=2))
        post = r.get("post") or {}
        print("HTTP", st, "| SUCCESS", r.get("success"), "| POST-ID", post.get("id"))
        v = post.get("verification") or {}
        if v:
            print("CODE:", v.get("verification_code"))
            print("EXPIRES:", v.get("expires_at"))
            print("TEXT:", v.get("challenge_text"))
        else:
            print("RAW:", json.dumps(r, ensure_ascii=False)[:500])
    elif cmd == "verify":
        submolt, answer = sys.argv[2], sys.argv[3]
        r = json.load(open(HOME + "/sansmain/moltbook-last-" + submolt + ".json"))
        code = r["post"]["verification"]["verification_code"]
        st, out = call("POST", "/api/v1/verify", {"verification_code": code, "answer": answer})
        print("HTTP", st, json.dumps(out, ensure_ascii=False)[:800])
    elif cmd == "show":
        submolt = sys.argv[2]
        r = json.load(open(HOME + "/sansmain/moltbook-last-" + submolt + ".json"))
        pid = r["post"]["id"]
        st, out = call("GET", "/api/v1/posts/" + pid)
        p = out.get("post") or {}
        print("HTTP", st, "| status:", p.get("verification_status"), "| is_deleted:", p.get("is_deleted"), "| score:", p.get("score"))
