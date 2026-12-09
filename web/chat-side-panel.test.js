const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8');
const app = fs.readFileSync(__dirname + '/app.js', 'utf8');

test('chat has a side panel for chats and devices that shows on computers and tablets, not phones', () => {
  assert.match(html, /<aside id="chatSidebar" aria-label="Chats and devices"><div class="side-tools"><input id="chatSidebarSearch" type="search"[^>]*><button id="chatSidebarFilterToggle" type="button" aria-expanded="false" aria-controls="chatSidebarFilters"[^>]*>/);
  assert.match(html, /<div id="chatSidebarList"><\/div><\/aside><div class="conversation">/);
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

test('the filter box offers every section, and the sort orders', () => {
  const filters = html.split('<div id="chatSidebarFilters"')[1].split('<div id="chatSidebarList">')[0];
  assert.match(filters, /^ role="group" aria-label="Show and sort" hidden>/, 'closed until the filter button opens it');
  const offered = [...filters.matchAll(/data-side-filter="(\w+)" checked/g)].map(m => m[1]);
  const sections = [...app.split('const CHAT_SIDE_SECTIONS=')[1].split(';')[0].matchAll(/\['(\w+)'/g)].map(m => m[1]);
  assert.deepEqual(offered, sections);
  assert.deepEqual(sections, ['recent', 'groups', 'channels', 'companions', 'rooms', 'others'], 'companions and rooms are listed separately');
  assert.deepEqual([...filters.matchAll(/<option value="(\w+)">/g)].map(m => m[1]), ['activity', 'name', 'heard']);
  assert.match(app, /CHAT_SIDE_HIDDEN_STORAGE,CHAT_SIDE_SORT_STORAGE,'chatBubbleColors','chatTrackBackground'\];/, 'the choices travel in profiles');
});

test('devices go to companions, rooms, or repeaters and sensors', () => {
  const ctx = panelContext();
  assert.deepEqual(['companion', 'room', 'repeater', 'sensor', 'unknown'].map(type => ctx.sideDeviceSection({type})), ['companions', 'rooms', 'others', 'others', 'others']);
  const hidden = {};vm.createContext(hidden);
  vm.runInContext(app.split('\n').find(line => line.startsWith('const CHAT_SIDE_SECTIONS=')) + app.split('\n').find(line => line.startsWith('function sanitizeChatSideHidden(')) + ';this.sanitize=sanitizeChatSideHidden;', hidden);
  assert.deepEqual(JSON.parse(JSON.stringify(hidden.sanitize(['rooms', 'nope', 3, 'others']))), ['rooms', 'others']);
  assert.deepEqual(JSON.parse(JSON.stringify(hidden.sanitize('rooms'))), []);
});

test('rows sort by newest message, name or last heard, falling back sensibly', () => {
  const ctx = panelContext();
  const rows = [{name: 'bob', time: 5, heard: 100}, {name: 'Alice', time: -Infinity, heard: 300}, {name: 'carol', time: 9, heard: NaN}, {name: 'Dave', time: 5, heard: 200}];
  const order = sort => ctx.sortSideItems(rows, sort).map(r => r.name).join();
  assert.equal(order('activity'), 'carol,Dave,bob,Alice', 'newest message first, ties by last heard');
  assert.equal(order('name'), 'Alice,bob,carol,Dave', 'names ignore case');
  assert.equal(order('heard'), 'Alice,Dave,bob,carol', 'never heard goes last');
  assert.equal(ctx.sortSideItems(rows, 'name').length, 4);
  assert.equal(rows[0].name, 'bob', 'the list given is not reordered');
});

test('groups show in the panel with their colour, falling back to their first chat', () => {
  assert.match(app, /const color=group\.color \|\| \(members\[0\]\?trackColor\(kindOf\(members\[0\]\.entry\),members\[0\]\.entry\.id\):null\);/);
  assert.match(app, /trackGroupOf\(trackKey\(kindOf\(item\.entry\),item\.entry\.id\)\)===group\.id/);
});

test('chat can take the timeline colours, following the vivid option', () => {
  assert.match(html, /<input id="chatBubbleColors" type="checkbox"> Use timeline bubble colours in Chat<\/label>/);
  assert.match(html, /<input id="chatTrackBackground" type="checkbox"> Colour the chat background with the track colour<\/label>/);
  assert.match(app, /if\(chatBubbleColors\)setSenderBubbleColor\(item\.style,kind,m,contactPreferenceIds\.get\(m\[0\]\)\);/);
  assert.match(app, /log\.dataset\.kind=kind;log\.style\.setProperty\('--track',color\);log\.style\.setProperty\('--track-ink',trackInk\(color\)\);/);
  // As on the timeline: a tint of the track colour normally, the full colour with vivid timelines (not in High Contrast).
  assert.match(html, /html\[data-chat-track-background="on"\]\[data-theme\] #messages\{background-color:color-mix\(in srgb,var\(--track\) 8%,var\(--theme-lane\)\)\}/);
  assert.match(html, /html\[data-chat-track-background="on"\]\[data-vivid-timeline="on"\]:not\(\[data-color-scheme\^="contrast-"\]\)\[data-theme\] #messages\{background-color:var\(--track\);color:var\(--track-ink,#111\)\}/);
  assert.match(html, /html\[data-chat-bubble-colors="on"\]\[data-theme\] #messages article\{background:color-mix\(in srgb,var\(--bubble-color\) 12%,var\(--theme-bubble\)\);color:var\(--theme-ink\)\}/);
  assert.match(html, /html\[data-chat-bubble-colors="on"\]\[data-vivid-timeline="on"\]:not\(\[data-color-scheme\^="contrast-"\]\)\[data-theme\] #messages article\{background:var\(--bubble-color\);color:var\(--bubble-ink,#111\)/);
  assert.doesNotMatch(html, /var\(--bubble-color,var\(--track\)\)[^}]*#messages|#messages[^{]*\{[^}]*var\(--bubble-color,var\(--track\)\)/, 'chat bubbles always carry their own colour');
});
