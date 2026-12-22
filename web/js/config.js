// Copy of configs/light_twin.json for the browser (the web folder is published on its own).
// tests/js/check_port.mjs fails if the two differ.
export const CONFIG = {
  "description": "Illustrative light-twin cruise point (not a specific aircraft). All SI.",
  "condition": {
    "mass_kg": 5000,
    "S": 25,
    "h": 2000,
    "V": 90,
    "n_load": 2.5,
    "t_c": 0.12,
    "sigma": 300000000,
    "rho_m": 2780,
    "CL_stall_check": 1.2
  },
  "grid": {
    "AR": [
      6,
      7,
      8,
      9,
      10,
      11,
      12,
      13,
      14
    ],
    "taper": [
      0.1,
      0.15,
      0.2,
      0.25,
      0.3,
      0.4,
      0.55,
      0.7,
      0.85,
      1
    ],
    "sweep_deg": [
      0,
      5,
      10,
      15,
      20
    ],
    "twist_deg": [
      0,
      -2,
      -4
    ]
  },
  "constraints": {
    "eta_cl_peak_max": 0.7,
    "_note": "stall-progression guideline: local cl must peak inboard of 2y/b = 0.7 at the stall-check CL (linear model, so only the load shape is meaningful)"
  },
  "mesh": [
    60,
    4
  ]
};
