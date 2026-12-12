# IIT Delhi 3D Campus

Walk around a 3D model of the IIT Delhi campus in your browser. You play a small robot and can explore the roads, lawns, hostels, sports grounds and main buildings.

**Play:** https://iitd-3d-campus.vercel.app

Works best on a laptop or desktop with a keyboard and mouse, in Chrome.

## Controls

| Key | Action |
|---|---|
| Click | Look around with the mouse |
| Esc | Free the mouse |
| W A S D | Move |
| Shift | Run |
| Space | Jump |
| Scroll | Zoom the camera |
| `[` `]` | Slower / faster |
| M | Full campus map (click a name to go there) |
| Option + click | Building info |

The **Jump to** list at the top left takes you straight to a hostel, gate, ground or landmark. Click its title to fold the list away, and click again to open it.

The minimap at the top right shows where you are. **Click the minimap (or press M) to open the full campus map, then click any name on it (a building, hostel, ground or road) to jump straight there.** It works like the Jump to list, but for every place shown on the map. Scroll to zoom and drag to move the map.

## What's in it

- The campus layout (buildings, roads, grounds, the boundary wall) built from OpenStreetMap data
- Hand-made 3D versions of many buildings, including hostels, the Main Building, LHC, the Central Library, SAC and the sports grounds
- Trees, lawns with kerb stones, grass and road markings
- A minimap and a full map you can zoom, drag and click to jump anywhere
- Quick travel to dozens of places (the Jump to list)

The world shows outsides only, apart from a few buildings you can walk into. It is a fan project and not an official IIT Delhi product. Some details may not match the real campus.

## Run it yourself

You need [Node.js](https://nodejs.org) 20.19 or newer.

```bash
npm install
npm run dev        # opens on http://localhost:5173
npm run build      # makes the static site in dist/
npm run preview    # serves dist/ locally
```

`npm run fetch-osm` downloads fresh map data into `public/data/campus.json`.

## Made by

- **Bhavishya Singh** ([@Bhavishya-Singh-IITD](https://github.com/Bhavishya-Singh-IITD))
- **Ritik** ([@rit7k](https://github.com/rit7k))

## Built with

- [Three.js](https://threejs.org) and [Vite](https://vite.dev), plain JavaScript, no backend
- Written with [Claude Code](https://claude.com/claude-code)

## Credits

- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the Open Database License (ODbL)
- Character: RobotExpressive by Tomás Laulhé (CC0), from the three.js examples
