#!/usr/bin/env bash
# 给 MaoFan 的 NAT 探针打两个补丁：
#
# 1) maofan-run：探测期间临时放行 UDP 入站。
#    原因：判断“全锥形”需要收到 STUN 服务器替代地址主动发来的包，
#    而路由器 input 策略是 drop，这个无 conntrack 记录的包会被丢掉，
#    探针只能保守地报 NAT3。实测放行后同一探针立刻变成 NAT1。
#    做法：探测前 nft insert 一条只放行 UDP 的规则（带注释），结束后按 handle 删除。
#
# 2) 权限：包里 /etc/init.d/maofan-collector 是 0644，装进固件后
#    /etc/init.d/maofan-collector start 会 Permission denied，
#    导致采集器根本没跑（主页数据不刷新）。这里统一补 0755。
#
# 用法: patch-maofan.sh <openwrt 源码目录>
set -euo pipefail

SRC="${1:?用法: patch-maofan.sh <openwrt 源码目录>}"

found=0
while IFS= read -r run; do
  found=1
  if grep -q 'maofan-nat-probe' "$run"; then
    echo "  [skip] 已打过补丁: ${run#$SRC/}"
    continue
  fi
  python3 - "$run" <<'PY'
import io, sys
p = sys.argv[1]
t = io.open(p, encoding='utf-8').read()

if 'pinhole_up()' not in t:
    helper = '''
# ── NAT 检测的临时放行（构建补丁）──────────────────────────────────
# 判断“全锥形”需要接收 STUN 服务器替代地址主动发来的 UDP 包，
# 路由器 input 策略会把它丢掉，导致类型被误判为 NAT3。
# 探测期间（≤60 秒）临时放行 UDP，结束立即删除。
PINHOLE_COMMENT="maofan-nat-probe"

pinhole_up() {
	command -v nft >/dev/null 2>&1 || return 0
	nft insert rule inet fw4 input meta l4proto udp counter accept comment "$PINHOLE_COMMENT" 2>/dev/null
}

pinhole_down() {
	command -v nft >/dev/null 2>&1 || return 0
	h=$(nft -a list chain inet fw4 input 2>/dev/null | awk -v c="$PINHOLE_COMMENT" 'index($0,c){print $NF; exit}')
	[ -n "$h" ] && nft delete rule inet fw4 input handle "$h" 2>/dev/null
}
'''
    # 插在 case 之前
    idx = t.index('case "$1" in')
    t = t[:idx] + helper + '\n' + t[idx:]

t = t.replace('nat) limit=60; /usr/bin/ucode /usr/share/maofan/stun.uc & ;;',
              'nat) limit=60; pinhole_up; /usr/bin/ucode /usr/share/maofan/stun.uc & ;;')

# 退出路径也要删规则
t = t.replace("trap 'kill -TERM \"$child\" \"$guard\" 2>/dev/null; exit 1' INT TERM",
              "trap 'kill -TERM \"$child\" \"$guard\" 2>/dev/null; pinhole_down; exit 1' INT TERM")
if 'pinhole_down\nexit "$status"' not in t:
    t = t.replace('exit "$status"', 'pinhole_down\nexit "$status"')

io.open(p, 'w', encoding='utf-8', newline='\n').write(t)
print('  [ok] 已打 NAT 探针放行补丁')
PY
done < <(find "$SRC/package" -path '*/root/usr/libexec/maofan-run' -type f 2>/dev/null)

[ "$found" = "1" ] || echo "::warning::没找到 maofan-run（本次没有 MaoFan 包？）"

# 修可执行位：init 脚本、libexec 工具
while IFS= read -r f; do
  chmod 0755 "$f"
  echo "  [chmod] ${f#$SRC/}"
done < <(find "$SRC/package" \( -path '*/root/etc/init.d/*' -o -path '*/root/usr/libexec/*' \) -type f 2>/dev/null)
