# Snap-together lithophane lamp

Base and top for a 133 mm OD, 127 mm ID, 120 mm tall lamp shade, lit by a 59.52 × 8.11 mm LED puck with a 3.02 mm cord: the 3DZWMAN LED Lamp Kit 001 ([Amazon item B0FKN4GW44](https://www.amazon.com/dp/B0FKN4GW44)). For other sizes, use **Lamp hardware → Snap-on base & lid** in the Relief Generator. All files are in mm and lie the right way up for printing.

Print in this order:

| File | Material | What it is |
|---|---|---|
| `1_puck_fit_test.stl` | PETG | Checks the puck snap, the cord channel and the shade groove |
| `2_base.stl` | PETG | Base |
| `3_shade_ring_test.stl` | PLA | Short ring with the shade's edge, to check the shade snap |
| `4_top.stl` | PETG | Vented top |

Print the base and top with 3 walls and 15% infill, no supports. `lamp_base.step` and `lamp_top.step` are for CAD.

The shade itself is not in this repository, because it is made from personal photos. It needs a groove inside each end, as on the ring test. The base has been printed and works. The first printed lid came off too easily, so `4_top.stl` now has six wider snap fingers that reach further into the groove. In simulation it takes about 52 N (12 lb) to pull off, up from about 14 N, and about 68 N to push on. This version of the lid has not been printed yet; it fits a base and shade that are already printed.
