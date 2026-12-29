#!/bin/bash
# sounds.sh: put this computer's own sounds on the board (sound.js reads sounds/<kind>-*.mp3).
#   sounds.sh import [folder]   copy known sound files from a folder (default ~/Downloads) under the board's names
#   sounds.sh voice             make the voices with this Mac's own voice
#   sounds.sh music <files or folder>   add background music (music/, played in name order)
#   sounds.sh list              what each kind plays now
# The files stay in sounds/ and are never committed: the repository is public and the sounds may belong to others.
# Sounds that a run replaces move to sounds/before/.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"; DIR="${BOARD_SOUNDS:-$HERE/sounds}"; mkdir -p "$DIR"
KINDS="start done decide error"
word() { case "$1" in start) echo "일을 시작할 때";; done) echo "답이 오거나 일이 끝났을 때";; decide) echo "정할 것이나 직접 할 일이 생겼을 때";; error) echo "멈추거나 실패했을 때";; esac; }
# the kind of a known file name (compared in lower case, letters and digits only; a browser's 「 (1)」 is dropped)
kind_of() { case "$1" in
  rightawaysir|ordersreceived|scvyes7kr|scvyes1kr) echo start;;
  jobsfinished|jobfinished|workcomplete|jobsdone|scvcomplete1kr) echo done;;
  orderscapn|yessir|scvwhat1kr|scvwhat4kr) echo decide;;
  somethingsintheway|cantbuildthere|scvblockedkr|scvcantdokr) echo error;;
  esac; }
aside() { for f in "$DIR/$1".* "$DIR/$1"-*; do [ -f "$f" ] && mkdir -p "$DIR/before" && mv -f "$f" "$DIR/before/"; done; return 0; }
list() { for k in $KINDS; do n=""; for f in "$DIR/$k".* "$DIR/$k"-*; do [ -f "$f" ] && n="$n $(basename "$f")"; done; echo "$(word $k):${n:- 기본 소리}"; done; }

import() {
  src="${1:-$HOME/Downloads}"; [ -d "$src" ] || { echo "폴더가 없습니다: $src"; exit 1; }
  tmp="$(mktemp -d)"; count=0
  while IFS= read -r -d '' f; do
    b="$(basename "$f")"; ext="$(echo "${b##*.}" | tr 'A-Z' 'a-z')"
    k="$(echo "${b%.*}" | sed -E 's/ *\([0-9]+\)$//' | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9')"; kind="$(kind_of "$k")"
    [ -n "$kind" ] && cp "$f" "$tmp/$kind-$k.$ext" && count=$((count + 1))
  done < <(find "$src" -maxdepth 2 -type f \( -iname '*.mp3' -o -iname '*.m4a' -o -iname '*.wav' -o -iname '*.ogg' \) -print0 2>/dev/null)
  if [ "$count" = 0 ]; then rm -rf "$tmp"; echo "아는 이름의 소리 파일이 없습니다: $src"; echo "직접 넣으려면 $DIR 에 start · done · decide · error 이름으로 두세요(예: done.mp3)."; exit 1; fi
  for k in $KINDS; do ls "$tmp/$k-"* >/dev/null 2>&1 && aside $k; done
  mv -f "$tmp"/* "$DIR/"; rm -rf "$tmp"; list
}

voice() {
  command -v say >/dev/null || { echo "이 컴퓨터에는 say 명령이 없습니다. 맥에서만 만들 수 있습니다."; exit 1; }
  V="$(say -v '?' | grep '^Rocko' | grep en_US | sed 's/  *en_US.*//')"; V="${V:-Fred}"; tmp="$(mktemp -d)"
  while IFS='|' read -r name text; do say -v "$V" -r 190 -o "$tmp/$name.m4a" "$text" </dev/null || { rm -rf "$tmp"; echo "소리를 만들지 못했습니다."; exit 1; }; done <<'T'
start-1|Right away, sir.
start-2|On my way.
done-1|Job's finished.
decide-1|Awaiting your orders, boss.
decide-2|Need your call, sir.
error-1|We have a problem.
T
  for k in $KINDS; do aside $k; done; mv -f "$tmp"/* "$DIR/"; rm -rf "$tmp"; list
}
music() {
  [ $# -gt 0 ] || { echo "넣을 음악 파일이나 폴더를 적으세요: sounds.sh music ~/Downloads/음악"; exit 1; }
  mkdir -p "$HERE/music"; n=0
  while IFS= read -r -d '' f; do cp "$f" "$HERE/music/" && n=$((n + 1)); done < <(find "$@" -maxdepth 1 -type f \( -iname '*.mp3' -o -iname '*.m4a' -o -iname '*.wav' -o -iname '*.ogg' -o -iname '*.flac' \) -print0 2>/dev/null)
  [ "$n" -gt 0 ] || { echo "음악 파일이 없습니다."; exit 1; }
  echo "음악 $n개를 넣었습니다. 현황판 스피커 단추에서 「배경음악」을 켜세요."
}
case "${1:-}" in music) shift; music "$@";; import) import "${2:-}";; voice) voice;; list) list;; *) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 1;; esac
