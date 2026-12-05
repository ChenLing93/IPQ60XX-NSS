#!/usr/bin/env bash
# 给 miniupnpd 的 init 打补丁：让生成的 /var/etc/miniupnpd.conf 带上
# 「映射生命周期 + 规则清理」这几个参数，防止客户端堆出上千条映射把服务拖死。
#
# 背景：
#   OpenWrt 的 miniupnpd.init 只写固定的一批参数，不写 min_lifetime /
#   max_lifetime / clean_ruleset_*，于是 miniupnpd 用自己的默认值。
#   某些客户端（BT、游戏平台）一口气申请几百上千条映射且不续期，
#   旧版本 OpenWrt 上确实出现过「1000 条后卡死」。
#
# 做法：在生成配置的那个 heredoc 里插入 4 行 echo，值可以用 uci 覆盖：
#   option min_lifetime 120
#   option max_lifetime 3600
#   option clean_ruleset_threshold 20
#   option clean_ruleset_interval 600
#
# 用法: patch-miniupnpd.sh <openwrt 源码目录>
set -euo pipefail

SRC="${1:?用法: patch-miniupnpd.sh <openwrt 源码目录>}"
INIT="$SRC/feeds/packages/net/miniupnpd/files/miniupnpd.init"

if [ ! -f "$INIT" ]; then
  echo "::warning::找不到 $INIT，跳过 miniupnpd 补丁"
  exit 0
fi

if grep -q 'miniupnpd-lifetime-patch' "$INIT"; then
  echo "  [skip] miniupnpd.init 已经打过补丁"
  exit 0
fi

MARK='# miniupnpd-lifetime-patch'

# 插在 upnpd_write_bool enable_natpmp 之前（即 conf 生成块内部）
if ! grep -q 'upnpd_write_bool enable_natpmp' "$INIT"; then
  echo "::warning::miniupnpd.init 结构变了，没找到插入点，跳过"
  exit 0
fi

python3 - "$INIT" "$MARK" <<'PY'
import sys, io

path, mark = sys.argv[1], sys.argv[2]
t = io.open(path, encoding='utf-8').read()

anchor = '\t\tupnpd_write_bool enable_natpmp'
block = (
    '\t\t# 映射生命周期 / 规则清理（' + mark + '）\n'
    '\t\techo "min_lifetime=${min_lifetime:-120}"\n'
    '\t\techo "max_lifetime=${max_lifetime:-3600}"\n'
    '\t\techo "clean_ruleset_threshold=${clean_ruleset_threshold:-20}"\n'
    '\t\techo "clean_ruleset_interval=${clean_ruleset_interval:-600}"\n'
)

if block.splitlines()[0] in t:
    print('  [skip] 已存在')
    sys.exit(0)

t = t.replace(anchor, block + anchor, 1)

# 变量声明 + config_get，允许用 uci 覆盖
decl_anchor = '\tlocal upnp_lease_file upnp_lease_file6 ipv6_disable ext_allow_private_ipv4\n'
decl_new = ('\tlocal upnp_lease_file upnp_lease_file6 ipv6_disable ext_allow_private_ipv4\n'
            '\tlocal min_lifetime max_lifetime clean_ruleset_threshold clean_ruleset_interval\n')
t = t.replace(decl_anchor, decl_new, 1)

get_anchor = '\tconfig_get ext_allow_private_ipv4 config ext_allow_private_ipv4 0\n'
get_new = (get_anchor +
           '\tconfig_get min_lifetime config min_lifetime 120\n'
           '\tconfig_get max_lifetime config max_lifetime 3600\n'
           '\tconfig_get clean_ruleset_threshold config clean_ruleset_threshold 20\n'
           '\tconfig_get clean_ruleset_interval config clean_ruleset_interval 600\n')
t = t.replace(get_anchor, get_new, 1)

io.open(path, 'w', encoding='utf-8', newline='\n').write(t)
print('  [ok] miniupnpd.init 已加入 min/max lifetime + 清理参数')
PY

grep -n 'miniupnpd-lifetime-patch\|min_lifetime\|clean_ruleset' "$INIT" | sed 's/^/    /'
