'use strict';
'require view';
'require form';
'require uci';
'require fs';
'require ui';
'require poll';

/*
 * AC 控制器（OpenWrt_AC-Controller 的 ac-controller 管理端）的 LuCI 入口页。
 *
 * 说明：
 *   - 上游 ac-controller 没有 LuCI 页面，它自带一个 Go Web 管理台（默认 :8090）。
 *   - 该 Web 管理台的响应头是 X-Frame-Options: DENY、
 *     CSP frame-ancestors 'none'，无法放进 LuCI 的 iframe 里。
 *   - 因此本页做三件事：显示状态与初始密码、按 http_addr 生成控制台地址并
 *     在新标签页打开、编辑 ac-controller 的 UCI 配置。
 */

var INFO_BIN = '/usr/bin/ac-controller-info';

function parseKV(text) {
	var out = {};
	String(text || '').split('\n').forEach(function(line) {
		var i = line.indexOf('=');
		if (i > 0)
			out[line.substring(0, i).trim()] = line.substring(i + 1).trim();
	});
	return out;
}

/*
 * 把 http_addr 转成浏览器可直接打开的 URL。
 *   :8090 / 0.0.0.0:8090 / [::]:8090  -> 用当前 LuCI 访问的主机名（即路由器地址）
 *   192.168.10.254:8090 等字面地址       -> 原样使用
 *   返回 null 表示无法解析（页面会提示去检查配置）。
 */
function serviceUrl(httpAddr) {
	var addr = String(httpAddr || '').trim() || ':8090';
	var host = '';
	var port = '';
	var m;

	if ((m = addr.match(/^:(\d+)$/)) ||
	    (m = addr.match(/^(?:0\.0\.0\.0|\[::\]):(\d+)$/))) {
		host = window.location.hostname || '';
		port = m[1];
	} else if ((m = addr.match(/^(\[[0-9a-fA-F:]+\]|[^:\/\s]+):(\d+)$/))) {
		host = m[1];
		port = m[2];
	} else if ((m = addr.match(/^(\d+)$/))) {
		host = window.location.hostname || '';
		port = m[1];
	} else {
		return null;
	}

	if (!host)
		return null;
	if (host.indexOf(':') >= 0 && host.charAt(0) !== '[')
		host = '[' + host + ']';
	return 'http://' + host + ':' + port + '/';
}

function readInfo() {
	return fs.exec(INFO_BIN).then(function(res) {
		return parseKV(res && res.stdout);
	}).catch(function() {
		return { running: '0' };
	});
}

function cfgValue(key, fallback) {
	var v = uci.get('ac-controller', 'controller', key);
	return (v != null && String(v) !== '') ? String(v) : fallback;
}

function validatePassword(section_id, value) {
	var v = String(value || '').trim();
	if (!v)
		return true;
	if (v.length < 12 || v === '123456')
		return _('首次初始化密码至少 12 位，且不能是 123456。');
	return true;
}

function validateListen(section_id, value) {
	var v = String(value || '').trim();
	if (!v)
		return true;
	if (!/^(:\d+|\[[0-9a-fA-F:]+\]:\d+|[^:\/\s]+:\d+)$/.test(v))
		return _('格式应为 :8090、0.0.0.0:8090 或 192.168.10.254:8090。');
	return true;
}

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('ac-controller').then(function() {
				return true;
			}).catch(function() {
				return false;
			}),
			readInfo()
		]).then(function(r) {
			return {
				configOk: r[0],
				info: r[1]
			};
		});
	},

	render: function(data) {
		var self = this;
		this.info = (data && data.info) || {};

		if (!data || !data.configOk) {
			return E('div', {}, [
				E('h2', {}, _('AC 控制器')),
				E('div', { class: 'alert-message warning' },
					_('没有找到 /etc/config/ac-controller —— ac-controller 可能没有安装，或配置文件被删除。'))
			]);
		}

		this.card = E('div', { class: 'cbi-section', 'aria-live': 'polite' });

		/* 标题由页面自己画（状态卡片在表单之前，Map 的标题会在表单位置）。 */
		var m = new form.Map('ac-controller', '', '');

		var s = m.section(form.NamedSection, 'controller', 'controller', _('AC 控制器设置'));
		s.anonymous = true;
		s.addremove = false;

		var o = s.option(form.Flag, 'enabled', _('启用'),
			_('关闭后保存并应用会停止服务，并且不随开机启动。'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.Value, 'http_addr', _('Web / API 监听地址'),
			_('默认 :8090（所有网卡的 8090 端口）。只允许局域网访问；不要把 8090 暴露到 WAN。改完保存并应用后，上面的控制台地址会跟着变。'));
		o.placeholder = ':8090';
		o.default = ':8090';
		o.rmempty = true;
		o.validate = validateListen;

		o = s.option(form.Value, 'discover_addr', _('AP 自动发现监听地址'),
			_('默认 0.0.0.0:29820（UDP）。AP 通过 UDP 广播 29820 找控制器，应监听管理网段可达的地址。'));
		o.placeholder = '0.0.0.0:29820';
		o.default = '0.0.0.0:29820';
		o.rmempty = true;

		o = s.option(form.ListValue, 'profile', _('运行档位'),
			_('openwrt = 精简模式（默认，适合路由器）；full = 全功能（与 Docker 版一致）。'));
		o.value('openwrt', 'openwrt（精简，推荐）');
		o.value('full', 'full（全功能）');
		o.default = 'openwrt';
		o.rmempty = false;

		o = s.option(form.Value, 'admin_user', _('管理员账号'),
			_('首次启动时创建的管理员用户名，默认 admin。'));
		o.placeholder = 'admin';
		o.default = 'admin';
		o.rmempty = true;

		o = s.option(form.Value, 'admin_password', _('初始管理员密码'),
			_('仅首次初始化管理员账号时使用，至少 12 位且不能是 123456。留空时首次开机由固件自动生成 16 位随机密码。之后在 AC 控制台的「系统配置」里改密码，改完以控制台为准，这里不会同步。'));
		o.password = true;
		o.placeholder = '至少 12 位';
		o.rmempty = true;
		o.validate = validatePassword;

		o = s.option(form.Value, 'shared_secret', _('AP 纳管共享密钥'),
			_('可选。通常留空，在控制台的「AP 管理」里设置；所有 AP 共用同一个值。'));
		o.password = true;
		o.rmempty = true;

		o = s.option(form.Value, 'data_dir', _('数据目录'),
			_('状态库 ac.db、ac.id、签名私钥、模板和 AP 采纳关系都在这里。必须是可持久化目录，不能放在 /tmp（重启会生成新身份，所有 AP 要重新纳管）。默认 /etc/ac-controller，sysupgrade 会保留。'));
		o.placeholder = '/etc/ac-controller';
		o.default = '/etc/ac-controller';
		o.rmempty = false;
		o.validate = function(section_id, value) {
			var v = String(value || '').trim();
			if (!v)
				return _('数据目录不能为空。');
			if (v.charAt(0) !== '/')
				return _('数据目录必须是绝对路径。');
			if (v === '/tmp' || v.indexOf('/tmp/') === 0)
				return _('数据目录不能放在 /tmp，否则重启后身份和纳管关系会丢失。');
			return true;
		};

		var save = function() {
			return m.save().then(function() {
				return uci.apply();
			}).then(function() {
				/* 给 procd 一点时间重启服务，再刷新状态卡片。 */
				return new Promise(function(resolve) {
					window.setTimeout(resolve, 1500);
				});
			}).then(function() {
				return self.refresh();
			}).then(function() {
				ui.addNotification(null, E('p', {},
					_('设置已保存并应用。AC 控制器已按新配置重启。')), 'info');
			}).catch(function(err) {
				ui.addNotification(null, E('p', {},
					_('保存失败：%s').format(err)), 'error');
			});
		};

		/*
		 * 新 LuCI（24.10+）由视图基类画底部按钮并调用 handleSaveApply；
		 * 旧版没有 addFooter 时自建按钮栏。与上游 luci-app-ac-agent 的做法一致。
		 */
		var frameworkFooter = !!(view && view.prototype &&
			typeof view.prototype.addFooter === 'function');
		if (frameworkFooter)
			self.saveForm = save;

		return m.render().then(function(formNode) {
			var wrapper = E('div', {}, [
				E('h2', { name: 'content' }, _('AC 控制器')),
				E('div', { class: 'cbi-map-descr' },
					_('这里是 AC 控制器（管理端）的 LuCI 入口页。它自带的网页控制台负责设备概览、AP 管理、模板和系统配置；控制台禁止被嵌入 iframe，所以用新标签页打开，不需要手输 IP:端口。')),
				self.card,
				formNode
			]);

			if (!frameworkFooter) {
				wrapper.appendChild(E('div', { class: 'cbi-page-actions' }, [
					E('button', {
						class: 'btn cbi-button cbi-button-save',
						click: function(ev) {
							ev.preventDefault();
							return save();
						}
					}, _('保存并应用')),
					' ',
					E('button', {
						class: 'btn cbi-button',
						click: function(ev) {
							ev.preventDefault();
							return m.reset();
						}
					}, _('重置'))
				]));
			}

			self.paint();
			poll.add(function() {
				return self.refresh();
			}, 5);
			return wrapper;
		});
	},

	handleSave: null,

	handleSaveApply: function() {
		return (typeof this.saveForm === 'function') ? this.saveForm() : null;
	},

	refresh: function() {
		var self = this;
		return readInfo().then(function(res) {
			self.info = res || {};
			self.paint();
		}).catch(function() {
			/* 轮询失败不影响页面，下个周期再试。 */
		});
	},

	restartService: function() {
		var self = this;
		return fs.exec('/etc/init.d/ac-controller', [ 'restart' ]).then(function(res) {
			if (res && typeof res.code === 'number' && res.code !== 0)
				throw new Error((res.stderr || '').trim() || ('exit ' + res.code));
			return new Promise(function(resolve) {
				window.setTimeout(resolve, 1500);
			});
		}).then(function() {
			return self.refresh();
		}).then(function() {
			var running = (self.info || {}).running === '1';
			ui.addNotification(null, E('p', {}, running
				? _('ac-controller 已重启，正在运行。')
				: _('已发送重启命令，但服务当前未运行；可能在配置里被停用了，或者启动失败，请查看 logread -e ac-controller。')),
				running ? 'info' : 'warning');
		}).catch(function(err) {
			ui.addNotification(null, E('p', {},
				_('重启服务失败：%s').format(err)), 'error');
		});
	},

	paint: function() {
		if (!this.card)
			return;

		var self = this;
		var info = this.info || {};
		var running = info.running === '1';
		var enabled = cfgValue('enabled', '1') !== '0';
		var httpAddr = cfgValue('http_addr', ':8090');
		var profile = cfgValue('profile', 'openwrt');
		var adminUser = cfgValue('admin_user', 'admin');
		var adminPassword = cfgValue('admin_password', '');
		var dataDir = cfgValue('data_dir', '/etc/ac-controller');
		var url = serviceUrl(httpAddr);

		var badge = E('span', {
			style: 'display:inline-block;padding:1px 8px;border-radius:10px;font-size:12px;' +
				(running
					? 'background:rgba(0,170,90,.16);color:#0a8f4c'
					: 'background:rgba(200,60,60,.16);color:#c0392b')
		}, running ? _('运行中') : _('未运行'));

		function row(label, value) {
			return [
				E('div', { style: 'opacity:.7' }, label),
				E('div', {}, value)
			];
		}

		var rows = [].concat(
			row(_('运行状态'), [
				badge,
				info.pid ? E('span', { style: 'margin-left:8px;opacity:.65;font-size:12px' },
					'PID ' + info.pid) : '',
				(!enabled && running) ? E('span', { style: 'margin-left:8px;font-size:12px;opacity:.65' },
					_('（配置里已停用）')) : ''
			]),
			row(_('管理地址'), url
				? E('code', {}, url)
				: E('span', { style: 'color:#c0392b' },
					_('无法从 http_addr 解析出地址：%s').format(httpAddr))),
			row(_('管理员账号'), adminUser),
			row(_('初始密码'), adminPassword
				? E('code', {}, adminPassword)
				: _('未设置（首次开机自动生成 16 位随机密码）')),
			row(_('运行档位'), profile),
			row(_('数据目录'), E('code', {}, dataDir))
		);

		var actions = [];
		if (url) {
			actions.push(E('a', {
				class: 'btn cbi-button cbi-button-action',
				href: url,
				target: '_blank',
				rel: 'noopener noreferrer'
			}, _('打开 AC 控制台')));
		}
		actions.push(E('button', {
			class: 'btn cbi-button',
			type: 'button',
			click: function(ev) {
				ev.preventDefault();
				return self.restartService();
			}
		}, _('重启服务')));

		this.card.replaceChildren(
			E('h3', { style: 'margin:0 0 6px' }, _('AC 控制器状态')),
			E('div', {
				style: 'display:grid;grid-template-columns:max-content minmax(0,1fr);' +
					'gap:5px 14px;line-height:1.7;margin:8px 0'
			}, rows),
			E('div', { style: 'font-size:12px;opacity:.65;line-height:1.7' },
				_('「初始密码」来自 UCI 配置，只在首次初始化管理员账号时生效；如果你已经在控制台里改过密码，以控制台为准。本次开机自动生成的密码在 /tmp/ac-controller-password，重启会消失。')),
			E('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:12px' }, actions),
			(!running)
				? E('div', { style: 'margin-top:10px;font-size:12px;color:#c0392b;line-height:1.6' },
					_('服务当前未运行：可以点「重启服务」；如果仍起不来，执行 logread -e ac-controller | tail 查看原因。'))
				: ''
		);
	}
});
