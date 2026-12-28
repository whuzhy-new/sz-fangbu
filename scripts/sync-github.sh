#!/usr/bin/env bash
# Run only after a successful Sites release, with its source.commit_sha.
set -euo pipefail
cd "$(dirname "$0")/.."
export GIT_TERMINAL_PROMPT=0

repo=https://github.com/whuzhy-new/sz-fangbu.git
branch=refs/heads/main
die() { printf '%s\n' "$1" >&2; exit 1; }

[[ $# == 1 && $1 =~ ^[0-9a-f]{40}$ ]] || die '请传入已发布版本的完整提交号。'
sha=$1
[[ $(git rev-parse HEAD) == "$sha" ]] || die '当前源码和发布提交不一致。'
git show "$sha:.openai/hosting.json" | node -e '
  const manifest = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (manifest.project_id !== "appgprj_6af0b57e9210819181598579a81beb8e") process.exit(1);
' || die '无法确认深圳房补地图的项目 ID。'

github_head() {
  git ls-remote --exit-code --refs "$repo" "$branch" | cut -f1
}

before=$(github_head)
if [[ $before == "$sha" ]]; then
  echo "GitHub main 已同步 $sha"
  exit 0
fi
git merge-base --is-ancestor "$before" "$sha" ||
  die '无法确认 GitHub main 是发布提交的祖先，已停止同步。'

# Check every commit, including files introduced and removed between releases.
range="$before..$sha"
paths=$(git log -m --format= --name-only "$range")
if grep -Eq '(^|/)(\.env($|\.)|\.dev\.vars($|\.)|analysis/private/|id_rsa$|id_ed25519$)|\.(pem|p12|pfx|key)$' <<< "$paths"; then
  die '待公开的历史中存在敏感文件路径，请先检查。'
fi
pattern='-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----|github_pat_[[:alnum:]_]{30,}|gh[pousr]_[[:alnum:]]{30,}|sk-[[:alnum:]_-]{32,}|AKIA[A-Z0-9]{16}'
matches=$(git log -m --format=%H -G"$pattern" "$range")
[[ -z $matches ]] || die '待公开的历史中存在疑似凭据，已停止同步。'

git push --no-follow-tags "$repo" "$sha:$branch"
after=$(github_head)
[[ $after == "$sha" ]] || die 'GitHub main 与发布提交不一致，请检查远端。'
echo "已同步 https://github.com/whuzhy-new/sz-fangbu/commit/$sha"
