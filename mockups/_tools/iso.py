"""Generate the isometric Logistics illustrations used by the mockups.

Usage: python -I mockups/_tools/iso.py   (writes SVG files to mockups/assets/art/)

Everything is plain boxes and polygons in a 30-degree isometric projection, coloured
from the design tokens, so the art stays light, crisp and on-palette.
"""
from pathlib import Path

COS, SIN = 0.8660254, 0.5

PAL = {
    "sky": "#5FBCFE",
    "magenta": "#E04FCF",
    "lime": "#8EE65A",
    "blue": "#4A7FF1",
    "violet": "#8972F6",
    "navy": "#1E1B5C",
}


def mix(hex_color, other, t):
    a = [int(hex_color[i:i + 2], 16) for i in (1, 3, 5)]
    b = [int(other[i:i + 2], 16) for i in (1, 3, 5)]
    return "#%02X%02X%02X" % tuple(round(x + (y - x) * t) for x, y in zip(a, b))


def shades(base):
    return mix(base, "#FFFFFF", 0.35), base, mix(base, "#1E1B5C", 0.28)


class Scene:
    def __init__(self, s, ox, oy):
        self.s, self.ox, self.oy = s, ox, oy
        self.items = []  # (depth, svg)
        self.bounds = [1e9, 1e9, -1e9, -1e9]

    def p(self, x, y, z):
        px, py = self.ox + (x - y) * COS * self.s, self.oy + (x + y) * SIN * self.s - z * self.s
        b = self.bounds
        b[0], b[1], b[2], b[3] = min(b[0], px), min(b[1], py), max(b[2], px), max(b[3], py)
        return px, py

    def poly(self, pts, fill, extra=""):
        d = " ".join(f"{a:.1f},{b:.1f}" for a, b in (self.p(*q) for q in pts))
        return f'<polygon points="{d}" fill="{fill}"{extra}/>'

    def line(self, a, b, stroke, width=1.0, opacity=1.0):
        (x1, y1), (x2, y2) = self.p(*a), self.p(*b)
        return (f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{stroke}" '
                f'stroke-width="{width}" stroke-opacity="{opacity}" stroke-linecap="round"/>')

    def box(self, x, y, z, w, d, h, top, left, right, ribs=None, depth=None, extra=None):
        out = [
            self.poly([(x, y + d, z), (x + w, y + d, z), (x + w, y + d, z + h), (x, y + d, z + h)], left),
            self.poly([(x + w, y, z), (x + w, y + d, z), (x + w, y + d, z + h), (x + w, y, z + h)], right),
            self.poly([(x, y, z + h), (x + w, y, z + h), (x + w, y + d, z + h), (x, y + d, z + h)], top),
        ]
        if ribs:
            n = max(2, int(w / 0.18))
            for i in range(1, n):
                xx = x + w * i / n
                out.append(self.line((xx, y + d, z + h * 0.08), (xx, y + d, z + h * 0.92), ribs, 0.8, 0.45))
            m = max(2, int(d / 0.18))
            for i in range(1, m):
                yy = y + d * i / m
                out.append(self.line((x + w, yy, z + h * 0.08), (x + w, yy, z + h * 0.92), ribs, 0.8, 0.45))
        if extra:
            out.extend(extra)
        key = depth if depth is not None else (x + w / 2 + y + d / 2, z)
        self.items.append((key, "".join(out)))

    def container(self, x, y, z, color, length=1.2, along="x", depth=None):
        t, l, r = shades(PAL[color])
        w, d = (length, 0.5) if along == "x" else (0.5, length)
        self.box(x, y, z, w, d, 0.5, t, l, r, ribs=mix(PAL[color], "#1E1B5C", 0.45), depth=depth)

    def raw(self, depth, svg):
        self.items.append((depth, svg))

    def render(self):
        return "".join(svg for _, svg in sorted(self.items, key=lambda it: it[0]))


def ground(sc, x, y, w, d, h=0.35):
    sc.box(x, y, -h, w, d, h, "#F1F3FE", "#DCE1F8", "#C8CEF1", depth=(-100, 0))


def yard_lines(sc, x, y, w, d, step=1.4):
    out = []
    xx = x
    while xx <= x + w + 1e-6:
        out.append(sc.line((xx, y, 0.001), (xx, y + d, 0.001), "#D3D8F5", 1.2))
        xx += step
    out.append(sc.line((x, y, 0.001), (x + w, y, 0.001), "#D3D8F5", 1.2))
    out.append(sc.line((x, y + d, 0.001), (x + w, y + d, 0.001), "#D3D8F5", 1.2))
    sc.raw((-99, 0), "".join(out))


def stack(sc, x, y, layout, along="x"):
    """layout: list of columns (back to front) of colour lists (bottom to top)."""
    for ci, col in enumerate(layout):
        for zi, color in enumerate(col):
            if along == "x":
                sc.container(x, y + ci * 0.52, zi * 0.5, color)
            else:
                sc.container(x + ci * 0.52, y, zi * 0.5, color, along="y")


def ship(sc, x, y, length=7.0, beam=1.9, cargo=None, depth_bias=0.0):
    hull_h = 0.9
    navy = PAL["navy"]
    white_t, white_l, white_r = "#FFFFFF", "#EEF0FB", "#D9DDF5"
    parts = []
    # hull body
    parts.append(sc.poly([(x, y + beam, 0), (x + length, y + beam, 0), (x + length, y + beam, hull_h), (x, y + beam, hull_h)], white_l))
    parts.append(sc.poly([(x, y + beam, 0), (x + length, y + beam, 0), (x + length, y + beam, 0.32), (x, y + beam, 0.32)], navy))
    # bow
    bx = x + length
    tip = (bx + 1.3, y + beam / 2)
    parts.append(sc.poly([(bx, y + beam, 0), (tip[0], tip[1], 0), (tip[0], tip[1], hull_h), (bx, y + beam, hull_h)], white_r))
    parts.append(sc.poly([(bx, y + beam, 0), (tip[0], tip[1], 0), (tip[0], tip[1], 0.32), (bx, y + beam, 0.32)], "#16124A"))
    # deck
    parts.append(sc.poly([(x, y, hull_h), (x + length, y, hull_h), (tip[0], tip[1], hull_h), (x + length, y + beam, hull_h), (x, y + beam, hull_h)], white_t))
    parts.append(sc.poly([(x + 0.15, y + 0.15, hull_h + 0.001), (x + length, y + 0.15, hull_h + 0.001), (tip[0] - 0.35, tip[1], hull_h + 0.001), (x + length, y + beam - 0.15, hull_h + 0.001), (x + 0.15, y + beam - 0.15, hull_h + 0.001)], "#E6E9FA"))
    sc.raw((x + y + depth_bias - 5, 0), "".join(parts))
    # bridge at stern
    sc.box(x + 0.25, y + 0.35, hull_h, 0.9, beam - 0.7, 1.05, "#FFFFFF", "#EEF0FB", "#D9DDF5",
           depth=(x + y + depth_bias - 4, 0),
           extra=[sc.line((x + 0.4 + i * 0.16, y + beam - 0.35, hull_h + 0.75), (x + 0.4 + i * 0.16 + 0.08, y + beam - 0.35, hull_h + 0.75), "#1E1B5C", 2.2) for i in range(5)])
    # containers on deck
    cargo = cargo or []
    cx = x + 1.35
    for ci, col in enumerate(cargo):
        for row in range(3):
            for zi, color in enumerate(col[row % len(col):] + col[: row % len(col)]):
                if zi >= 2 + (ci + row) % 2:
                    break
                sc.container(cx + ci * 1.22, y + 0.2 + row * 0.52, hull_h + zi * 0.5, color,
                             depth=(x + y + depth_bias - 3 + ci * 0.01 + row * 0.1 + zi * 0.001, 0))


def crane(sc, x, y, span=3.2, height=3.4, reach=2.6, depth_bias=0.0):
    leg_t, leg_l, leg_r = "#F7F8FF", "#DDE1F8", "#B9C0EC"
    legs = [(x, y), (x + 1.1, y), (x, y + span), (x + 1.1, y + span)]
    for lx, ly in legs:
        sc.box(lx, ly, 0, 0.16, 0.16, height, leg_t, leg_l, leg_r, depth=(lx + ly + depth_bias, 1))
    # cross beams
    sc.box(x, y - reach, height, 1.26, span + reach + 0.6, 0.28, "#FFFFFF", "#E2E5FA", "#C3C9EF", depth=(x + y + span + depth_bias + 3, 5))
    sc.box(x + 0.25, y + span * 0.45, height + 0.28, 0.8, 0.8, 0.45, "#FFFFFF", "#E8EBFB", "#C9CFF1", depth=(x + y + span + depth_bias + 3.5, 6))
    # trolley + hanging container
    tx, ty = x + 0.4, y - reach + 0.5
    sc.raw((x + y + span + depth_bias + 3.6, 7), sc.line((tx + 0.2, ty + 0.25, height), (tx + 0.2, ty + 0.25, 1.75), "#8A93C9", 1.2))
    sc.container(tx - 0.2, ty, 1.25, "magenta", depth=(x + y + span + depth_bias + 3.7, 8))


def truck(sc, x, y, color="sky", along="x", depth_bias=0.0):
    base = (x + y + depth_bias, 0)
    if along == "x":
        sc.box(x, y, 0.12, 1.25, 0.48, 0.5, *shades(PAL[color]), ribs=mix(PAL[color], "#1E1B5C", 0.45), depth=base)
        sc.box(x + 1.3, y + 0.02, 0.12, 0.42, 0.44, 0.48, "#FFFFFF", "#ECEEFB", "#D5DAF4", depth=(base[0] + 0.2, 0),
               extra=[sc.poly([(x + 1.72, y + 0.08, 0.38), (x + 1.72, y + 0.4, 0.38), (x + 1.72, y + 0.4, 0.55), (x + 1.72, y + 0.08, 0.55)], "#1E1B5C")])
        wheels = []
        for wx in (x + 0.2, x + 0.95, x + 1.5):
            px, py = sc.p(wx, y + 0.5, 0.06)
            wheels.append(f'<ellipse cx="{px:.1f}" cy="{py:.1f}" rx="{sc.s * 0.09:.1f}" ry="{sc.s * 0.11:.1f}" fill="#1E1B5C"/>')
        sc.raw((base[0] + 0.3, 0), "".join(wheels))


def svg(scenes, body, title, pad=8, extra_defs=""):
    x0 = min(sc.bounds[0] for sc in scenes) - pad
    y0 = min(sc.bounds[1] for sc in scenes) - pad
    x1 = max(sc.bounds[2] for sc in scenes) + pad
    y1 = max(sc.bounds[3] for sc in scenes) + pad
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.0f} {y0:.0f} {x1 - x0:.0f} {y1 - y0:.0f}" role="img" aria-labelledby="t">'
            f'<title id="t">{title}</title>{extra_defs}{body}</svg>\n')


def sub_scene(sc):
    """A scene sharing the parent's projection, rendered as one group (for moving parts)."""
    sub = Scene(sc.s, sc.ox, sc.oy)
    sub.bounds = sc.bounds
    return sub


def animated_crane(sc, x, y, span, height, reach, travel, depth_bias, name):
    """Static gantry plus a trolley that shuttles along the beam and hoists its container."""
    leg_t, leg_l, leg_r = "#F7F8FF", "#DDE1F8", "#B9C0EC"
    for lx, ly in [(x, y), (x + 1.1, y), (x, y + span), (x + 1.1, y + span)]:
        sc.box(lx, ly, 0, 0.16, 0.16, height, leg_t, leg_l, leg_r, depth=(lx + ly + depth_bias, 1))
    sc.box(x, y - reach, height, 1.26, span + reach + 0.6, 0.28, "#FFFFFF", "#E2E5FA", "#C3C9EF", depth=(x + y + span + depth_bias + 3, 5))
    tx, ty = x + 0.4, y - reach + 0.5
    sub = sub_scene(sc)
    sub.box(tx - 0.05, ty - 0.05, height + 0.28, 0.6, 0.6, 0.3, "#FFFFFF", "#E8EBFB", "#C9CFF1", depth=(0, 2))
    cable_top = sub.p(tx + 0.2, ty + 0.25, height)
    cable_bot = sub.p(tx + 0.2, ty + 0.25, 1.75)
    cable = (f'<line class="{name}-cable" x1="{cable_top[0]:.1f}" y1="{cable_top[1]:.1f}" x2="{cable_bot[0]:.1f}" y2="{cable_bot[1]:.1f}" '
             f'stroke="#8A93C9" stroke-width="1.2"/>')
    box = sub_scene(sc)
    box.container(tx - 0.2, ty, 1.25, "magenta")
    group = (f'<g class="{name}-trolley">{sub.render()}{cable}'
             f'<g class="{name}-hoist">{box.render()}</g></g>')
    sc.raw((x + y + span + depth_bias + 3.6, 7), group)
    s = sc.s
    dx, dy = -travel * COS * s, travel * SIN * s
    drop = 0.9 * s
    cable_len = (height - 1.75) * s
    k = (cable_len + drop) / cable_len
    return f"""
  .{name}-trolley {{ animation: {name}-move 12s cubic-bezier(.65,0,.35,1) infinite; }}
  .{name}-hoist {{ animation: {name}-hoist 12s cubic-bezier(.65,0,.35,1) infinite; }}
  .{name}-cable {{ transform-box: fill-box; transform-origin: 50% 0; animation: {name}-cable 12s cubic-bezier(.65,0,.35,1) infinite; }}
  @keyframes {name}-move {{ 0%,30% {{ transform: translate(0,0); }} 50%,80% {{ transform: translate({dx:.1f}px,{dy:.1f}px); }} 100% {{ transform: translate(0,0); }} }}
  @keyframes {name}-hoist {{ 0%,6%,22%,54%,70%,100% {{ transform: translateY(0); }} 12%,16%,60%,64% {{ transform: translateY({drop:.1f}px); }} }}
  @keyframes {name}-cable {{ 0%,6%,22%,54%,70%,100% {{ transform: scaleY(1); }} 12%,16%,60%,64% {{ transform: scaleY({k:.3f}); }} }}"""


def moving_truck(sc, x, y, color, dist, dur, delay, depth, name):
    sub = sub_scene(sc)
    truck(sub, x, y, color)
    sc.raw(depth, f'<g class="{name}">{sub.render()}</g>')
    s = sc.s
    dx, dy = dist * COS * s, dist * SIN * s
    return f"""
  .{name} {{ animation: {name} {dur}s linear {delay}s infinite; opacity: 0; }}
  @keyframes {name} {{ 0% {{ transform: translate(0,0); opacity: 0; }} 8% {{ opacity: 1; }} 88% {{ opacity: 1; }} 100% {{ transform: translate({dx:.1f}px,{dy:.1f}px); opacity: 0; }} }}"""


def hero():
    sc = Scene(s=34, ox=300, oy=70)
    ground(sc, 0, 4.2, 9.5, 6.5)
    yard_lines(sc, 2.6, 6.3, 6.4, 4.0)
    ship_sc = sub_scene(sc)
    ship(ship_sc, -3.4, 0.9, length=8.6, beam=1.95,
         cargo=[["sky", "magenta", "lime"], ["magenta", "sky", "sky"], ["lime", "sky", "magenta"], ["sky", "lime", "sky"], ["magenta", "lime"], ["sky", "violet", "sky"]],
         depth_bias=-6)
    sc.raw((-50, 0), f'<g class="ship-bob">{ship_sc.render()}</g>')
    css = ""
    css += animated_crane(sc, 1.6, 2.1, 2.8, 3.5, 1.9, 2.6, -1, "ca")
    crane(sc, 4.4, 2.1, span=2.8, height=3.5, reach=1.9, depth_bias=-1)
    stack(sc, 3.0, 6.6, [["sky", "magenta"], ["lime", "sky", "violet"], ["sky"]])
    stack(sc, 5.0, 6.6, [["magenta", "sky"], ["sky", "lime"], ["blue", "sky", "magenta"]])
    stack(sc, 7.0, 6.6, [["lime"], ["sky", "magenta"], ["sky"]])
    stack(sc, 3.0, 8.6, [["sky", "sky"], ["magenta"]])
    stack(sc, 5.2, 8.8, [["violet", "sky"], ["lime", "magenta"]])
    css += moving_truck(sc, -0.6, 10.05, "magenta", 9.0, 9, 0, (100, 0), "tr-a")
    css += moving_truck(sc, -0.4, 5.35, "lime", 8.5, 11, -5, (9.9, 0), "tr-b")
    css += """
  .ship-bob { animation: bob 4s ease-in-out infinite alternate; }
  @keyframes bob { from { transform: translateY(0); } to { transform: translateY(-3px); } }
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; opacity: 1 !important; } }"""
    style = f"<style>{css}</style>"
    return svg([sc], sc.render(), "Animated isometric container port: a crane moves a container, trucks drive through the yard", extra_defs=style)


def summary_scene():
    """Quay with crane on the left; the ship is a separate group (#ship) animated by CSS."""
    quay = Scene(s=30, ox=250, oy=60)
    ground(quay, -2.5, 2.6, 4.6, 6.2)
    yard_lines(quay, -2.2, 5.2, 3.6, 3.0, step=1.2)
    crane(quay, 0.6, 2.75, span=3.2, height=3.2, reach=0.1)
    stack(quay, -2.1, 5.4, [["sky", "magenta"], ["lime"]])
    stack(quay, -2.1, 6.9, [["magenta", "sky", "lime"]])
    boat = Scene(s=30, ox=250, oy=60)
    ship(boat, 2.4, 0.2, length=6.0, beam=1.85,
         cargo=[["sky", "lime", "magenta"], ["magenta", "sky"], ["lime", "sky", "sky"], ["sky", "magenta"]])
    quay_svg, boat_svg = quay.render(), boat.render()
    body = (f'<g id="quay">{quay_svg}</g>'
            f'<g id="ship"><g id="ship-inner">{boat_svg}</g></g>')
    return svg([quay, boat], body, "A container ship leaving the port")


def empty_stack():
    sc = Scene(s=26, ox=70, oy=30)
    stack(sc, 0, 0.5, [["sky", "magenta"], ["lime", "sky"]])
    sc.container(1.35, 0.5, 0, "violet")
    return svg([sc], sc.render(), "Stacked containers")


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "assets" / "art"
    out.mkdir(parents=True, exist_ok=True)
    (out / "port-hero.svg").write_text(hero(), encoding="utf-8")
    (out / "ship-departure.svg").write_text(summary_scene(), encoding="utf-8")
    (out / "container-stack.svg").write_text(empty_stack(), encoding="utf-8")
    print("wrote", ", ".join(p.name for p in out.glob("*.svg")))
