#!/usr/bin/env python3
"""Simulated MeshCore companion radio, for testing Farscape.

    python3 tools/radio_sim.py                  # on a pty (prints its path)
    python3 tools/radio_sim.py --tcp 5055       # on 127.0.0.1:5055: connect Farscape over TCP
    python3 tools/radio_sim.py --tcp 5055 --busy  # plus half an hour of chatter on more channels

--busy is the sample traffic used for the README screenshots (see tools/readme_screenshots.js).
"""
import os, struct, time, select, sys, tty, random

TCP_PORT = int(sys.argv[sys.argv.index('--tcp') + 1]) if '--tcp' in sys.argv else None
BUSY = '--busy' in sys.argv
if TCP_PORT:
    import socket
    srv = socket.socket(); srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(('127.0.0.1', TCP_PORT)); srv.listen(1)
    print('tcp 127.0.0.1:%d' % TCP_PORT, flush=True)
    conn, _ = srv.accept(); master = conn.fileno()
    def write_out(data): conn.sendall(data)
    def read_in(): return conn.recv(4096)
else:
    master, slave = os.openpty()
    tty.setraw(slave)
    path = os.ttyname(slave)
    print('pty', path, flush=True)
    def write_out(data): os.write(master, data)
    def read_in(): return os.read(master, 1024)

ME = bytes(range(0xA0, 0xC0))
def key(n): return bytes([n] * 32)
CONTACTS = [
    (key(0x11), 1, 1, 0xFF, b'', b'Alice'),
    (key(0x22), 2, 0, 2, bytes([0x5A, 0x7C]), b'Hilltop Repeater'),
    (key(0x33), 3, 0, 1, bytes([0x5A]), b'Village Room'),
    (key(0x44), 1, 0, 0, b'', b'Bob \xf0\x9f\x9a\xb2'),
]
CHANNELS = {0: (b'Public', bytes.fromhex('8b3387e9c5cdea6ac9e5edbaa115cd72')), 1: (b'#test', bytes(range(16)))}
now = int(time.time())
queue = []
def chan_msg(idx, text, snr=-6, hops=2, ts=None):
    return bytes([17, (snr * 4) & 0xFF, 0, 0, idx, hops, 0]) + struct.pack('<I', ts or now - 300) + text
def dm(pk, text, txt=0, extra=b'', ts=None, hops=0xFF):
    return bytes([16, 28, 0, 0]) + pk[:6] + bytes([hops, txt]) + struct.pack('<I', ts or now - 120) + extra + text
queue += [chan_msg(0, b'Gary: Good morning mesh!', ts=now - 3600), chan_msg(0, b'Dave: Anyone on the hill today?', hops=4),
          dm(key(0x11), b'Hi there, are you receiving me?'), chan_msg(1, b'Tester: ping 1')]

if BUSY:
    CHANNELS.update({2: (b'#hiking', bytes(range(1, 17))), 3: (b'#weather', bytes(range(2, 18))), 4: (b'#emergency', bytes(range(3, 19)))})
    random.seed(7)
    LINES = {
        0: [b'Priya: Loud and clear from the harbour', b'Tom: New repeater on the water tower is up', b'Gary: Nice, 3 hops to the valley now', b'Mei: Hearing you via Hilltop', b'Dave: Coffee at the market at 11?', b'Priya: Count me in', b'Sam: Testing from the bike, moving north', b'Tom: Signal report: -7 SNR at the bridge', b'Mei: Battery at 80%, solar working well', b'Gary: Anyone tried the new firmware?', b'Sam: Yes, adverts much quicker', b'Priya: Lunch break, back on at 2'],
        1: [b'Tester: ping 2', b'Ana: pong', b'Tester: ping 3', b'Ana: pong from the attic node', b'Tester: route test via 5a'],
        2: [b'Mei: Ridge path is clear this morning', b'Jon: Car park full by 9', b'Mei: Summit in 40 min', b'Jon: Fog lifting over the lake', b'Ana: Taking the long loop', b'Mei: Made it! Great view'],
        3: [b'WxBot: 11C, wind SW 14 km/h', b'WxBot: Rain from 15:00', b'Tom: Gusty on the coast', b'WxBot: Pressure falling 1008 hPa', b'Priya: Sunny in town still'],
        4: [b'Net: Weekly net check-in at 12:00', b'Gary: Check in, Gary, harbour', b'Mei: Check in, Mei, ridge', b'Net: Thanks all, 6 stations'],
    }
    for idx, lines in LINES.items():
        for i, t in enumerate(lines):
            ts = now - 1750 + int(1750 * (i + random.random() * 0.6) / len(lines))
            queue.append(chan_msg(idx, t, snr=random.randint(-12, 8), hops=random.randint(0, 4), ts=ts))
    for i, t in enumerate([b'Are you coming to the meetup?', b'I can bring the spare antenna', b'See you there!']):
        queue.append(dm(key(0x11), t, ts=now - 1500 + i * 500))
    queue.append(dm(key(0x44), b'On my way, 10 min', ts=now - 700))
    queue[0] = chan_msg(0, b'Gary: Good morning mesh!', ts=now - 1700)  # keep the opening message inside the first half hour
    queue.sort(key=lambda f: struct.unpack('<I', f[7:11] if f[0] == 17 else f[12:16])[0])

# Hilltop Repeater (key 0x22) answers logins and its console: admin password "password", guest password blank.
REPEATER = {'name': 'Hilltop Repeater', 'radio': '869.525,250.0,11,5', 'tx': '22', 'repeat': 'on', 'lat': '51.5', 'lon': '-0.12',
            'owner.info': '', 'guest.password': '', 'advert.interval': '0', 'flood.advert.interval': '12', 'flood.max': '64',
            'allow.read.only': 'off', 'advert.loc': 'none', 'af': '1.0', 'rxdelay': '0.0', 'txdelay': '0.5', 'direct.txdelay': '0.2',
            'int.thresh': '14', 'agc.reset.interval': '0', 'multi.acks': '0', 'loop.detect': 'off', 'path.hash.mode': '0'}
REPEATER_ADMIN = {'password': 'password', 'clock_offset': -600}
REPEATER_ACL = [(ME[:6], 3), (key(0x11)[:6], 1)]
REPEATER_NEIGHBOURS = [(key(0x55)[:6], 120, 7), (key(0x66)[:6], 900, 2), (key(0x77)[:6], 3600, -4)]
def repeater_clock():
    t = time.gmtime(time.time() + REPEATER_ADMIN['clock_offset'])
    return '%02d:%02d - %d/%d/%d UTC' % (t.tm_hour, t.tm_min, t.tm_mday, t.tm_mon, t.tm_year)
def repeater_cli(cmd):
    """The repeater's answer to a console command, or None for one it doesn't answer (reboot)."""
    if cmd == 'reboot': return None
    if cmd == 'ver': return 'v1.18.0 (Build: 1 Nov 2026)'
    if cmd == 'board': return 'Simulated Heltec V3'
    if cmd == 'clock sync': REPEATER_ADMIN['clock_offset'] = 0; return 'OK - clock set: ' + repeater_clock()
    if cmd == 'clock': return repeater_clock()
    if cmd == 'neighbors': return '\n'.join('%s:%d:%d' % (k[:4].hex().upper(), s, snr * 4) for k, s, snr in REPEATER_NEIGHBOURS) or '-none-'
    if cmd == 'advert': return 'OK - Advert sent'
    if cmd == 'advert.zerohop': return 'OK - zerohop advert sent'
    if cmd == 'clear stats': return '(OK - stats reset)'
    if cmd.startswith('password '):
        REPEATER_ADMIN['password'] = cmd[9:]; return 'password now: ' + cmd[9:]
    if cmd.startswith('neighbor.remove '):
        pre = bytes.fromhex(cmd[16:]); REPEATER_NEIGHBOURS[:] = [n for n in REPEATER_NEIGHBOURS if not n[0].startswith(pre)]; return 'OK'
    if cmd.startswith('setperm '):
        try: hexkey, perm = cmd[8:].split(' '); pk = bytes.fromhex(hexkey); perm = int(perm)
        except ValueError: return 'Err - bad params'
        REPEATER_ACL[:] = [e for e in REPEATER_ACL if not pk.startswith(e[0])]
        if perm & 3: REPEATER_ACL.append((pk[:6], perm))
        return 'OK'
    if cmd.startswith('get '):
        k = cmd[4:]
        return '> ' + REPEATER[k] if k in REPEATER else '??: ' + k
    if cmd.startswith('set '):
        k, _, v = cmd[4:].partition(' ')
        if k not in REPEATER: return 'unknown config: ' + k
        if k == 'tx' and int(float(v)) > 30: return 'Error: max 30'
        REPEATER[k] = v
        return 'OK - reboot to apply' if k == 'radio' else 'OK'
    return 'Unknown command'

def contact_frame(code, c):
    pk, typ, flags, plen, path, name = c
    return bytes([code]) + pk + bytes([typ, flags, plen]) + path.ljust(64, b'\0') + name.ljust(32, b'\0') + \
        struct.pack('<IiiI', now - 600, 51500000, -120000, now)

def send(frame):
    write_out(b'>' + struct.pack('<H', len(frame)) + frame)

buf = b''
TUNING = [0, 1000]  # receive delay and airtime factor, x1000
pending = []  # (time, frame)
def later(dt, f): pending.append((time.time() + dt, f))

def handle(f):
    c = f[0]
    if c == 22:
        send(bytes([13, 13, 175, 8]) + struct.pack('<I', 123456) + b'1 Nov 2026'.ljust(12, b'\0') +
             b'Simulated T-Echo'.ljust(40, b'\0') + b'v1.18.0'.ljust(20, b'\0') + b'\0\0')
    elif c == 1:
        send(bytes([5, 1, 20, 22]) + ME + struct.pack('<ii', 51507400, -127800) + bytes([1, 1, 0, 0]) +
             struct.pack('<II', 869525, 250000) + bytes([11, 5]) + b'Desk Node')
    elif c == 4:
        send(bytes([2]) + struct.pack('<I', len(CONTACTS)))
        for ct in CONTACTS: send(contact_frame(3, ct))
        send(bytes([4]) + struct.pack('<I', now))
    elif c == 30:
        ct = next((x for x in CONTACTS if x[0] == f[1:33]), None)
        send(contact_frame(3, ct) if ct else bytes([1, 2]))
    elif c == 9:  # add or update a contact: kept, so a favourite (flags bit 0) reads back
        i = next((n for n, x in enumerate(CONTACTS) if x[0] == f[1:33]), None)
        if i is not None:
            pk, typ, _, plen, path, name = CONTACTS[i]
            CONTACTS[i] = (pk, typ, f[34], plen, path, name)
        send(bytes([0]))
    elif c == 31:
        i = f[1]
        n, s = CHANNELS.get(i, (b'', bytes(16)))
        send(bytes([18, i]) + n.ljust(32, b'\0') + s) if i < 8 else send(bytes([1, 2]))
    elif c == 32:
        CHANNELS[f[1]] = (f[2:34].rstrip(b'\0'), f[34:50]); send(bytes([0]))
    elif c == 10:
        send(queue.pop(0) if queue else bytes([10]))
    elif c == 20:
        send(bytes([12]) + struct.pack('<HII', 4012, 96, 2048))
    elif c == 2 and f[1] == 1 and f[7:13] == key(0x22)[:6]:  # a console command for the repeater: answered, never acked
        send(bytes([6, 0]) + struct.pack('<II', 0, 2500))
        answer = repeater_cli(f[13:].decode('utf-8', 'replace'))
        if answer is not None:
            def deliver(answer=answer):
                queue.append(dm(key(0x22), answer.encode(), txt=1, ts=int(time.time()), hops=2)); return bytes([0x83])
            later(1.2, deliver)
    elif c == 2:
        send(bytes([6, 0]) + struct.pack('<II', 0x11223344 + f[2], 2500))
        if f[2] >= 1 or f[7:13] != key(0x44)[:6]:  # Bob only answers on the retry
            later(1.5, bytes([0x82]) + struct.pack('<II', 0x11223344 + f[2], 1432))
    elif c == 3:
        send(bytes([0]))
    elif c == 26:
        send(bytes([6, 1]) + f[1:5] + struct.pack('<I', 4000))
        if f[1:33] == key(0x22):
            pw = f[33:].decode('utf-8', 'replace')
            role = 3 if pw == REPEATER_ADMIN['password'] else 0 if pw == REPEATER['guest.password'] else None
            later(1.5, bytes([0x85, int(role == 3)]) + f[1:7] + bytes([1, 2, 3, 4, role, 2]) if role is not None else bytes([0x86, 0]) + f[1:7])
        else:
            ok = f[33:] == b'secret'
            later(1.0, (bytes([0x85, 1]) if ok else bytes([0x86, 0])) + f[1:7])
    elif c == 27:
        send(bytes([6, 0, 1, 2, 3, 4]) + struct.pack('<I', 3000))
        later(1.0, bytes([0x87, 0]) + f[1:7] + struct.pack('<HHhhIIIIIIIIHhHHII', 4105, 0, -112, -87, 5321, 1210, 3600, 86400 * 3 + 7200, 900, 310, 4000, 1300, 2, -22, 12, 340, 7200, 3))
    elif c == 39 and len(f) == 4:  # own telemetry: no key, answered at once
        send(bytes([0x8B, 0]) + ME[:6] + bytes([1, 116, 0x01, 0xA0, 1, 103, 0x00, 0xE6]))
    elif c == 39:
        send(bytes([6, 0, 5, 6, 7, 8]) + struct.pack('<I', 3000))
        later(1.0, bytes([0x8B, 0]) + f[4:10] + bytes([1, 116, 0x01, 0x9A, 1, 103, 0x00, 0xD2]))
    elif c == 36:
        tag = f[1:5]; path = f[10:]
        send(bytes([6, 0]) + tag + struct.pack('<I', 3000))
        snrs = bytes([(x * 4) & 0xFF for x in [9, 7, 6][:len(path)]])
        later(1.2, bytes([0x89, 0, len(path), f[9]]) + tag + bytes(4) + path + snrs + bytes([40]))
    elif c == 7:
        send(bytes([0]))
    elif c == 59:  # auto-add config: overwrite oldest + companions, max 3 hops
        send(bytes([25, 0x03, 3]))
    elif c == 58:
        send(bytes([0]))
    elif c == 21:  # tuning: kept, so reading it back shows the change
        TUNING[:] = struct.unpack('<II', f[1:9]); send(bytes([0]))
    elif c == 43:
        send(bytes([23]) + struct.pack('<II', *TUNING))
    elif c == 64:
        send(bytes([28]))
    elif c == 40:
        send(bytes([21]) + b'gps:0,gps_interval:900')
    elif c == 60:
        send(bytes([26]) + struct.pack('<IIIIII', 433000, 433000, 869495, 869495, 918000, 918000))
    elif c == 5:
        send(bytes([9]) + struct.pack('<I', int(time.time()) - 42))
    elif c == 42:  # advert path for any contact: via 5a
        send(bytes([22]) + struct.pack('<I', now - 900) + bytes([1, 0x5A]))
    elif c == 50:  # binary request: access list (5), neighbours (6) or owner info (7)
        tag = bytes([9, 8, 7, 6])
        send(bytes([6, 0]) + tag + struct.pack('<I', 3000))
        if f[33] == 5:
            body = b''.join(p + bytes([perm]) for p, perm in REPEATER_ACL)
        elif f[33] == 6:  # two to a page, from the offset asked for
            offset, prefix_len = struct.unpack('<H', f[36:38])[0], f[39]
            page = REPEATER_NEIGHBOURS[offset:offset + 2]
            body = struct.pack('<HH', len(REPEATER_NEIGHBOURS), len(page)) + b''.join(
                k[:prefix_len] + struct.pack('<I', secs) + bytes([(snr * 4) & 0xFF]) for k, secs, snr in page)
        else:
            body = ('v1.18.0\n%s\n%s' % (REPEATER['name'], REPEATER['owner.info'] or 'G7XYZ, hilltop mast')).encode()
        later(1.0, bytes([0x8C, 0]) + tag + body)
    else:
        send(bytes([0]))

start = time.time()
tickled = False
while True:
    r, _, _ = select.select([master], [], [], 0.1)
    if r:
        try:
            buf += read_in()
        except OSError:
            time.sleep(0.2); continue
        while True:
            i = buf.find(b'<')
            if i < 0: buf = b''; break
            buf = buf[i:]
            if len(buf) < 3: break
            n = struct.unpack('<H', buf[1:3])[0]
            if len(buf) < 3 + n: break
            f = buf[3:3 + n]; buf = buf[3 + n:]
            print('cmd', f[0], f.hex()[:40], flush=True)
            handle(f)
    t = time.time()
    for p in [p for p in pending if p[0] <= t]:
        pending.remove(p); send(p[1]() if callable(p[1]) else p[1])
    if not tickled and t - start > 12:
        tickled = True
        queue.append(dm(key(0x33), b'Welcome to the village room', txt=2, extra=key(0x44)[:4], ts=now - 30, hops=1))
        send(bytes([0x83]))
        send(bytes([0x88, 30, (-90) & 0xFF]) + bytes([0x15, 2, 0x5A, 0x7C]) + bytes(20))
