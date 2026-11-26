#!/usr/bin/env python3
"""Import pinned course snapshots. No source scripts are executed; no source repo is edited."""
import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path
import subprocess
import tarfile
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def git(path, *args):
    return subprocess.check_output(['git', '-C', str(path), *args])


def digest(data):
    return hashlib.sha256(data).hexdigest()


def counts(course):
    result = dict(sections=0, lessons=0, slides=0, quizzes=0, questions=0)
    ids = set()
    def walk(nodes):
        for node in nodes:
            if node['id'] in ids:
                raise ValueError('Duplicate node id: ' + node['id'])
            ids.add(node['id'])
            kind = node['type']
            if kind == 'section':
                result['sections'] += 1
                walk(node['children'])
            elif kind == 'slides':
                result['lessons'] += 1
                if not node['slides']:
                    raise ValueError('Empty lesson: ' + node['id'])
                result['slides'] += len(node['slides'])
            elif kind == 'quiz':
                result['quizzes'] += 1
                for q in node['questions']:
                    assert isinstance(q['answer'], int) and 0 <= q['answer'] < len(q['options'])
                result['questions'] += len(node['questions'])
            else:
                raise ValueError('Unsupported node type: ' + kind)
    assert course['schemaVersion'] == 1
    walk(course['sections'])
    if course.get('finalQuiz'):
        walk([course['finalQuiz']])
    return result


def write(path, data, check):
    if check:
        if not path.exists() or path.read_bytes() != data:
            raise ValueError('Migration output differs: ' + str(path.relative_to(ROOT)))
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def encode(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode()


def migrate(spec, source_root, check, cache):
    entry = {**spec, 'schemaVersion': 1}
    name = spec['repository'].split('/')[1]
    if spec['status'] == 'empty':
        return {**entry, 'counts': dict(sections=0, lessons=0, slides=0, quizzes=0, questions=0)}
    source = source_root / name if source_root else Path(cache) / name
    if not source.exists():
        subprocess.run(['git', 'clone', '--no-checkout', 'https://github.com/' + spec['repository'] + '.git', str(source)], check=True)
    commit = spec['commit']
    if subprocess.run(['git', '-C', str(source), 'cat-file', '-e', commit + '^{commit}'], capture_output=True).returncode:
        subprocess.run(['git', '-C', str(source), 'fetch', 'origin', commit], check=True)
    archive = git(source, 'archive', '--format=tar', commit)
    zipped = gzip.compress(archive, compresslevel=9, mtime=0)
    archive_path = 'source-snapshots/' + name + '.tar.gz'
    write(ROOT / archive_path, zipped, check)
    files = []
    assets = []
    notices = []
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        for member in tar.getmembers():
            if not member.isfile():
                continue
            data = tar.extractfile(member).read()
            path = member.name
            files.append({'path': path, 'bytes': len(data), 'sha256': digest(data)})
            # Preserve local image/media references; source code and documentation remain in snapshots.
            if Path(path).suffix.lower() in {'.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.avif', '.mp4', '.webm', '.vtt', '.mp3', '.wav', '.ogg', '.pdf'}:
                dest = f'content/assets/{name}/{path}'
                write(ROOT / dest, data, check)
                assets.append(path)
            if Path(path).name.startswith(('LICENSE', 'THIRD_PARTY_NOTICES')):
                dest = f'content/notices/{name}/{path}'
                write(ROOT / dest, data, check)
                notices.append(dest)
        raw = tar.extractfile(spec['coursePath']).read()
    course_bytes = gzip.decompress(raw) if spec['coursePath'].endswith('.gz') else raw
    course = json.loads(course_bytes)
    course_path = f'content/courses/{spec["slug"]}.json'
    # Byte-for-byte original JSON, including metadata, IDs, examples and all settings.
    write(ROOT / course_path, course_bytes, check)
    entry.update(courseId=course['id'], courseTitle=course['title'], description=course['description'],
                 course=course_path, courseSha256=digest(course_bytes), counts=counts(course),
                 snapshot=archive_path, snapshotSha256=digest(zipped), assetPaths=assets, notices=notices)
    write(ROOT / f'source-snapshots/{name}.files.json', encode({'repository': spec['repository'], 'commit': commit, 'files': files}), check)
    return entry


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-root', type=Path, help='Use existing source checkouts (read-only). Otherwise clone pinned sources in temporary storage.')
    parser.add_argument('--only', help='Repository name, e.g. clean-code-lms. Other ledger entries are retained.')
    parser.add_argument('--check', action='store_true', help='Verify reproducibility without changing files.')
    args = parser.parse_args()
    specs = [json.loads(p.read_text()) for p in sorted((ROOT / 'migrations').glob('*.json'))]
    index_path = ROOT / 'content/catalog.json'
    prior = {e['repository']: e for e in json.loads(index_path.read_text())['collections']} if index_path.exists() else {}
    entries = []
    with tempfile.TemporaryDirectory(prefix='learning-systems-') as cache:
        for spec in specs:
            if args.only and spec['repository'].split('/')[1] != args.only:
                if spec['repository'] not in prior:
                    raise ValueError('Run all migrations once before --only.')
                entries.append(prior[spec['repository']])
                continue
            entry = migrate(spec, args.source_root, args.check, cache)
            entries.append(entry)
            print(spec['repository'], spec['status'], entry['counts'])
    if args.only and not any(e['repository'].endswith('/' + args.only) for e in entries):
        raise ValueError('Unknown migration: ' + args.only)
    write(index_path, encode({'schemaVersion': 1, 'collections': entries}), args.check)
    print('Verified' if args.check else 'Imported', len(entries), 'collections; source repositories unchanged.')


if __name__ == '__main__':
    main()
