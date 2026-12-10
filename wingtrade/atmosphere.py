"""International Standard Atmosphere, troposphere only (0-11 km).

Constants from the U.S. Standard Atmosphere 1976 (NOAA/NASA/USAF, NASA-TM-X-74335),
identical to ICAO Doc 7488 below 11 km. Dynamic viscosity from Sutherland's law with
mu_ref = 1.716e-5 Pa s, T_ref = 273.15 K, S = 110.4 K (White, Viscous Fluid Flow).
"""
import numpy as np

G0 = 9.80665          # m/s^2
R_AIR = 287.05287     # J/(kg K)
GAMMA = 1.4
T0, P0, LAPSE = 288.15, 101325.0, 0.0065


def isa(h):
    """Return T [K], p [Pa], rho [kg/m^3], a [m/s], mu [Pa s] at geopotential altitude h [m]."""
    if not 0.0 <= h <= 11000.0:
        raise ValueError("troposphere model valid for 0 <= h <= 11000 m")
    T = T0 - LAPSE * h
    p = P0 * (T / T0) ** (G0 / (R_AIR * LAPSE))
    rho = p / (R_AIR * T)
    a = np.sqrt(GAMMA * R_AIR * T)
    mu = 1.716e-5 * (T / 273.15) ** 1.5 * (273.15 + 110.4) / (T + 110.4)
    return T, p, rho, a, mu
