# Our own copy of the map sources

Saved on 2026-12-22, clipped to Riverwood where the source allows. Everything here may be kept, copied and changed under the terms below. None of it is shipped to the website, which only needs `public/data/`.

`cache/` holds the exact files the bake scripts read. Rebuilding from them (with the lidar archive) gives the same `public/data/` files, byte for byte, as of the day they were saved. `SHA256SUMS` lists a checksum for each file, and `npm run restore-sources` checks them.

| Copy | What it is | Where it came from | Licence and credit |
| --- | --- | --- | --- |
| `cache/osm-map.json` | Streets, homes, water, paths, businesses | [OpenStreetMap](https://www.openstreetmap.org/copyright) API | ODbL 1.0. Credit "© OpenStreetMap contributors". A database adapted from it must be shared under the ODbL if it is made public. |
| `cache/overture-2026-12-16.0-building.parquet` | Building outlines, including homes too new for OpenStreetMap | [Overture Maps](https://docs.overturemaps.org/attribution), release 2026-12-16.0 | ODbL 1.0. Outlines from OpenStreetMap and Microsoft. |
| `cache/overture-2026-12-16.0-address.parquet` | Address points | National Address Database, US DOT, through Overture Maps | Marked public domain (US) in the data itself. |
| `cache/chm-window.bin`, `.json` | 1 m tree height, cut from tile 032012002 | [Meta and World Resources Institute](https://registry.opendata.aws/dataforgood-fb-forests/) | CC BY 4.0. Credit "Meta and World Resources Institute (WRI) - 2024. High Resolution Canopy Height Maps (CHM). Source imagery for CHM © 2016 Maxar." Say if it was changed. |
| `cache/terrarium-*.png` | The elevation the game uses now | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen) | Open data; each supplier has its own terms. For the US: "3DEP data courtesy of the U.S. Geological Survey". |
| `elevation-1m/riverwood-1m-elevation.tif` | 1 m bare-ground elevation in metres (NAVD88, UTM 17N), from lidar flown November 2019 to August 2020. Values are unchanged; only the area is cut down. **Not used by the game yet.** | [USGS 3DEP](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map), tile `USGS_1M_17_x73y396_NC_HurricaneFlorence_2020_D20` | Public domain. Credit to USGS is requested. |
| `riverwood-lidar.tar` (kept outside the repo, about 180 MB) | Laser scan points for roof shapes, building heights and which trees are evergreen | [USGS 3DEP](https://registry.opendata.aws/usgs-lidar/), `NC_JohnstonCo_2014` | Public domain. Credit to USGS is requested. |

The live weather comes from [Open-Meteo](https://open-meteo.com/en/terms) while the game runs, so there is nothing to save. Its data is CC BY 4.0 and its free service is for non-commercial use. Its server is open source (AGPL) if we ever need to run our own.

## Refreshing the copies

Delete `.cache/`, run `npm run bake-data`, then `python3 scripts/fetch-new-homes.py`, copy the new files here and update `SHA256SUMS`. A refresh picks up whatever has changed in OpenStreetMap, so the map changes too.
