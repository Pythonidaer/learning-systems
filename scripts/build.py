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
# The local SQLite database in data/ is personal and is not copied here.
assert (out / 'index.html').exists()
assert 'learningSystemsMode' not in (out / 'index.html').read_text()
assert len(json.loads((out / 'content/catalog.json').read_text())['collections']) == 13
for path in out.rglob('*'):
    if path.suffix in {'.sqlite', '.sqlite-wal', '.sqlite-shm'} or path.name.endswith('.sqlite-journal'):
        raise SystemExit(f'Refusing to publish local database file {path}')
print('Built static studio in dist/')
