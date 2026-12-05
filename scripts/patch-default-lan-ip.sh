#!/usr/bin/env bash
# 把固件默认 LAN IP 改成 192.168.10.254 —— 直接改 base-files 的默认配置生成器。
#
# 原理：package/base-files/files/bin/config_generate 里只有一处默认 LAN 地址：
#   lan) ipad=${ipaddr:-"192.168.1.1"} ;;
# 首次启动（/etc/config/network 不存在）时由它生成 network 配置，所以改这里
# 就等价于「全新安装的默认 IP」。保留数据升级时 /etc/config 被带回来，
# 不会执行这段，因此不会覆盖用户自己的设置 —— 这正是要的行为。
#
# 用法: patch-default-lan-ip.sh <openwrt 源码目录> [目标IP]
set -euo pipefail

SRC="${1:?用法: patch-default-lan-ip.sh <openwrt 源码目录> [目标IP]}"
NEW_IP="${2:-192.168.10.254}"

F="$SRC/package/base-files/files/bin/config_generate"
if [ ! -f "$F" ]; then
  echo "::error::找不到 $F"
  exit 1
fi

old=$(grep -o '192\.168\.1\.1' "$F" | head -1 || true)
if [ -z "$old" ]; then
  echo "::error::$F 里没有 192.168.1.1，结构可能变了"
  grep -n 'ipad=' "$F" | head -5 || true
  exit 1
fi

# 幂等：已经是目标值就跳过
if grep -q "ipaddr:-\"$NEW_IP\"" "$F"; then
  echo "  [skip] 默认 LAN IP 已经是 $NEW_IP"
  exit 0
fi

sed -i "s/192\.168\.1\.1/$NEW_IP/g" "$F"

if grep -q "192.168.1.1" "$F"; then
  echo "::error::替换后仍残留 192.168.1.1"
  exit 1
fi

echo "  [ok] 默认 LAN IP: 192.168.1.1 -> $NEW_IP"
grep -n 'ipad=' "$F" | head -3 | sed 's/^/      /'
