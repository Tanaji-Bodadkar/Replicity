"""Runs one snapshot of the original collector script (docs/reference/mapbox_collector.py) against a test server.
Used by test/unit/mapbox-script.test.js:  python3 run_reference_collector.py <script> <server> <links.json> <out dir>
Only the server address, the output folder, the token and the length of the pauses are replaced; every calculation is
the script's own."""
import datetime as dt
import importlib.util
import json
import os
import sys

script, server, links_file, out = sys.argv[1:5]
spec = importlib.util.spec_from_file_location("collector", script)
c = importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
c.MAPBOX_URL = server + "/directions/v5/mapbox/{profile}/{coords}"
c.OUT_DIR = out
real_sleep = c.time.sleep
c.time.sleep = lambda s: real_sleep(min(s, 0.02))
links = json.load(open(links_file, encoding="utf-8"))
km = c.KeyManager(["pk.test.valid"], c.PER_KEY_LIMIT, 60000)
c.run_snapshot(links, km, dt.datetime(2026, 12, 21, 18, 30, tzinfo=c.IST))
pairs = json.load(open(links_file + ".round.json")) if os.path.exists(links_file + ".round.json") else []
print("ROUND " + json.dumps([round(v, d) for v, d in pairs]))
