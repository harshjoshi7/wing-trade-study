"""Wing planform geometry and panel generation.

Units: SI throughout (m, rad). Body axes: x aft (streamwise), y starboard, z up.
The wing is planar (z = 0); camber and dihedral are not modelled (see README).
"""
from dataclasses import dataclass, field
import numpy as np


@dataclass
class Wing:
    """Trapezoidal (or elliptic) wing defined by area, aspect ratio, taper, sweep, twist.

    sweep_c4  : quarter-chord sweep angle [rad]
    twist_tip : linear geometric twist at the tip relative to the root [rad]
                (negative = washout)
    planform  : 'trapezoid' or 'elliptic' (elliptic uses an unswept straight c/4 line)
    t_c       : thickness-to-chord ratio (used only by drag and structure models)
    """
    S: float
    AR: float
    taper: float = 1.0
    sweep_c4: float = 0.0
    twist_tip: float = 0.0
    planform: str = "trapezoid"
    t_c: float = 0.12

    @property
    def b(self):
        return np.sqrt(self.AR * self.S)

    @property
    def c_root(self):
        if self.planform == "elliptic":
            return 4.0 * self.S / (np.pi * self.b)
        return 2.0 * self.S / (self.b * (1.0 + self.taper))

    def chord(self, y):
        eta = np.abs(np.asarray(y, float)) / (0.5 * self.b)
        if self.planform == "elliptic":
            return self.c_root * np.sqrt(np.clip(1.0 - eta ** 2, 0.0, None))
        return self.c_root * (1.0 - (1.0 - self.taper) * eta)

    def x_le(self, y):
        """Leading-edge x such that the quarter-chord line has sweep sweep_c4."""
        y = np.abs(np.asarray(y, float))
        return y * np.tan(self.sweep_c4) + 0.25 * self.c_root - 0.25 * self.chord(y)

    def twist(self, y):
        eta = np.abs(np.asarray(y, float)) / (0.5 * self.b)
        return self.twist_tip * eta

    def mac(self):
        """Mean aerodynamic chord by numerical integration (exact for any planform)."""
        y = np.linspace(0.0, 0.5 * self.b, 4001)
        c = self.chord(y)
        return np.trapezoid(c ** 2, y) / np.trapezoid(c, y)

    def sweep_at(self, frac):
        """Sweep of the line at chord fraction `frac` (trapezoid only)."""
        if self.planform == "elliptic":
            return 0.0
        return np.arctan(np.tan(self.sweep_c4)
                         - 4.0 / self.AR * (frac - 0.25) * (1 - self.taper) / (1 + self.taper))


@dataclass
class Mesh:
    """Horseshoe-vortex lattice. Arrays are (n_panels, 3) or (n_panels,)."""
    A: np.ndarray          # bound-vortex start (port side end)
    B: np.ndarray          # bound-vortex end (starboard end)
    cp: np.ndarray         # control points (3/4 panel chord)
    strip: np.ndarray      # spanwise strip index of each panel
    y_edges: np.ndarray    # spanwise strip edges (n_strips+1,)
    y_mid: np.ndarray      # strip mid-span stations (n_strips,)
    dy: np.ndarray         # strip widths (n_strips,)
    twist_cp: np.ndarray   # geometric twist at each control point [rad]
    chord_mid: np.ndarray  # strip mid chord (n_strips,)
    n_span: int = 0
    n_chord: int = 0
    extra: dict = field(default_factory=dict)


def make_mesh(wing: Wing, n_span=40, n_chord=4):
    """Full-span lattice with cosine spanwise spacing (clusters panels at tips) and
    uniform chordwise spacing. Bound vortex at each panel's 1/4 chord, control point
    at its 3/4 chord (Falkner / Katz & Plotkin convention)."""
    theta = np.linspace(np.pi, 0.0, n_span + 1)
    y_edges = 0.5 * wing.b * np.cos(theta)          # from -b/2 to +b/2
    y_mid = 0.5 * (y_edges[:-1] + y_edges[1:])
    dy = np.diff(y_edges)
    A, B, cp, strip, tw = [], [], [], [], []
    for j in range(n_span):
        ya, yb, ym = y_edges[j], y_edges[j + 1], y_mid[j]
        ca, cb, cm = wing.chord(ya), wing.chord(yb), wing.chord(ym)
        xa, xb, xm = wing.x_le(ya), wing.x_le(yb), wing.x_le(ym)
        for i in range(n_chord):
            f0 = i / n_chord
            f1 = (i + 1) / n_chord
            fq = f0 + 0.25 * (f1 - f0)
            ft = f0 + 0.75 * (f1 - f0)
            A.append([xa + fq * ca, ya, 0.0])
            B.append([xb + fq * cb, yb, 0.0])
            cp.append([xm + ft * cm, ym, 0.0])
            strip.append(j)
            tw.append(wing.twist(ym))
    return Mesh(A=np.array(A), B=np.array(B), cp=np.array(cp), strip=np.array(strip),
                y_edges=y_edges, y_mid=y_mid, dy=dy, twist_cp=np.array(tw),
                chord_mid=wing.chord(y_mid), n_span=n_span, n_chord=n_chord)
