#!/usr/bin/env python3
"""The battery log (wedgie.dev/batt, public/device/batt.py) off a plugged-in board, saved and summed up.
    uv run -q --with pyserial python3 tools/battlog.py            read it, save ~/wedgie-batt/batt-<when>.csv, print the runs
    python3 tools/battlog.py --file batt.csv                      the same from a file (the page's Save batt.csv)
    ... tools/battlog.py --install public/device/batt.py           put that battery firmware on it (its log stays), then read
A run = a stretch on battery of 10 min or more. Compare the ones that started full and ran flat: a battery
that's wearing out reaches 3000 mV sooner each time.
A charge = a stretch on USB right after one. On USB the board reads the plug, not the battery: the charger pulling
current drags the plug down, and it comes back up when the charger eases off. From batt-4 the load also drops for
0.3 s once a minute on USB: "charger/load" is how far the charger drags the plug against how far the load does,
so about how many times the load's current the charger takes. The load is about 75 mA from USB (a 100 mAh cell
runs it an hour), so x that, roughly, is mA into the charger. Rough: a wall plug that holds its voltage hides it.
Sends Ctrl-C at once and nothing before it: a board on batt-1/2 goes deaf after 260 unread bytes (batt.py)."""
import sys, os, re, time

READ = b'''for _n in ("batt.old.csv", "batt.csv"):
    try:
        _f = open(_n)
    except OSError:
        continue
    while True:
        _s = _f.read(512)
        if not _s:
            break
        print(_s, end="")
    _f.close()
'''


def port():
    from serial.tools import list_ports
    ps = [p.device for p in list_ports.comports() if p.vid == 0x2E8A]
    if "--port" in sys.argv:
        return sys.argv[sys.argv.index("--port") + 1]
    if len(ps) != 1:
        sys.exit("battlog: %d boards on USB (%s); name one with --port" % (len(ps), ", ".join(ps)))
    return ps[0]


def read():
    import serial
    s = serial.Serial(port(), 115200, timeout=0.1, write_timeout=3)

    def until(tok, sec):
        end, b = time.time() + sec, b""
        while time.time() < end and tok not in b:
            b += s.read(4096)
        return b
    try:
        s.write(b"\r\x03\x03")
        time.sleep(0.12)
        s.write(b"\x01")
    except serial.SerialTimeoutException:
        sys.exit("battlog: it takes no bytes (deaf: its input buffer is full). Press RESET on it, then run this again.")
    if b"raw REPL" not in until(b"raw REPL; CTRL-B to exit\r\n>", 8):
        sys.exit("battlog: no MicroPython answered")
    new = "--install" in sys.argv
    if new:
        src = open(sys.argv[sys.argv.index("--install") + 1], "rb").read()
        s.write(b"_f = open('main.py', 'wb')\n\x04")
        until(b"\x04>", 5)
        for i in range(0, len(src), 200):
            s.write(b"_f.write(" + repr(src[i:i + 200]).encode() + b")\n\x04")
            if b"Traceback" in until(b"\x04>", 5):
                sys.exit("battlog: writing main.py failed")
        s.write(b"_f.close()\nimport os\nprint(os.stat('main.py')[6])\n\x04")
        got = until(b"\x04>", 5)
        if str(len(src)).encode() not in got:
            sys.exit("battlog: main.py is the wrong size on it: %r" % got)
        print("installed", sys.argv[sys.argv.index("--install") + 1], "(%d bytes)" % len(src))
    s.write(READ + b"\x04")
    b = until(b"\x04", 120)
    if new:
        s.write(b"import machine\nmachine.reset()\n\x04")       # a clean start on the new one
    else:
        s.write(b"\x02")
        time.sleep(0.05)
        s.write(b"exec(open('main.py').read())\r")      # the battery firmware again: it carries on
    b = b.replace(b"\r", b"")
    return (b[2:] if b.startswith(b"OK") else b).split(b"\x04")[0].decode()


def boots(text):
    out, cur = [], None
    for l in text.split("\n"):
        if l.startswith("#boot"):
            p = l.split(",")
            cur = {"n": int(p[1]), "ver": p[2], "rows": []}
            out.append(cur)
        elif l.startswith("#flat") and cur is not None:
            cur["rows"].append([int(l.split(",")[1]), 1, 0, 0, 0, 0])        # it stopped itself at empty (batt-4): reads as a dead battery below
        elif l.startswith("#full") and cur is not None:
            cur.setdefault("full", []).append(int(l.split(",")[1]))             # batt-5: it said FULL then
        elif l and cur is not None:
            try:
                cur["rows"].append([int(x) for x in l.split(",")])
            except ValueError:
                pass
    return out


def charges(bs):
    """Each stretch on USB of 5 min or more: where the plug sat, how long the charger dragged it down, how hard."""
    out = []
    for b in bs:
        seg = []
        for r in b["rows"] + [None]:
            if r and r[1] == 1 and r[2] >= 2500:
                seg.append(r)
                continue
            if len(seg) >= 10 and seg[-1][0] - seg[0][0] >= 300:
                mv = sorted(x[2] for x in seg[len(seg) * 2 // 3:])
                top = mv[len(mv) // 2]                    # where the plug settles: the last third's middle
                low = min(x[2] for x in seg[:max(3, len(seg) // 3)])
                done = seg[0][0]
                for x in seg:                              # the last time it was 25 mV or more under that
                    if x[2] < top - 25:
                        done = x[0]
                rs = [x[3] - x[2] for x in seg if x[3] and x[5]]
                ld = sorted(rs)[len(rs) // 2] if rs else 0
                fl = [t for t in b.get("full", []) if seg[0][0] <= t <= seg[-1][0] + 30]
                out.append((b["n"], (seg[-1][0] - seg[0][0]) / 60, top, top - low, (done - seg[0][0]) / 60, ld,
                            "%d" % ((fl[0] - seg[0][0]) / 60) if fl else "-"))
            seg = []
    if not out:
        return
    print("charges (on USB the reading is the plug, not the battery):")
    print("boot  USB min  plug settles  charger drags it  for min  load drags it  said FULL at min  charger/load")
    for n, mins, top, dip, t, ld, fl in out:
        k = "%4.1fx (~%d mA)" % (dip / ld, dip * 75 // ld) if ld > 5 and dip > 25 else "-"
        print("%4d  %7.0f  %12d  %13d mV  %7.1f  %10s mV  %16s  %s" % (n, mins, top, max(dip, 0), t if dip > 25 else 0, ld or "-", fl, k))


def summary(text):
    bs = boots(text)
    if not bs:
        return print("no log lines")
    print("%d boots, firmware %s" % (len(bs), ", ".join(sorted({b["ver"] for b in bs}))))
    print("boot    min  start  ->3300  ->3000  ->2800   end  lowest  USB min before  ended")
    usb, loops, flat = 0, 0, []
    for b in bs:
        rows, seg, prev = b["rows"], [], 0
        loops += len(rows) <= 2
        for i, r in enumerate(rows + [None]):
            if r and r[1] == 0:
                seg.append(r)
            else:
                if len(seg) >= 20:
                    t0 = seg[0][0]
                    # under 2500 mV the firmware (up to batt-3) writes "usb": those lines are the battery dying
                    tail = []
                    for a in rows[i:]:
                        if a[2] >= 2500:
                            break
                        tail.append(a[2])
                    how = "ran flat" if tail or not r else "plugged in"
                    if not r and seg[-1][2] > 2900:
                        how = "reset or off"

                    def cross(v):
                        for x in seg:
                            if x[2] <= v:
                                return "%6.1f" % ((x[0] - t0) / 60)
                        return "     -"
                    mins = (seg[-1][0] - t0) / 60
                    print("%4d  %5.1f  %5d  %s  %s  %s  %4d  %6d  %14.0f  %s" % (b["n"], mins, seg[1][2], cross(3300), cross(3000), cross(2800),
                          seg[-1][2], min(tail + [x[2] for x in seg]), usb / 60, how))
                    if how == "ran flat" and seg[1][2] >= 3400:
                        flat.append(mins)
                    usb = 0
                seg = []
            if r and r[1] == 1 and r[2] >= 2500 and r[0] >= prev:
                usb += r[0] - prev
            if r:
                prev = r[0]
    charges(bs)
    print("%d boots lasted under a minute (a flat battery restarting over and over)" % loops)
    if len(flat) >= 4:
        h = len(flat) // 2
        a, z = sum(flat[:h]) / h, sum(flat[-h:]) / h
        print("full-to-flat runs: %d. First half %.1f min, last half %.1f min (%+.1f%%)" % (len(flat), a, z, (z - a) * 100 / a))


if "--file" in sys.argv:
    text = open(sys.argv[sys.argv.index("--file") + 1]).read().replace("\r", "")
else:
    text = read()
    d = os.path.expanduser("~/wedgie-batt")
    os.makedirs(d, exist_ok=True)
    f = os.path.join(d, time.strftime("batt-%Y-%m-%d-%H%M.csv"))
    open(f, "w").write(text)
    print("saved", f, "(%d lines)" % text.count("\n"))
summary(text)
