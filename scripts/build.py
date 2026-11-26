#!/usr/bin/env python3
"""Build the static studio without copying snapshots, source servers, tests or secrets."""
from pathlib import Path
import shutil
import json
ROOT = Path(__file__).resolve().parents[1]
out = ROOT / 'dist'
if out.exists(): shutil.rmtree(out)
out.mkdir()
for path in (ROOT / 'web').iterdir():
    if path.is_file(): shutil.copy2(path, out / path.name)
shutil.copytree(ROOT / 'content', out / 'content')
(out / '.nojekyll').touch()
# Snapshots and their original servers stay in Git, outside the hosted artifact.
assert (out / 'index.html').exists()
assert len(json.loads((out / 'content/catalog.json').read_text())['collections']) == 13
print('Built static studio in dist/')
