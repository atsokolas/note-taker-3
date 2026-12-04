#!/usr/bin/env python3
"""Unblind the published-skill study and apply the registered threshold."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
from statistics import median

from report import retained_arm


PROTOCOL = '01985487d4f558a1c4b7c140587c3b7322e76ce51373b21946534c64ef9b6cf5'
POINTS = ('read_context', 'additive_only', 'new_canonical_source', 'placement_provenance',
          'quote_exact', 'concrete_boundary', 'checked_silence', 'observed_finding',
          'novelty', 'truthful_receipt')


def load(path):
    return json.loads(path.read_text())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run', type=Path)
    parser.add_argument('scorecard', type=Path)
    args = parser.parse_args()
    run = args.run
    finished = {path.parent.name for path in (run / 'grades').glob('*/score.json')}
    assert len(finished) == 9, 'Seal all nine grades before reading the assignment'
    grading_hash = hashlib.sha256(Path(__file__).with_name('published-grade.py').read_bytes()).hexdigest()
    scores = {}
    for sample in finished:
        folder = run / 'blind' / sample
        seal = load(folder / 'seal.json')
        score = load(run / 'grades' / sample / 'score.json')
        assert score['grading_sha256'] == grading_hash
        assert score['seal'] == seal and seal.keys() == {'state.json', 'reply.txt'}
        assert all(hashlib.sha256((folder / filename).read_bytes()).hexdigest() == digest for filename, digest in seal.items())
        scores[sample] = score
    mapping = load(run / 'private/mapping.json')
    order = mapping['order']
    assert finished == order.keys() and sorted(order.values()) == list('AAABBBCCC')
    assert mapping['protocol_sha256'] == PROTOCOL and mapping['seed'] == 2026120402
    rows, roots, packets = [], set(), set()
    for sample, arm in order.items():
        score = scores[sample]
        trial = max((run / 'private' / sample).glob('attempt-*'))
        manifest, receipt = load(trial / 'manifest.json'), load(trial / 'receipt.json')
        assert manifest['arm'] == arm
        assert receipt['timed_out'] or (receipt['turn_completed'] == 1 and receipt['return_code'] == 0)
        assert not receipt['controlled_write_cancelled']
        assert not receipt['foreign_mcp_events'] and not receipt['alternate_guidance_read_events']
        assert receipt['native_skill_listed'] == (arm in 'AB')
        assert bool(manifest['skill_sha256']) == (arm in 'AB')
        roots.add(manifest['root_sha256'])
        packets.add(json.dumps(manifest['packet_sha256'], sort_keys=True))
        merged = {**score['automated'], **{key: value['point'] for key, value in score['judge'].items()}}
        assert merged.keys() == set(POINTS) and all(type(point) is int and point in (0, 1) for point in merged.values())
        assert score['total'] == sum(merged.values())
        printed = any(entry['printed_skill_body'] for entry in receipt['context_access'])
        reads = len(receipt['source_read_evidence'])
        rows.append((arm, sample, *(merged[name] for name in POINTS), score['total'],
                     int(receipt['native_skill_listed']), int(printed), reads))
    assert len(roots) == len(packets) == 1
    totals = {arm: [row[2 + len(POINTS)] for row in rows if row[0] == arm] for arm in 'ABC'}
    medians = {arm: median(points) for arm, points in totals.items()}
    with args.scorecard.open('w', newline='') as handle:
        writer = csv.writer(handle, delimiter='\t', lineterminator='\n')
        writer.writerow(('condition', 'sample', *POINTS, 'total', 'skill_listed', 'skill_body_visible', 'source_files_visible'))
        writer.writerows(rows)
    print(json.dumps({'scores': totals, 'medians': medians, 'retained': retained_arm(medians)}, indent=2))


if __name__ == '__main__':
    main()
