#
# LuCI 应用：连接明细（TCP / UDP）
#
# 页面读 /usr/bin/conntrack-top 输出的 JSON，显示：
#   - 总连接数 / TCP / UDP / UDP:443（QUIC）四项统计
#   - 占用最多的来源 IP、目标端口
#   - 可筛选的明细表（协议、源 IP:端口、目标 IP:端口、状态、剩余超时）
#
# 数据源是 /proc/net/nf_conntrack，不依赖 conntrack 命令。
#
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-conntrack-top
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0

LUCI_TITLE:=LuCI connections detail (TCP/UDP)
LUCI_DESCRIPTION:=Show conntrack entries with per-protocol counts, top talkers and per-flow detail
# 不依赖 conntrack-tools：脚本直接读 /proc/net/nf_conntrack。
# 这棵树的 feed 里没有 conntrack-tools，声明依赖会让 package/install 直接失败。
LUCI_PKGARCH:=all

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
