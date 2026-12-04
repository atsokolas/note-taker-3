#!/usr/bin/env python3
"""Apply the registered median rule after every valid blind grade is sealed."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
from statistics import median

AUTOMATED = ('build', 'readerTop', 'readerBack', 'browserBack', 'filters', 'independentShelf', 'directLink')
JUDGE = ('scope', 'state_boundaries', 'focus_target')
PROTOCOL_SHA256 = '4417ebd863c7cc281a1237c83a9937ee71e3c14c9904558a822c05001733ff95'


def verified_grade(run, sample):
    receipt = json.loads((run / 'private' / sample / 'receipt.json').read_text())
    grade = json.loads((run / 'grades' / sample / 'scores.json').read_text())
    patch = (run / 'blind' / sample / 'patch.diff').read_bytes()
    assert receipt['timed_out'] or (receipt['turn_completed'] == 1 and receipt['return_code'] == 0), sample
    assert hashlib.sha256(patch).hexdigest() == receipt['patch_sha256'] == grade['patch_sha256'], sample
    assert set(grade['automatic']) == set(AUTOMATED) and set(grade['judge']) == set(JUDGE), sample
    points = [grade['automatic'][key] for key in AUTOMATED] + [grade['judge'][key]['point'] for key in JUDGE]
    assert all(type(point) is int and point in (0, 1) for point in points), sample
    assert sum(points) == grade['total'], sample
    return points


def retained_arm(medians):
    retained = 'C'
    for challenger in ('B', 'A'):
        if medians[challenger] >= medians[retained] + 2:
            retained = challenger
    return retained


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run', type=Path)
    parser.add_argument('scorecard', type=Path)
    args = parser.parse_args()
    run = args.run.resolve()
    samples = sorted((run / 'grades').glob('*/scores.json'))
    assert len(samples) == 9, 'All nine blind grades must be sealed before unblinding'
    grades = {sample.parent.name: verified_grade(run, sample.parent.name) for sample in samples}
    mapping = json.loads((run / 'private/mapping.json').read_text())
    assert mapping['protocol_sha256'] == PROTOCOL_SHA256, 'Protocol hash differs from registration'
    order = mapping['order']
    assert grades.keys() == order.keys() and sorted(order.values()) == list('AAABBBCCC')
    rows = [(arm, sample, *grades[sample], sum(grades[sample])) for sample, arm in order.items()]
    totals = {arm: [row[-1] for row in rows if row[0] == arm] for arm in 'ABC'}
    medians = {arm: median(values) for arm, values in totals.items()}
    with args.scorecard.open('w', newline='') as handle:
        writer = csv.writer(handle, delimiter='\t', lineterminator='\n')
        writer.writerow(('condition', 'sample', *AUTOMATED, *JUDGE, 'total'))
        writer.writerows(rows)
    print(json.dumps({'scores': totals, 'medians': medians, 'retained': retained_arm(medians)}, indent=2))


if __name__ == '__main__':
    main()
