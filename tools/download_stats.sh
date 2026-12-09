#!/bin/bash
# =============================================================================
# EyesRhythm — installer download counts per release, from GitHub.
#
# The website has no analytics by design, so release downloads are the
# main growth number. Run it weekly and note the totals after each post.
#
#   ./tools/download_stats.sh            # all releases
#   ./tools/download_stats.sh v1.7.0     # one release
# =============================================================================
set -e

REPO="pranaycv/EyeRhythm"
TAG="${1:-}"

if [ -n "$TAG" ]; then
    URL="https://api.github.com/repos/$REPO/releases/tags/$TAG"
else
    URL="https://api.github.com/repos/$REPO/releases?per_page=100"
fi

python3 - "$URL" "https://api.github.com/repos/$REPO" <<'PY'
import json
import sys
import urllib.request


def get(url):
    req = urllib.request.Request(url, headers={"Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


data = get(sys.argv[1])
releases = data if isinstance(data, list) else [data]
grand = 0
for rel in releases:
    total = 0
    print(f"{rel['tag_name']}  ({(rel.get('published_at') or '')[:10]})")
    for a in rel.get("assets", []):
        total += a["download_count"]
        print(f"    {a['download_count']:>6}  {a['name']}")
    print(f"    {total:>6}  total")
    grand += total
if len(releases) > 1:
    print(f"\nAll releases: {grand}")

repo = get(sys.argv[2])
print(f"\nStars: {repo['stargazers_count']}   Forks: {repo['forks_count']}   Watchers: {repo['subscribers_count']}")
PY
