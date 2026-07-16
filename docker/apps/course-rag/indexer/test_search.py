#!/usr/bin/env python3
import json
import os
import sys
import urllib.request

KEY = os.environ["OPENROUTER_API_KEY"]
QUERY = sys.argv[1] if len(sys.argv) > 1 else "how do I render my animation"


def http_json(url, data=None, headers=None, method=None):
    headers = headers or {}
    body = json.dumps(data).encode("utf-8") if data is not None else None
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


emb = http_json(
    "https://openrouter.ai/api/v1/embeddings",
    data={"model": "openai/text-embedding-3-small", "input": [QUERY]},
    headers={"Authorization": f"Bearer {KEY}"},
)
vector = emb["data"][0]["embedding"]

results = http_json(
    "http://127.0.0.1:6333/collections/course_transcripts/points/search",
    data={"vector": vector, "limit": 3, "with_payload": True},
    method="POST",
)

print(f"Query: {QUERY}\n")
for r in results["result"]:
    p = r["payload"]
    print(f"score={r['score']:.3f} | {p['course']} / {p['video_filename']} @ {p['start_seconds']:.0f}s")
    print(f"  text: {p['text'][:150]}")
    print(f"  link: {p['jellyfin_link']}")
    print()
