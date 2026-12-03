#!/bin/sh
# Downloads the raw sources into scripts/raw/ (not committed). Run once, then `python3 scripts/bake.py`.
set -eu
cd "$(dirname "$0")"
mkdir -p raw
UA="snow-globe-build/1.0"
OVERPASS="${OVERPASS:-https://maps.mail.ru/osm/tools/overpass/api/interpreter}"

# Everything OpenStreetMap has around the hill.
curl -fsS --max-time 300 -A "$UA" -o raw/hill.json "$OVERPASS" \
  --data-urlencode 'data=[out:json][timeout:90];(nwr(52.2030,20.9500,52.2135,20.9700););out body geom;'

# Tall buildings and building parts between the hill and the city centre.
curl -fsS --max-time 300 -A "$UA" -o raw/skyline.json "$OVERPASS" --data-urlencode 'data=
[out:json][timeout:180][bbox:52.203,20.950,52.265,21.045];
(
  wr["building"]["height"~"^([3-9][0-9]|[1-9][0-9][0-9])"];
  wr["building:part"]["height"~"^([3-9][0-9]|[1-9][0-9][0-9])"];
  wr["building"]["building:levels"~"^(9|[1-9][0-9])$"];
  wr["building:part"]["building:levels"~"^(9|[1-9][0-9])$"];
);
out body geom;'

# GUGiK digital terrain model, 2 m grid, EPSG:2180, float32 GeoTIFF.
curl -fsS --max-time 300 -A "$UA" -o raw/dem.tif \
  'https://mapy.geoportal.gov.pl/wss/service/PZGIK/NMT/GRID1/WCS/DigitalTerrainModelFormatTIFF?SERVICE=WCS&VERSION=1.0.0&REQUEST=GetCoverage&COVERAGE=DTM_PL-KRON86-NH_TIFF&FORMAT=image/tiff&BBOX=633450,483540,634130,484280&CRS=EPSG:2180&RESPONSE_CRS=EPSG:2180&WIDTH=340&HEIGHT=370'
