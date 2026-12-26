#!/bin/bash
# Claude Code statusline — truecolor RGB gradient edition
# branch | context bar+emoji+pct | model | subagent dang chay

input=$(cat)

# claude-opus-5[1m] -> Opus 5 ; claude-haiku-4-5-20251001 -> Haiku 4.5
pretty_model() {
  printf '%s' "$1" \
    | sed -E 's/^claude-//; s/\[[0-9]+m\]$//; s/-20[0-9]{6}$//' \
    | awk -F- '{v=""; for(i=2;i<=NF;i++) v = v (i>2 ? "." : "") $i;
                printf "%s%s %s", toupper(substr($1,1,1)), substr($1,2), v}' \
    | sed -E 's/ +$//'
}

cwd=$(echo "$input" | jq -r '.workspace.current_dir // .cwd // empty')
[ -z "$cwd" ] && cwd="$PWD"

used_pct=$(echo "$input" | jq -r '.context_window.used_percentage // 0')
model_id=$(echo "$input" | jq -r '.model.id // empty')
if [ -n "$model_id" ]; then
  model_name=$(pretty_model "$model_id")
else
  model_name=$(echo "$input" | jq -r '.model.display_name // empty')
fi


branch=""
if git -C "$cwd" --no-optional-locks rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  branch=$(git -C "$cwd" --no-optional-locks branch --show-current 2>/dev/null)
  [ -z "$branch" ] && branch=$(git -C "$cwd" --no-optional-locks rev-parse --short HEAD 2>/dev/null)
fi

# --- palette ---
RESET='\033[0m'
CYAN_BOLD='\033[1;38;2;0;220;220m'
YELLOW='\033[38;2;230;200;40m'
BLUE='\033[38;2;90;160;255m'
MAGENTA='\033[38;2;220;60;220m'
GREEN='\033[38;2;0;200;80m'
RED='\033[38;2;220;40;20m'
ORANGE='\033[38;2;230;140;20m'
GRAY='\033[38;2;110;110;110m'
SEP="${GRAY} \xe2\x94\x82 ${RESET}"

pct_int=${used_pct%.*}
case "$pct_int" in ''|*[!0-9]*) pct_int=0 ;; esac

# emoji + percentage color by usage tier
if [ "$pct_int" -lt 20 ]; then
  emoji="\xf0\x9f\x9f\xa2"   # 🟢
  pct_color="$GREEN"
elif [ "$pct_int" -lt 70 ]; then
  emoji="\xe2\x9a\xa1"       # ⚡
  pct_color="$YELLOW"
elif [ "$pct_int" -lt 90 ]; then
  emoji="\xf0\x9f\x94\xa5"   # 🔥
  pct_color="$ORANGE"
else
  emoji="\xf0\x9f\x9a\xa8"   # 🚨
  pct_color="$RED"
fi

# 20-block truecolor gradient bar: green(0,200,80) -> yellow(220,200,0) -> red(220,40,20)
bar=$(awk -v pct="$pct_int" 'BEGIN{
  filled = int(pct/100*20 + 0.5)
  if (filled > 20) filled = 20
  out = ""
  for (i = 1; i <= 20; i++) {
    if (i <= filled) {
      ratio = i / 20
      if (ratio <= 0.5) {
        t = ratio / 0.5
        r = int(0   + t*(220-0))
        g = int(200 + t*(200-200))
        b = int(80  + t*(0-80))
      } else {
        t = (ratio - 0.5) / 0.5
        r = 220
        g = int(200 + t*(40-200))
        b = int(0   + t*(20-0))
      }
      out = out sprintf("\033[38;2;%d;%d;%dm\342\226\210", r, g, b)
    } else {
      out = out "\033[38;2;60;60;60m\342\226\210"
    }
  }
  printf "%s", out
}')


# --- subagent dang chay ---
sub_seg=""
sess_id=$(echo "$input" | jq -r '.session_id // empty')
tpath=$(echo "$input" | jq -r '.transcript_path // empty')
if [ -n "$sess_id" ] && [ -n "$tpath" ] && [ -f "$tpath" ]; then
  sub_dir="$(dirname "$tpath")/$sess_id/subagents"
  if [ -d "$sub_dir" ]; then
    # chi doc phan cuoi nhat ky chinh cho re; du xa de thay dau vet ket thuc
    recent=$(tail -n 3000 "$tpath" 2>/dev/null)
    sub_models=""
    sub_n=0
    for f in $(find "$sub_dir" -maxdepth 1 -name 'agent-*.jsonl' -newermt '-900 seconds' 2>/dev/null); do
      meta="${f%.jsonl}.meta.json"
      tuid=""
      [ -f "$meta" ] && tuid=$(jq -r '.toolUseId // empty' "$meta" 2>/dev/null)
      # luc spawn chi co 2 dong (tool_use + async_launched); xong thi harness
      # xep hang thong bao -> xuat hien dong queue-operation mang id nay
      if [ -n "$tuid" ] && printf '%s' "$recent" \
           | grep -F "$tuid" | grep -q '"type":"queue-operation"'; then
        continue
      fi
      raw=$(tail -n 60 "$f" 2>/dev/null | jq -rs '[.[]|select(.message.model)]|last|.message.model // empty' 2>/dev/null)
      [ -z "$raw" ] && continue
      name=$(pretty_model "$raw")
      [ -z "$name" ] && continue
      sub_n=$((sub_n + 1))
      if [ -z "$sub_models" ]; then sub_models="$name"; else sub_models="${sub_models} \xc2\xb7 ${name}"; fi
    done
    [ "$sub_n" -gt 0 ] && sub_seg="\xe2\x9a\x99 ${sub_models}"
  fi
fi

out=""

if [ -n "$branch" ]; then
  out="${CYAN_BOLD}\xf0\x9f\x8c\xbf (${branch})${RESET}"
fi

ctx="${bar}${RESET} ${emoji} ${pct_color}${pct_int}%${RESET}"
if [ -n "$out" ]; then
  out="${out}${SEP}${ctx}"
else
  out="$ctx"
fi

if [ -n "$model_name" ]; then
  out="${out}${SEP}${MAGENTA}${model_name}${RESET}"
fi

if [ -n "$sub_seg" ]; then
  out="${out}${SEP}${BLUE}${sub_seg}${RESET}"
fi

printf "%b\n" "$out"

