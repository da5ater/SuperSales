#!/usr/bin/env bash
# preflight.sh: may another piece start on this machine now?
# Prints the numbers and exits 1 when any gate fails.
#   MIN_AVAIL_GB  free RAM needed to start a piece      (default 6)
#   MAX_SWAP_PCT  swap (zram) used, percent of its size  (default 50)
#   MAX_META_PCT  btrfs metadata used on /home, percent  (default 90)
#   MIN_TMP_GB    free space on /tmp                     (default 2)
MIN_AVAIL_GB=${MIN_AVAIL_GB:-6}; MAX_SWAP_PCT=${MAX_SWAP_PCT:-50}
MAX_META_PCT=${MAX_META_PCT:-90}; MIN_TMP_GB=${MIN_TMP_GB:-2}
fail=0
avail=$(awk '/MemAvailable/{printf "%d", $2/1048576}' /proc/meminfo)
read -r st sf < <(awk '/SwapTotal/{t=$2}/SwapFree/{f=$2}END{print t, f}' /proc/meminfo)
swap=$(( st > 0 ? (st - sf) * 100 / st : 0 ))
meta=$(btrfs filesystem df /home 2>/dev/null | awk '/^Metadata/{for(i=1;i<=NF;i++){if($i~/^total=/)t=$i;if($i~/^used=/)u=$i}} function b(x){sub(/.*=/,"",x);sub(/,$/,"",x);m=1;if(x~/KiB/)m=1/1048576;if(x~/MiB/)m=1/1024;if(x~/TiB/)m=1024;gsub(/[A-Za-z]/,"",x);return x*m} END{if(t)print int(b(u)*100/b(t))}')
tmp=$(df -BG --output=avail /tmp | tail -1 | tr -dc 0-9)
check() { if [ "$2" = ok ]; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }
check "RAM available ${avail} GB (need >= $MIN_AVAIL_GB)" $([ "$avail" -ge "$MIN_AVAIL_GB" ] && echo ok)
check "swap used ${swap}% (max $MAX_SWAP_PCT%)"           $([ "$swap" -le "$MAX_SWAP_PCT" ] && echo ok)
[ -n "$meta" ] && check "btrfs metadata ${meta}% (max $MAX_META_PCT%)" $([ "$meta" -le "$MAX_META_PCT" ] && echo ok)
check "/tmp free ${tmp} GB (need >= $MIN_TMP_GB)"         $([ "$tmp" -ge "$MIN_TMP_GB" ] && echo ok)
exit $fail
