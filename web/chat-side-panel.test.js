const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');
const app = fs.readFileSync(__dirname + '/app.js', 'utf8');

test('chat has a side panel for chats and devices that shows on computers and tablets, not phones', () => {
  assert.match(html, /<aside id="chatSidebar" aria-label="Chats and devices"><input id="chatSidebarSearch" type="search"[^>]*><div id="chatSidebarList"><\/div><\/aside><div class="conversation">/);
  assert.match(html, /#chat>#chatSidebar\{display:none\}/, 'hidden by default, outranking the older #chat aside phone rules');
  const wide = html.split('@media(min-width:700px) and (min-height:501px){')[1]?.split('\n}')[0] || '';
  assert.match(wide, /#chat>#chatSidebar\{display:flex;/);
  assert.match(wide, /#chatPickerOpen\{display:none\}/, 'the Conversations button is not needed beside the panel');
  assert.match(app, /const CHAT_SIDE_PANEL_MEDIA='\(min-width:700px\) and \(min-height:501px\)';/, 'script and CSS agree on when it shows');
  assert.doesNotMatch(html, /#chatSidebar[^{]*:has\(/, 'no :has() (Safari before 15.4)');
});

test('chat redraws the side panel, which is set up after the contacts code it uses', () => {
  assert.match(app, /let renderChatSide=\(\)=>\{\};/);
  assert.match(app, /markVisibleChatRead\(id\);\n  renderChatSide\(\);\n\}/);
  assert.ok(app.indexOf('renderChatSide=renderChatSidePanel;') > app.indexOf('const CONTACT_TYPES='));
});

function panelContext(extra = {}) {
  const source = app.slice(app.indexOf('function sideDeviceList()'), app.indexOf('function sideAvatar('));
  const context = {Date, String, Number, contacts: new Map(), sideDevices: null, live: true, isOutgoingMessage: m => !!m[7],
    CONTACT_TYPES: {companion: 'Companion', repeater: 'Repeater', room: 'Room server', sensor: 'Sensor', unknown: 'Unknown'},
    heardAgo: () => 'heard just now', ...extra};
  vm.createContext(context);
  vm.runInContext(source, context);
  return context;
}

test('side panel previews name the sender only when there is one', () => {
  const ctx = panelContext();
  assert.equal(ctx.sidePreview([0, 1, 'Gary', 'Good   morning\nmesh']), 'Gary: Good morning mesh');
  assert.equal(ctx.sidePreview([0, 1, '', 'Hi there']), 'Hi there');
  assert.equal(ctx.sidePreview([0, 1, 'Me', 'Sent it', 0, 0, 0, true]), 'You: Sent it');
});

test('side panel describes devices by type, route and when they were heard', () => {
  const ctx = panelContext();
  assert.equal(ctx.sideDeviceDetails({type: 'repeater', hops: 2, lastAdvert: 5}), 'Repeater · 2 hops · heard just now');
  assert.equal(ctx.sideDeviceDetails({type: 'companion', hops: 0, lastAdvert: 5}), 'Companion · direct · heard just now');
  assert.equal(ctx.sideDeviceDetails({type: 'mystery', hops: null, lastAdvert: 0}), 'Unknown');
  const now = Date.now() / 1000;
  assert.equal(ctx.sideDeviceFreshness(0), 'never');
  assert.equal(ctx.sideDeviceFreshness(now - 60), 'recent');
  assert.equal(ctx.sideDeviceFreshness(now - 7200), 'today');
  assert.equal(ctx.sideDeviceFreshness(now - 200000), 'old');
});

test('before the radio list arrives, the conversations stand in for the devices', () => {
  const ctx = panelContext();
  ctx.contacts.set(3, {id: 3, name: 'Village Room', kind: 'room'});
  ctx.contacts.set(4, {id: 4, name: 'Bob', kind: 'dm'});
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.sideDeviceList().map(d => [d.name, d.type, d.id]))), [['Village Room', 'room', 3], ['Bob', 'companion', 4]]);
  ctx.sideDevices = [{name: 'Hilltop', type: 'repeater', id: null}];
  assert.equal(ctx.sideDeviceList()[0].name, 'Hilltop');
});
