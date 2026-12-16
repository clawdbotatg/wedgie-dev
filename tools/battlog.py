#!/usr/bin/env python3
"""The battery log (wedgie.dev/batt, public/device/batt.py) off a plugged-in board, saved and summed up.
    uv run -q --with pyserial python3 tools/battlog.py            read it, save ~/wedgie-batt/batt-<when>.csv, print the runs
    python3 tools/battlog.py --file batt.csv                      the same from a file (the page's Save batt.csv)
A run = a stretch on battery of 10 min or more. Compare the ones that started full and ran flat: a battery
that's wearing out reaches 3000 mV sooner each time.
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
    s.write(READ + b"\x04")
    b = until(b"\x04", 120)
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
        elif l and cur is not None:
            try:
                cur["rows"].append([int(x) for x in l.split(",")])
            except ValueError:
                pass
    return out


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
