/*
 * Deadlock Build Helper - reader (probe, version 0)
 * READ ONLY. It looks at panels that are already on your own screen and writes what it finds to the game's log.
 * It never clicks, buys, sends events or console commands, and never opens web pages.
 * Player names, Steam ids and chat are left out.
 *
 * This probe reports how the top bar, your item bar and the shop are built, at most a few times per session,
 * so the real reader can be written against facts.
 */
(function () {
	'use strict';
	var TAG = 'DBHREAD ';
	var OWNER = 'BuildHelperReader';
	var MAX_LINES = 1500, MAX_DUMPS = 4, EVERY = 45;   // seconds between dumps
	var lines = 0, dumps = 0, dead = false;
	var PRIVATE = /steam|account|persona|user|player_?name|chat|friend_?id/i;
	var NUMBER = /^[\s\d.,:+\-%k]+$/i;
	var CLASSES = ['Enemy', 'TeamEnemy', 'enemy', 'TeamFriendly', 'friend', 'team1', 'team2', 'LocalPlayer', 'IsInLocalPlayerLane',
		'HasItems', 'Dead', 'mod_weapon', 'mod_armor', 'mod_tech', 'empty', 'item_passive', 'hud_items', 'items', 'isWeaponSlot',
		'isVitalitySlot', 'isSpiritSlot', 'has_ability_image', 'owned', 'ItemPurchased', 'componentOwned', 'gShopOpen', 'gScoreboardOpen', 'gInCombat'];

	function out(text) {
		if (lines++ < MAX_LINES) $.Msg(TAG + text);
	}
	function ok(p) { try { return !!p && (!p.IsValid || p.IsValid()); } catch (e) { return false; } }
	function rootOf(p) { var r = p, up; while (ok(r) && r.GetParent && (up = r.GetParent())) r = up; return r; }
	function kids(p) { try { return p.Children ? p.Children() : []; } catch (e) { return []; } }

	var plain = {};   // members every normal panel has; only the extra ones are interesting
	function learnPlain(p) { for (var k in p) plain[k] = true; }

	function describe(p, allowText) {
		var d = { t: String(p.paneltype || ''), i: String(p.id || '') }, c = [], x = {}, n = 0, k, v;
		if (PRIVATE.test(d.i) || PRIVATE.test(d.t)) return null;
		for (k = 0; k < CLASSES.length; k++) { try { if (p.BHasClass(CLASSES[k])) c.push(CLASSES[k]); } catch (e) { /* skip */ } }
		if (c.length) d.c = c;
		try {
			for (k in p) {
				if (plain[k] || PRIVATE.test(k) || k === 'text' || n > 11) continue;
				v = p[k];
				if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') { if (v !== '') { x[k] = String(v).slice(0, 90); n++; } }
				else if (typeof v === 'function') { x[k] = 'fn'; n++; }
			}
		} catch (e) { /* skip */ }
		if (n) d.x = x;
		try {
			if (typeof p.text === 'string' && p.text) d.s = NUMBER.test(p.text) || allowText ? p.text.slice(0, 40) : '(text)';
		} catch (e) { /* skip */ }
		return d;
	}

	function walk(p, depth, maxDepth, budget, allowText) {
		if (!ok(p) || depth > maxDepth || budget.n <= 0) return;
		var d = describe(p, allowText);
		if (!d) return;
		budget.n--;
		out(depth + ' ' + JSON.stringify(d));
		var list = kids(p);
		for (var i = 0; i < list.length; i++) walk(list[i], depth + 1, maxDepth, budget, allowText);
	}

	function byType(p, type, found, budget) {
		if (!ok(p) || budget.n-- <= 0) return found;
		if (p.paneltype === type) { found.push(p); return found; }
		var list = kids(p);
		for (var i = 0; i < list.length; i++) byType(list[i], type, found, budget);
		return found;
	}

	function section(root, title, types, count, maxDepth, budget, allowText) {
		for (var i = 0; i < types.length; i++) {
			var found = byType(root, types[i], [], { n: 6000 });
			out('# ' + title + ' ' + types[i] + ' x' + found.length);
			for (var j = 0; j < found.length && j < count; j++) walk(found[j], 0, maxDepth, { n: budget }, allowText);
		}
	}

	function tick() {
		if (dead) return;
		try {
			var root = rootOf($.GetContextPanel());
			if (root.GetAttributeString(OWNER, '') !== me) { dead = true; return; }
			var players = byType(root, 'CitadelHudTopBarPlayer', [], { n: 6000 });
			if (players.length > 1) {
				dumps++;
				out('# dump ' + dumps + ' players ' + players.length);
				walk(root, 0, 2, { n: 60 }, false);
				section(root, 'player', ['CitadelHudTopBarPlayer'], dumps === 1 ? 12 : 3, 7, dumps === 1 ? 24 : 70, false);
				var names = ['hud_passive_items', 'hud_items', 'slot_item_1', 'hud_signature'];
				for (var i = 0; i < names.length; i++) {
					var hit = root.FindChildTraverse(names[i]);
					out('# id ' + names[i] + ' ' + (hit ? 1 : 0));
					if (hit) walk(hit, 0, 6, { n: 50 }, false);
				}
				section(root, 'shop', ['CitadelHudHeroShop'], 1, 14, 150, true);
			}
		} catch (e) { out('error ' + e); }
		if (dumps < MAX_DUMPS) $.Schedule(dumps ? EVERY : 5, tick);
		else out('# done');
	}

	var me = 'r' + Math.floor(Math.random() * 1e9);
	try {
		var panel = $.GetContextPanel();
		learnPlain(panel);
		rootOf(panel).SetAttributeString(OWNER, me);   // a newer copy takes over from an older one
		out('# reader probe 0 started');
		$.Schedule(5, tick);
	} catch (e) { $.Msg(TAG + 'start error ' + e); }
})();
