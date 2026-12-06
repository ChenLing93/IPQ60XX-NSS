'use strict';
'require view';
'require fs';
'require poll';

function tile(label, value, extra) {
	return E('div', {
		'style': 'flex:1;min-width:130px;padding:10px 12px;border-radius:6px;' +
			'background:rgba(0,0,0,.04);margin:0 6px 6px 0'
	}, [
		E('div', { 'style': 'font-size:12px;opacity:.7' }, label),
		E('div', { 'style': 'font-size:22px;font-weight:600;line-height:1.3' }, String(value)),
		extra ? E('div', { 'style': 'font-size:11px;opacity:.6' }, extra) : ''
	]);
}

return view.extend({
	load: function() {
		return fs.exec('/usr/bin/conntrack-top', ['400']).then(function(res) {
			try { return JSON.parse(res.stdout || '{}'); }
			catch (e) { return { error: '返回内容不是 JSON：' + (res.stdout || res.stderr || '') }; }
		});
	},

	render: function(data) {
		var self = this;
		this.data = data || {};
		this.filter = '';
		this.proto = 'all';

		this.tiles = E('div', { 'style': 'display:flex;flex-wrap:wrap;margin-bottom:6px' });
		this.top = E('div', { 'style': 'font-size:12px;line-height:1.7;font-family:monospace;margin:6px 0' });
		this.body = E('tbody');

		var filterBox = E('input', {
			'type': 'text',
			'placeholder': _('筛选 IP / 端口（例如 443 或 192.168.70.144）'),
			'style': 'width:280px;padding:4px 8px',
			'input': function(ev) { self.filter = ev.target.value.trim(); self.renderTable(); }
		});

		var protoSel = E('select', {
			'style': 'padding:4px 8px',
			'change': function(ev) { self.proto = ev.target.value; self.renderTable(); }
		}, [
			E('option', { 'value': 'all' }, _('全部')),
			E('option', { 'value': 'udp' }, 'UDP'),
			E('option', { 'value': 'tcp' }, 'TCP'),
			E('option', { 'value': 'v4' }, 'IPv4'),
			E('option', { 'value': 'v6' }, 'IPv6')
		]);

		var refreshBtn = E('button', {
			'class': 'cbi-button cbi-button-action',
			'click': function() { return self.refresh(); }
		}, _('刷新'));

		var table = E('table', { 'class': 'table', 'style': 'width:100%' }, [
			E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('协议')),
				E('th', { 'class': 'th' }, _('栈')),
				E('th', { 'class': 'th' }, _('源')),
				E('th', { 'class': 'th' }, _('目标')),
				E('th', { 'class': 'th' }, _('状态')),
				E('th', { 'class': 'th' }, _('剩余(秒)'))
			])),
			this.body
		]);

		this.refresh();
		poll.add(L.bind(function() { return this.refresh(); }, this), 5);

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('连接明细（TCP / UDP）')),
			E('div', { 'class': 'cbi-map-descr' },
				_('数据来自 /proc/net/nf_conntrack，每 5 秒自动刷新。') + ' ' +
				_('UDP:443 就是 QUIC；如果它一直很高，说明大量短视频/网页流还在走 QUIC。')),
			E('div', { 'class': 'cbi-section' }, [
				this.tiles,
				this.top,
				E('div', { 'style': 'margin:10px 0' }, [ protoSel, ' ', filterBox, ' ', refreshBtn ]),
				table
			])
		]);
	},

	refresh: function() {
		var self = this;
		return fs.exec('/usr/bin/conntrack-top', ['400']).then(function(res) {
			try { self.data = JSON.parse(res.stdout || '{}'); }
			catch (e) { self.data = { error: '解析失败' }; }
			self.paint();
		}).catch(function(e) {
			self.data = { error: String(e) };
			self.paint();
		});
	},

	paint: function() {
		var d = this.data || {};

		if (d.error) {
			this.tiles.replaceChildren(tile('错误', d.error));
			this.body.replaceChildren();
			return;
		}

		this.tiles.replaceChildren(
			tile(_('总连接'), d.total || 0),
			tile('TCP', d.tcp || 0),
			tile('UDP', d.udp || 0, 'UDP:443（QUIC）' + ' ' + (d.udp443 || 0)),
			tile('IPv4', d.v4 || 0),
			tile('IPv6', d.v6 || 0)
		);

		var topSrc = (d.top_src || []).slice(0, 6).map(function(x) {
			return x.ip + ' → ' + x.n + '（udp ' + (x.udp || 0) + ' / tcp ' + (x.tcp || 0) + '）';
		}).join('\n');

		var topDp = (d.top_dport || []).slice(0, 8).map(function(x) {
			return ':' + x.port + ' → ' + x.n;
		}).join('   ');

		this.top.textContent = _('占用最多的来源') + '：\n' + (topSrc || '-') +
			'\n\n' + _('命中最多的目标端口') + '：' + (topDp || '-');

		this.renderTable();
	},

	renderTable: function() {
		var rows = (this.data && this.data.rows) || [];
		var f = (this.filter || '').toLowerCase();
		var p = this.proto || 'all';

		var out = [];
		for (var i = 0; i < rows.length; i++) {
			var r = rows[i];
			var fam = (r.v === 6) ? 'v6' : 'v4';
			if (p === 'v4' && fam !== 'v4') continue;
			if (p === 'v6' && fam !== 'v6') continue;
			if (p !== 'all' && p !== 'v4' && p !== 'v6' && r.p !== p) continue;
			var line = (r.s + ':' + r.sp + ' ' + r.d + ':' + r.dp).toLowerCase();
			if (f && line.indexOf(f) < 0) continue;
			out.push(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td' }, r.p),
				E('td', { 'class': 'td' }, fam === 'v6' ? 'v6' : 'v4'),
				E('td', { 'class': 'td', 'style': 'font-family:monospace' }, r.s + ':' + r.sp),
				E('td', { 'class': 'td', 'style': 'font-family:monospace' }, r.d + ':' + r.dp),
				E('td', { 'class': 'td' }, r.st || '-'),
				E('td', { 'class': 'td' }, r.t)
			]));
			if (out.length >= 500) break;
		}

		if (!out.length)
			out.push(E('tr', { 'class': 'tr placeholder' }, E('td', { 'class': 'td' }, _('没有匹配的连接'))));

		this.body.replaceChildren.apply(this.body, out);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
