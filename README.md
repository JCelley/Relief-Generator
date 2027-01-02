# Relief Generator

Turn a **photograph** into a machinable **bas-relief** and export it as a **STEP B-spline surface** (or closed solid) that Fusion 360 CAM can toolpath directly, plus **STL** for 3D printing.

Everything runs in the browser (WebGPU, with a WASM fallback). Photos never leave the machine. After the first load the app works offline. For a 3-axis router it can also write raster G-code directly (roughing, finishing, a detail pass with a smaller tool, and a cutout with tabs) plus a printable setup sheet; for anything more involved, use the STEP in Fusion.

```
photo ─► subject mask ─► depth (Depth Anything V2 Small) ─► relief compression ─► edge falloff
      ─► machining grid (tied to the finishing tool) ─► B-spline fit ─► STEP surface / STEP solid / STL
```

## Using it

1. `npm install`, then `npm run dev` and open the printed URL in Chrome or Edge (WebGPU). You can also use the GitHub Pages build.
2. Drop a photo. On the first run the models download (about 140 MB) and are cached by the browser after that. **Crop / rotate…** under the drop area turns the photo or keeps only part of it (free or fixed shapes such as square).
Every slider has a box next to it for typing an exact value (lengths in the current units; press Enter). The tool Ø, fitter hole and angle boxes also offer common sizes in their drop-down (1/64"–1/2", metric mills, 30/60/90° V-bits).

3. Pick a preset (Portrait / Pet / Object / Landscape / Illustration), set the width and relief height, and judge the result in the 3D view by moving the raking light. Use **Landscape** for scenes with no single subject (sunsets, trees, buildings): it keeps the whole picture instead of cutting out a subject. A plain border around the picture (poster matte, black bars) is trimmed off automatically so it doesn't become a raised frame.
4. Export:
   - **STEP surface**: one smooth B-spline face (top only). Define stock in Fusion.
   - **STEP solid**: B-spline top, 4 planar walls and a planar bottom, sewn into one closed body (needs base thickness > 0).
   - **STL**: watertight mesh straight from the grid.
   - **Height map**: 16-bit greyscale PNG (black = lowest, white = highest, one pixel per grid point) for Vectric Aspire, Carveco or laser software. The export info gives the Z range to enter there.

### Stock & border (CNC relief)

The **Stock & border** section separates the board you start from (the stock) from the part you carve on it (the plaque: its shape, border and the picture centred in it). A top view shows both; drag the part around the stock (it snaps to the centre lines; with the view selected, arrow keys nudge it, Shift for 10×).

- **Stock width (X) / height (Y) / thickness**: the board (drop-down: common sizes, including the real widths of 1× boards). 0 = just big enough for the part plus the **Edge margin**. Outside the part the board is left uncut at its full thickness (the 3D view shows it, and the stock outline); roughing and finishing leave it alone. If the board is thicker than the part, the info says what Base thickness carves only the relief from the top of the board.
- **Shape**: rectangle, rounded corners, oval / circle or arched top. The picture fades out inside it and the cutout follows it, so an oval plaque comes out oval.
- **Part width / height**: the plaque size; 0 = fits the picture plus the border and gap. **Part X / Y** move it on the stock, e.g. to miss a knot.
- **Centre**, **Fit** (picture as big as fits inside the border) and **Fill** (fills the space inside the border; what hangs over fades out, for an oval vignette) work on the part size, or else the biggest part the stock takes.
- **Border**, from a library:
  - Basic profiles, like a router bit or picture frame: flat band, bead, cove, bevel, ogee, bead & cove, stepped, reeded, flat with a V-groove.
  - Decorative patterns that repeat along it: rope, pearls, dentil blocks, scalloped, egg & dart, Greek key, fluted.
  - Patterns fit a whole number of times so they meet without a seam; on a rectangle each side starts at a corner and the pattern mirrors at the mitre, like a carved frame.
  - **Border width**, **Border height** (it may be taller than the relief), **Gap to picture** and **Pattern size** (0 = sized to the border).
  - With Intaglio the border is cut in.

Changing the layout or the border doesn't recompute the relief, so it updates in a fraction of a second.

### Text (CNC relief)

**Add text** puts a line of text on the relief; add as many as you like (one per line or word group). For each:

- **Text** and **Font**: 13 free fonts are built in (SIL Open Font License / Apache, so they work offline): Roman capitals (Cinzel), serif, slab and western (Rye), sans and tall capitals, formal and casual scripts, and blackletter, plus Arial, Georgia, Times New Roman and Impact if the computer has them.
- **Letter height** (of the capitals), **Letter spacing**, **Arc** (bends the text along a circle: + arches up like the top of a badge, − curves down like a smile, 0 = straight), **Rotation**, and **Text X / Y** from the middle of the stock. Or drag it in the top view under Stock & border (it snaps to the centre lines; arrow keys nudge the picked text).
- **Style**:
  - Raised: rounded (carved look), flat-topped, or bevelled at 45°. Raised letters stand on the base, so put them on the flat area round the picture, in the gap, or on a cleared panel.
  - Carved in: V-carved (as a 60° V-bit cuts: sharp with a V-bit detail pass), or flat-bottomed. These go into any surface, including uncut board.
  - **Height** / **Depth** sets how high or deep.

Text is part of the surface, so the cutter check (As cut / Missed areas), toolpaths, run times and exports all include it. Moving a text or changing its style or height doesn't redraw the letters.

### G-code for a 3-axis router

The **G-code** section (CNC relief mode) writes plain G-code that GRBL, Mach3/4, LinuxCNC, UCCNC and most hobby controllers run (G20/G21 follows the inch/mm setting). It is split into groups, each with its estimated run time next to its heading (the whole job next to Job). The times are worked out in the background after each change, from the feeds, rapids, ramps and spindle spin-up; real runs take longer on lots of short moves (acceleration), often 10–30 %.

- **Job**: **Material** (sets the recommended speeds and feeds), **Z zero** (top of the stock, or the spoilboard) and the **Safe height** for moves across.
- **Roughing** (optional, T1): Z-level raster with a flat or ball end mill. It takes the material down level by level (**Stepdown**), lines **Stepover** apart, and stops **Leave for finish** above the surface, cutting only where material is left. With a flat end mill, flat floor (the base round the picture and border) is cut to its final depth, and the finishing pass leaves it out: it rapids across instead of feeding over it. Finishing also leaves out uncut board round the part.
- **Finishing** (T2): zig-zag raster with the **Finishing tool** from the Relief section (ball, tapered ball, V-bit or flat), along X, Y or both (cross-hatch). The tool rides on the surface without gouging, using the same tool shape as the "As cut" view. The info shows the ridge height the stepover leaves and the recommended stepover (10 % of the ball / tip Ø, or a 0.004 mm ridge for tiny tips).
- **Detail (rest machining)** (optional, T3): after finishing, a smaller tapered ball, ball or V-bit goes over only the spots the finishing tool could not get into (eyes, hair, tight creases; see them with Show → Missed areas). It hops between them just over the finished surface instead of going up to the safe height. With it on, **As cut** and **Missed areas** show what is left after both tools.
- **Cutout** (optional, T1 again): cuts the part free with the roughing tool, round the outline (the stock edge, or the shape and edge margin under Stock & border) at the tool radius in one continuous spiral (no plunging), down to **Cut below** into the spoilboard, with **Tabs per side** to hold the part. Climb (clockwise) or conventional.
- **Machine**: spindle speed range and max feed (the recommendations stay inside them), **Ramp angle** (each cut starts by going back and forth along its start while going down, instead of plunging; 0 = plunge), **Spindle spin-up** (G4 wait after M3) and the **Tool change** style for the all-in-one file.

Every cut starts with a rapid down to 1 mm above the material that is actually there (roughing knows the level above), then the ramp, so the tool doesn't feed slowly through air.

**My tools**: each tool group has a tool library (kept in the browser, seeded with common router bits). Pick one to fill in type, Ø, angle and flutes; **Save** adds the current tool.

**Use recommended speeds & feeds** fills in spindle speed, feeds, plunge, stepdown and stepovers for all tools from chip-load charts. When the feed for the chart chip load is more than the machine's max feed, it slows the spindle instead (down to the machine's minimum), so the tool still takes a proper chip. The info box shows each tool's chip load against the chart and warns about anything that will burn (too little chip), break a tool (too much), exceed the machine, leave visible ridges, or leave ridges of material between roughing lines.

Exports:

- **Roughing / Finishing / Detail / Cutout**: one file per operation (re-zero Z after each tool change).
- **All in one file**: every operation in order with a tool change between tools: `T# M6` (Mach3/4, LinuxCNC, UCCNC, gSender, UGS) or an `M0` pause (plain GRBL, which doesn't know M6; there the separate files are easier).
- **Setup sheet**: a printable page with stock size, zero, the tool list, each operation's speeds, feeds, steps, chip load and run time, and the setup steps.

**Zero**: X0 Y0 is the front-left corner of the stock (without a stock layout, the bottom-left of the picture). **Toolpaths** in the 3D view draws the paths (roughing orange, finishing blue, detail pink, cutout green), the stock outline and the X0 Y0 Z0 origin (X red, Y green, Z blue), and shows estimated run times.

Changing only G-code settings never recomputes the relief.

Air-cut a new file above the stock first.

**Settings file** (under Advanced): **Save…** writes every setting to a JSON file, **Load…** reads it back. Use it to keep a job's settings with its photo or to move your setup to another computer. **Reset all** keeps the G-code and machine settings.

### What the cutter will leave

Set **Finishing tool** (ball end mill, tapered ball nose, or V-bit / engraver), its **Tool Ø** (ball Ø, tapered-ball tip Ø, or the V-bit's flat tip, 0 = sharp) and, for tapered and V tools, the **Included angle**. The 3D view's **Show** menu then offers:

- **As cut** (default): the surface the tool actually leaves. It can't get into corners tighter than its tip, so those come out filleted.
- **Design**: the exported surface.
- **Missed areas**: the design with the spots the tool can't reach in red (full red = 0.5 mm or more left). The info box gives the share of the surface and the most material left.

This is a full-coverage finishing pass (no stepover scallops). The exported STEP / STL is always the design; Fusion does the cutting. The tool also sets the auto grid spacing (tool Ø / 4, at least 0.2 mm for tapered and V tools).

Units in the files are mm. The bottom of the part is Z = 0, the base top is at Z = base thickness, and the highest point is at base + relief height. X/Y run from 0 to width/height, with the image's bottom-left corner at the origin.

## Lithophanes (3D printing)

Set **Make** to **Lithophane (3D print)**. Instead of a carved shape, the tool makes a thin plate whose thickness follows the photo's darkness: dark areas print thick, light areas thin, so the picture appears when the plate is lit from behind. Depth and the subject mask are not used.

| Setting | Default | What it does |
|---|---|---|
| Max thickness | 3 mm | Thickness of the darkest areas. 2.5–4 mm for white PLA; above 4 mm shadows go solid and lose detail. Lower it if the print is too dark. |
| Min thickness | 0.8 mm | Thickness of the lightest areas. 0.6–0.8 mm with a 0.4 mm nozzle; below 0.6 mm it can break or print with pinholes. Raise it if highlights look washed out. |
| Brightness / Contrast | 0 / 1 | Adjust the picture before it becomes thickness. |
| Midtone darkness | 1 | Above 1 makes midtones thicker (darker when lit), below 1 lighter. |
| Hanging hole | 0 | Hole near the top centre (below the dip on a heart) with a solid ring around it. |
| Shape | Flat rectangle | **Rounded corners**, **Oval / circle** and **Heart** cut the plate to that outline (it fits inside the picture; crop the photo square for a circle). **Curved (arc)** bends the plate around a vertical axis: picture on the outside, light goes inside, and it stands on its own. **Lamp shade**: see below. |
| Radius | 80 mm | Curved only: radius of the inside face. Smaller = more curved. The width is measured along the curve; the info box shows the arc angle and footprint. Radii so small the ends would touch are raised automatically. |
| Frame | 3 mm | Solid full-thickness border; stiffens the plate. 0 = none. |
| Mesh resolution (Advanced) | 0.2 mm | STL point spacing, about half the nozzle diameter. |

**Test strip** prints a 100 × 20 mm strip of 10 grey steps, white to black, made with your thickness settings. Hold it to your light: you should see 10 distinct steps. If the darkest few look the same, lower Max thickness; if the lightest few look the same or show pinholes, raise Min thickness.

### Text on a lithophane

**Text → Add text** puts a line on the lithophane; add as many as you like. Fonts, letter height, spacing, arc, rotation and position work as on a CNC relief. The view above the list shows the lithophane lit from behind, with a lamp shade unrolled and its pictures numbered: drag a text to move it (arrow keys nudge the picked one). The 3D view turns the lamp so the text you are editing faces you.

- **Place** (lamp shade): **Around the whole shade** runs over the dividers and across the seam, once or several times (**Repeat**). **On the pictures I pick** puts the same text on each picture you select; it stays with them when you change their order.
- **Letters**: **Glowing** (Min thickness, light shines through) or **Dark** (Max thickness).
- **Background**: an **Outline** round the letters or a **Solid strip** behind them, in the opposite tone, so they read on a busy photo; or none.
- **Fit** sizes the letters to go once round the shade, or to fill the picture.

Letters of 6 mm or more print and read best with a 0.4 mm nozzle. The rims that hold the lamp hardware stay solid, so text can't weaken them.

### Lamp shade shapes

Two choices make the shape, and they mix freely (a hexagonal vase, a square taper, a 12-sided dome):

| Setting | Choices |
| --- | --- |
| **Seen from above** | **Round**, or **Flat sides (polygon)** with 3 to 12 **Sides**. Each side shows one picture; with fewer pictures than sides they start over. |
| **Seen from the side** | **Straight**. **Tapered (cone)**: set the bottom and top sizes, either one bigger. **Vase**: bottom, waist and top sizes, and the height of the waist. **Dome**: closed over the top, so it needs no lid. |

Sizes are inside sizes; for flat sides they run straight across from the middle of a side. Text, base, lid, lip and ring fitter work on every shape, except that a dome has no lid or top fitter and a shade with flat sides can't have the spinning base. Shaped shades have a 5 mm upright rim at each open end for the hardware.

Pictures are never squeezed: where the shade is narrower, less of their sides shows. On a **dome**, pictures side by side narrow to a point at the top, so keep faces low; or lay **One over the whole dome**, centred on the top.

A round dome is nearly flat at the top and needs supports inside it. The **Pointed** top prints without them when it is tall enough. The app says how tall, and warns when a wall leans more than 45°.

**Placing pictures:** click a picture (or **Adjust**) to see it on its panel. Drag it to move it, drag a corner to scale it; the scroll wheel, arrow keys and + / − work too. **Fill the panel**, **Whole picture** and **Centre** are one click, and **Empty space** sets what shows where the picture does not reach.

### Lamp shade

Pick **Shape → Lamp shade** and add pictures (button or drag and drop; reorder with ◀ ▶). They wrap all the way around a cylinder in that order, each one filling an equal slice (centred until you move it) (π × diameter ÷ number of pictures). For a flip-book effect as it turns, use 6 or more frames of a scene that changes a little each time; frames from a short video work well. Settings: **Lamp diameter** (inside), **Lamp height**, **Divider** (solid strip between pictures), **Frame** (solid bands top and bottom) and **Lamp hardware**:

| Hardware | For | Notes |
|---|---|---|
| None | LED puck light, tea light, battery candle | Set it over the light. |
| Snap-on base & lid | A finished table lamp on a 3DZWMAN LED Lamp Kit 001 puck light ([Amazon item B0FKN4GW44](https://www.amazon.com/dp/B0FKN4GW44)), or any puck light you measure | Two more parts, sized from the lamp diameter and wall thickness, with their own **Base STL** and **Lid STL** buttons. See below. |
| Spinning base & lid | The same lamp, with a shade you turn by hand to see every picture | Runs on one bought 6810ZZ ball bearing or three skate bearings (608). The light and cord stand still. See below. |
| Lip for a puck light | Puck lights | 2 mm inward ledge at the bottom; **Lip width** sets the opening (shown in the info box). |
| Ring fitter | Lamps with a harp (spider washer, ~7/16" / 11 mm hole), E12/E14 sockets (~29 mm shade ring), E26/E27 sockets (~40 mm shade ring), pendant cord sets | A hub with a centre hole on three spokes in the solid band. **Fitter at** top (harp, pendant) or bottom (sits on a table-lamp socket). The fitter is always printed on the bed, so a top fitter prints the shade upside down (pictures turned to suit). Measure your harp stud or socket and add a little clearance. |
| Ceiling bulb grip | A BR40 LED flood bulb (125 mm across) in a recessed ceiling light | See below. |

#### Ceiling bulb grip

The shade hangs on the bulb itself: unscrew the bulb, push its screw end up through the collar from inside the shade until the collar rests on the slope just above the bulb's widest part, and screw both back in. The collar is 134 mm across outside and reaches 19.5 mm up into the can, which needs to be about 145 mm or more inside. Eight slots let warm air out past the grip. The shade can be round or flat-sided, straight, tapered or an hourglass, but has to be at least 130 mm wide inside everywhere, because the bulb goes in from the open bottom.

A **dome** hangs closed end down and has no open bottom, so its collar ends in 16 springy fingers that snap over the bulb's widest part: push it straight up onto the cool bulb until it clicks, pull gently to check it, and take it off by unscrewing it together with the bulb. **Dome snaps on with: Flexing collar** has no fingers: a thin, smooth collar with two low bumps on opposite sides bends slightly oval as the bulb goes through (worked out at about 18 N / 4 lb to push on and 33 N / 7 lb to pull off for a 150 mm PETG dome; not measured). Print it in PETG with a brim. A round dome needs tree supports inside its tip, a tall pointed one none. One picture over the whole dome is meant to be seen from below.

**Bulb diameter** sizes the grip for other flood bulbs (the sizes above are for 125 mm); their shape is scaled from the measured BR40, so print just the collar first and try it. **Collar below bulb** moves the shade down from the ceiling, **Grip size** makes the opening a little wider or narrower. It prints upside down, standing on the collar, without supports (pictures turned to suit). Use PETG and an LED bulb only, and check that the bulb's package allows covered or enclosed lights.

The bulb's shape was measured on one bulb with printed test rings (117 mm wide at 46.7 mm, 120 mm at 43.8 mm, 123 mm at 37.9 mm and 125 mm at 27.7 mm above its face). Other BR40 bulbs may differ a little.

#### Snap-on base and lid

The base holds the puck light in a snap-in pocket with a cord channel at the back; the vented lid closes the top. Both click into a small groove inside each end of the shade, so the lamp holds together when you pick it up. The groove is added to the shade while this option is on, and the solid bands are at least 4 mm tall to carry it, so print all three parts from the same settings.

- **Puck light Ø** and **Puck light height** start at 59.52 × 8.11 mm, measured on the 3DZWMAN light. For another puck light, type in its caliper measurements and the pocket, spring arms and base height follow. The cord channel takes cords up to about 3 mm.
- The shade must be wide enough for the puck (79 mm inside for the 3DZWMAN) and Max thickness at least 2 mm; a red warning says so if not, with a button that sets the smallest size that works.
- Print the base and lid in PETG with 3 walls and 15 % infill, no supports. Both STLs already lie the right way up. Print the shade in white PLA as usual.
- **Clip fit** sets how firmly base and lid click in. **Snug** (the default) fills the groove so nothing rattles, **Tight** also presses outward, **Loose** is the fit of earlier versions. The shade is the same for all three: to tighten a lamp you already have, reprint only the base or lid.
- **Lid** picks the pattern of the openings: sunburst, swirl, flower, round holes, honeycomb, stars or hearts. **Picture or text (lithophane)** makes the top a thin plate that glows, with small vents round it. Choose its picture under **Picture on the lid**; add words with **Text → Add text → Place: On the lid**.
- **Lamp** in the 3D view shows the whole lamp assembled, pulled apart, or the shade alone.

The base was printed and tested on a 127 mm lamp. The lid's snaps were made stronger after that print, and other sizes are scaled from it, so check the fit before a long print.

#### Spinning base and lid

The shade and lid turn on ball bearings under the puck light; the light and its cord stand still. The shade and lid are the same as for the snap-on base, so ones you already printed fit. The lamp is about 16 mm taller than with the snap-on base.

Pick the **Bearing** first; the foot, turntable and tray are different for each:

- **One 6810ZZ**: the smoothest and quietest. The steps below are for this one.
- **Three skate bearings (608)**: cheap and easy to find, a little noisier. They lie flat around the cord like rollers, and the turntable rides on their outer edges. See the differences after the steps.

To buy for the 6810ZZ: one **6810ZZ** bearing (also sold as 61810-2Z; 50 mm inside, 65 mm outside, 7 mm thick) and four **M3 × 16** screws with pan or socket heads. ZZ means metal shields, which turn more easily than the rubber seals of a 2RS.

1. Print **Bearing test + spacer** first. The bearing should drop over the hub and into the ring by hand, without wobbling. Keep the spacer: the lamp needs it.
2. Print the **Foot**, **Turntable**, **Puck tray** and **Lid** in PETG with 3 walls and 15 % infill, no supports.
3. Put the bearing on the foot's hub, the turntable over the bearing, and the spacer on top of the hub.
4. Feed the cord's plug down through the tray, spacer and foot (the hole passes a plug or switch up to about 16 × 20 mm). Screw the tray to the foot with the four screws, through the spacer. Tighten gently: they cut their own thread.
5. Lay the cord in the groove under the puck, click the puck in, and press the cord into the channel under the foot.
6. Click on the shade and lid. Turn it by the ribbed edge or the lid.

With **skate bearings** you need three 608s (8 mm inside, 22 mm outside, 7 mm thick), such as [608ZZ metal-shielded ball bearings, 10 pieces](https://www.amazon.com/dp/B07DZDLB3N) (Amazon item B07DZDLB3N), and three M3 × 16 screws. There is no spacer: drop a bearing onto each post of the foot, set the turntable on top, and screw the tray straight to the foot. The bearing test then spins like the real thing, so try it with your bearings in. The turntable rolls on its printed cone, so sand down any seam bump you feel there.

**Rubber feet**: the foot has four shallow pockets underneath for stick-on feet of 8.5 × 2.5 mm, such as [llxieym Clear Rubber Feet, 300 pieces](https://www.amazon.com/dp/B073W1B3G1) (Amazon item B073W1B3G1). They stand out 1.7 mm, so the lamp doesn't slide or rock if the foot warped a little. To keep it flat, print the foot in the middle of the bed with a brim.

**Screws**: for example [uxcell M3×16 Phillips pan-head screws, stainless, 100 pieces](https://www.amazon.com/dp/B07ML9VHRT) (Amazon item B07ML9VHRT). Others fit if the head is at most 6.5 mm wide and not countersunk. **Don't leave them out**, with either bearing: they trap the turntable between tray and foot. Without them only the cord holds the foot on.

**Motor** (skate bearings only, designed but not printed yet): set **Turned by** to Motor and a 3 rpm gear motor in a 32 mm tall box under the foot turns the shade once in about 1½ minutes. A wheel with a rubber O-ring runs along the inside of the turntable and slips when you hold the shade. Print the **Motor box**, the **Motor holder + wheel** and the **Foot** again; turntable, tray, shade and lid stay the same. Buy a [Micro Traders 3 RPM gear motor](https://www.amazon.com/dp/B0D4YDXN9D) (Amazon item B0D4YDXN9D) and measure its shaft, its shaft's offset and its ears first, because the listing doesn't give them all. The app lists the other parts and the steps.

Reprinting a skate-bearing lamp from before January 2027: the foot now holds the bearings 0.76 mm (0.03") higher, to keep the turntable from rubbing on it. Only the **Foot** needs reprinting; all other parts stay the same.

The shade must be at least 93 mm inside for the 3DZWMAN puck, and the puck at least 52 mm across. Picked up by the lid, the turntable rises about 1 mm and catches under the tray, so the whole lamp comes along. If new bearings feel stiff, that is their grease: rinse it out with degreaser and add a drop of light oil. The skate version has been printed and turns; its taller foot and the 6810ZZ version have not been printed yet.

Use an LED bulb: PLA softens at about 60 °C. **Spin** in the 3D view turns the lamp about its axis at the set **rpm**. **Animate (strobe)** simulates a strobe light that flashes each time the next picture faces you, so the pictures play like a flip book (pictures per second = rpm × pictures ÷ 60; about 10–12 looks smooth). In real life that needs a strobe synced to the turntable (or a zoetrope with slits); under steady light the pictures just slide past. It is exported standing up, ready to print without supports.

The 3D view switches to a **Backlit** finish that simulates light shining through; pick Clay to see the geometry. Export is STL or **3MF** (the same mesh in a much smaller file that slicers open directly). Flat: back at Z = 0, picture side up. Curved and lamp shades: exported standing up (bottom edge at Z = 0), ready to print upright. Flat shapes also get a **Stand STL**: a block with a slot tilted 10° back, sized to the plate's max thickness plus 0.4 mm. A lithophane needs only the photo's brightness, so no models are downloaded or run in this mode.

The panel warns when min thickness is under 0.6 mm, max is over 4 mm, or the two are less than 1.5 mm apart.

**Printing tips** (also in the app under *Printing tips*): plain white or natural PLA (heavily pigmented bright white can block light; coloured and silk filaments wash out the picture), 100 % infill, 0.12–0.16 mm layers, slow outer walls, printed upright on its bottom edge with a brim. Light it with a white LED of roughly 300–600 lumens a few centimetres behind. Print a small test piece (about 2" wide) first to check your filament.

## Parameters

| Parameter | What it does |
|---|---|
| Relief height / Base thickness | Z range of the carving / flat material underneath (mm) |
| Compression method | **Gradient domain** (Weyrich-style, the most "carved" look; default) or **Base/detail split** (fast) |
| Depth compression | How hard the large-scale depth is flattened (0 = keep, 1 = coin-flat) |
| Detail boost | Gain on fine detail (eyes, folds, fur) |
| Edge falloff | Width of the smooth fillet from the subject edge down to the base, so there is no vertical cliff |
| Background | Flat base, or keep the background compressed (`Background level`) |
| Intaglio | Cut-in relief (subject recessed below the top surface) |
| Tone carving | Cuts areas that are clearly darker than their surroundings into the surface (and raises lighter ones) by this many mm, e.g. pupils and highlights. Depth estimation can't see painted features: a black pupil is the same distance away as the white of the eye. Presets: **Illustration** 0.8 mm, **Landscape** 0.5 mm (brings out the sun, clouds and silhouettes that depth misses), **Portrait** 0.4 mm (eyes, teeth, beard); off for Pet and Object, where dark fur and shadows would turn into dents. *Raise dark areas* flips it; *Tone carving scale* (Advanced) sets how big an area each pixel is compared against. |
| Advanced → Finishing tool Ø | Default 1/16" ball. Sets the grid spacing (auto = tool radius / 2) |
| Advanced → B-spline tolerance | Max deviation of the STEP surface from the grid (default 0.01 mm) |
| Advanced → Mask cleanup | Removes mask slivers thinner than the cutter can reproduce (whiskers, stray hair) |
| Advanced → others | Base/detail scale, discontinuity threshold, photo texture, smoothing, guided-upsampling ε, mask threshold |

Presets live in [`presets/*.json`](presets/). They set the "look" only, so size and machining settings are kept when you switch presets.

## Development

```bash
npm test            # unit tests (Poisson solver, B-spline fit, STEP import via OpenCascade, STL watertightness, pipeline)
npm run typecheck
npm run build       # static site in dist/
npm run tune -- --images samples/ --grid params/grid.json     # contact sheets for preset tuning
npm run export -- --image photo.jpg --preset pet --width-in 6  # headless photo → STEP/STL
```

The core pipeline (`src/core/`) is pure TypeScript with no DOM, so it runs unchanged in the browser workers and in Node.

| Path | Contents |
|---|---|
| `src/core/relief.ts` | Guided upsampling, base/detail compression (v1), gradient-domain compression (v2), edge falloff |
| `src/core/poisson.ts` | Screened Poisson solver (Jacobi-PCG, coarse-to-fine) |
| `src/core/resample.ts` | Tool-driven machining grid, pre-fit smoothing |
| `src/core/bspline.ts` | Separable least-squares bicubic B-spline fit, tolerance-driven control net |
| `src/core/step.ts` | STEP AP214 writer (surface body or closed solid) |
| `src/core/mesh.ts` | Closed meshes: heightfield, outline-cut shapes, lamp shade, stand; binary STL |
| `src/core/lithoText.ts` | Text on a lithophane: glowing or dark letters, around a lamp shade or on chosen pictures |
| `src/core/bulbGrip.ts` | Collar that hangs a lamp shade on a recessed-ceiling flood bulb |
| `src/core/lampShape.ts` | Shapes of a lamp shade: round or many-sided, straight, tapered, vase or dome |
| `src/core/lampLid.ts` | Patterns of the lamp's lid, and the lid as a lithophane |
| `src/ui/placeDialog.ts` | Moving and scaling a picture on its panel |
| `src/core/lampKit.ts` | Snap-on lamp base and lid sized from the shade and puck light (solid modelling with `manifold-3d`) |
| `src/core/litho.ts` | Lithophane thickness mapping, outlines (rounded, oval, heart, hanging hole) |
| `src/core/cutter.ts` | Tool simulation (ball, tapered ball, V-bit, flat) |
| `src/core/cam.ts` | Roughing / finishing toolpaths, G-code writer, speeds and feeds |
| `src/core/files.ts` | 3MF (zip) and 16-bit PNG height map writers |
| `src/models/` | transformers.js model stage, BiRefNet WebGPU graph patch |
| `src/workers/` | Model worker (WebGPU/WASM) and compute worker (relief, fit, export) |
| `src/ui/` | UI, three.js preview with raking light |
| `tools/` | Tuning harness and export CLI (Node) |

### Tuning presets

`npm run tune` runs the models once per photo (cached in `.cache/`). It then renders a raking-light preview of the machining heightfield for every combination in the parameter grid (`params/grid.json`) and writes one labelled contact sheet per photo to `out/tune/`. Pick the winners and copy their values into `presets/<name>.json`.

## Design decisions (deviations from the original brief)

- **No opencascade.js.** The B-spline fit and STEP writer are our own code. Reasons:
  - The machining grid is regular, so the least-squares surface fit separates into two banded 1-D solves. That is exact and takes about 0.1 s for a 6"×8" relief. `GeomAPI_PointsToBSplineSurface` on ~190 k points is very slow and memory-hungry, and opencascade.js is a ~60 MB WASM download that hasn't been released since 2023.
  - Control points sit at the Greville abscissae, so the surface is a true height field and its boundary curves lie exactly in the side planes. That makes the closed solid a clean 6-face BRep.
  - OpenCascade is still used **in the tests** to check that every STEP we write imports correctly (`occt-import-js`). A manual `BRepCheck_Analyzer` run on a 6"-wide portrait reported both files valid, with a positive solid volume.
- **BiRefNet runs in the browser thanks to two build-time / load-time workarounds** (both verified to give identical outputs in `test/onnxPatch.test.ts`):
  - `src/models/onnxPatch.ts` rewrites the downloaded model: 16-way `Concat`/`Split` become trees (WebGPU allows 16 storage buffers per shader), `Sum` becomes `Add`s, and `Slice(Cast→int64)` becomes `Cast(Slice)`. Those last ops had no WebGPU kernel and fell back to the CPU, where BiRefNet's deformable convolutions ran out of WASM memory.
  - A small Vite plugin (`vite.config.ts`) lets onnxruntime-web pass the `enableInt64` WebGPU option, which its JS layer otherwise drops. The build fails loudly if a future onnxruntime-web changes the code it patches.
  - If BiRefNet still fails on a given GPU, the app falls back to ormbg automatically.
- **Mask sanity check.** `src/core/maskQuality.ts` flags masks that are mostly grey, fall apart into pieces, or cover almost nothing, and the UI offers a one-click retry with another mask model. That is what turns a photo the mask model doesn't understand into a warning instead of a fragmented relief.
- **Edge-aware depth upsampling** uses a guided filter steered by the photo. Lower ε snaps depth edges tighter to photo edges but lets more photo texture into the depth.

## Status vs. milestones

| # | Milestone | Status |
|---|---|---|
| 1 | Photo → depth + mask → shaded preview on WebGPU | ✅ (≈0.5 s warm on WebGPU; ~10 s first time while the GPU kernels compile) |
| 2 | Compression v1 + edge falloff + parameters UI | ✅ |
| 3 | Tuning harness + first presets | ✅ harness; presets are a first pass from 3 public test photos and need the owner's samples |
| 4 | STEP surface export | ✅ written and validated in OpenCascade; **needs a Fusion import + scallop toolpath test** |
| 5 | STEP solid + STL | ✅ |
| 6 | Gradient-domain compression (v2) | ✅ (default for Portrait/Pet) |
| 7 | Nice-to-haves | Offline service worker ✅ (fresh cache per deploy); crop/rotate ✅; mask brush and saved sessions not started |

## Open questions for the owner

- Typical finished size and max relief depth?
- Usual material (hardwood, MDF, aluminum, plastic)? This affects default smoothing and tool size.
- Main machine (router vs. VMC)? This affects default tool diameter and size limits.
