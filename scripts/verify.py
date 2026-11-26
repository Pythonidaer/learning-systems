#!/usr/bin/env python3
"""Verify all imported bytes against the saved snapshots, without network access."""
import gzip
import hashlib
import io
import json
from pathlib import Path
import tarfile
from migrate import counts
ROOT=Path(__file__).resolve().parents[1]
catalog=json.loads((ROOT/'content/catalog.json').read_text())['collections']
assert len(catalog)==13
files_total=0
for entry in catalog:
    spec=json.loads(next((ROOT/'migrations').glob(f'{entry["migration"]:03d}-*.json')).read_text())
    assert all(entry[k]==v for k,v in spec.items()), entry['repository']
    if entry['status']=='empty':
        assert entry['commit'] is None and entry['counts']['lessons']==0
        continue
    data=(ROOT/entry['snapshot']).read_bytes()
    assert hashlib.sha256(data).hexdigest()==entry['snapshotSha256']
    manifest=json.loads((ROOT/'source-snapshots'/(entry['repository'].split('/')[1]+'.files.json')).read_text())
    with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as tar:
        members={m.name:m for m in tar.getmembers() if m.isfile()}
        assert set(members)=={f['path'] for f in manifest['files']}
        for f in manifest['files']:
            raw=tar.extractfile(members[f['path']]).read()
            assert len(raw)==f['bytes'] and hashlib.sha256(raw).hexdigest()==f['sha256'],f['path']
            files_total+=1
        raw=tar.extractfile(entry['coursePath']).read()
        if entry['coursePath'].endswith('.gz'):raw=gzip.decompress(raw)
        course_data=(ROOT/entry['course']).read_bytes()
        assert raw==course_data,entry['repository']+' course bytes changed'
        assert hashlib.sha256(course_data).hexdigest()==entry['courseSha256']
        course=json.loads(course_data)
        assert course['id']==entry['courseId'] and counts(course)==entry['counts']
        for asset in entry['assetPaths']:
            assert (ROOT/'content/assets'/entry['repository'].split('/')[1]/asset).read_bytes()==tar.extractfile(asset).read()
        for notice in entry['notices']:
            source_path=notice.split('/'+entry['repository'].split('/')[1]+'/')[1]
            assert (ROOT/notice).read_bytes()==tar.extractfile(source_path).read()
    print(entry['repository'],entry['counts']['lessons'],'lessons: verified')
print(f'13 migrations verified; {files_total} original files preserved; 2 empty sources recorded.')
