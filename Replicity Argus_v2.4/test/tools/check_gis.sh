#!/usr/bin/env bash
# GIS interoperability check with GDAL (the library QGIS uses): every GeoJSON layer file must convert to
# GeoPackage and to ESRI Shapefile without errors. Usage: test/tools/check_gis.sh <folder with *.geojson>
set -u
DIR="$1"; OUT="$(mktemp -d)"; FAIL=0
command -v ogr2ogr >/dev/null || { echo "ogr2ogr (GDAL) not installed: skipped"; exit 0; }
for f in "$DIR"/*.geojson; do
  n="$(basename "$f" .geojson)"
  info="$(ogrinfo -so -al "$f" 2>&1)"
  geom="$(echo "$info" | sed -n 's/^Geometry: //p' | head -1)"; count="$(echo "$info" | sed -n 's/^Feature Count: //p' | head -1)"
  crs="$(echo "$info" | grep -c 'ID\["EPSG",4326\]')"
  e1="$(ogr2ogr -f GPKG "$OUT/$n.gpkg" "$f" 2>&1 | grep -E '^ERROR' || true)"
  e2="$(ogr2ogr -f 'ESRI Shapefile' "$OUT/$n.shp" "$f" 2>&1 | grep -E '^ERROR' || true)"
  status=ok; [ -n "$e1$e2" ] && { status=FAIL; FAIL=1; }; [ "$geom" = "Unknown (any)" ] && { status="FAIL (mixed geometry)"; FAIL=1; }; [ "$crs" -ge 1 ] || { status="FAIL (CRS)"; FAIL=1; }
  printf '%-48s %-22s %6s features  EPSG:4326  GPKG+SHP %s\n' "$n" "$geom" "$count" "$status"
  [ -n "$e1$e2" ] && echo "   $e1 $e2"
done
rm -rf "$OUT"; exit $FAIL
