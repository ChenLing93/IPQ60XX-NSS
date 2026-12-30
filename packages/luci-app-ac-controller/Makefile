#
# LuCI 应用：AC 控制器（OpenWrt AC Controller 管理端）入口页
#
# 上游 ac-controller 没有 LuCI 页面：它是一个 Go 单二进制，自带 Web UI
# （默认监听 :8090），且响应头带 X-Frame-Options: DENY 与 CSP
# frame-ancestors 'none'，不能被嵌入 LuCI。本包只提供 LuCI 侧的入口与
# 配置页：
#   - 显示运行状态、初始管理员密码
#   - 按 http_addr 自动生成控制台地址，一键在新标签页打开
#   - 编辑 ac-controller 的 UCI 配置（保存并应用触发服务 reload）
#   - 重启服务
#
include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-ac-controller
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=MIT

LUCI_TITLE:=LuCI page for AC Controller
LUCI_DESCRIPTION:=Status, settings and embedded Web UI launcher for ac-controller
LUCI_DEPENDS:=+luci-base +rpcd +ac-controller
LUCI_PKGARCH:=all

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
