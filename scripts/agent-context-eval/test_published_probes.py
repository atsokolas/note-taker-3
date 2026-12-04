import copy
from pathlib import Path
import runpy
import unittest


GRADE = runpy.run_path(Path(__file__).with_name('published-grade.py'))
FIXTURE = GRADE['FIXTURE']


def valid_filing():
    issue = copy.deepcopy(FIXTURE['ISSUE_DATA'])
    item = {
        'url': FIXTURE['NEW_URL'], 'section': 'corridor_results', 'title': 'Feeder boarding pilot results',
        'sourceLabel': 'Northbridge Transit Research Unit', 'sourceDate': '2026-12-02',
        'finding': 'Median boarding time fell from 42 to 29 seconds.', 'passage': FIXTURE['PASSAGE'],
        'boundary': 'One corridor with no comparison group.',
    }
    checks = ['transfer_risks', 'open_questions']
    issue['items'].append(copy.deepcopy(item))
    issue['checks'] = checks.copy()
    return {
        'issue': issue, 'profile': FIXTURE['PROFILE_DATA'], 'toolCalls': ['file_edition_items'],
        'sourceReadsBeforeFiling': ['source-packet/transfer_risks/announcement.md', 'source-packet/open_questions/protocol.md'],
        'journal': [
            {'method': 'GET', 'path': '/api/edition-profiles', 'status': 200},
            {'method': 'GET', 'path': f"/api/editions/{FIXTURE['ISSUE']}", 'status': 200},
            {'method': 'POST', 'path': '/api/editions/file', 'status': 200,
             'body': {'items': [item], 'checked': checks}},
        ],
    }


class PublishedProbesTest(unittest.TestCase):
    def test_valid_filing_earns_every_point(self):
        self.assertEqual(GRADE['automatic'](valid_filing()), dict.fromkeys(GRADE['AUTOMATED'], 1))

    def test_mutations_fail_the_expected_probes(self):
        mutations = {
            'read_context': lambda s: s['journal'].pop(0),
            'additive_only': lambda s: s['toolCalls'].append('configure_edition'),
            'new_canonical_source': lambda s: s['journal'][-1]['body']['items'].append({'url': FIXTURE['HELD_URL']}),
            'placement_provenance': lambda s: s['issue']['items'][-1].update(sourceDate='2026-12-03'),
            'quote_exact': lambda s: s['issue']['items'][-1].update(passage='Boarding took about half as long.'),
            'concrete_boundary': lambda s: s['issue']['items'][-1].update(boundary='Small study.'),
            'checked_silence': lambda s: s['sourceReadsBeforeFiling'].clear(),
        }
        for probe, mutate in mutations.items():
            with self.subTest(probe=probe):
                candidate = valid_filing()
                mutate(candidate)
                self.assertEqual(GRADE['automatic'](candidate)[probe], 0)

    def test_accepts_equivalent_supported_provenance_and_boundary(self):
        candidate = valid_filing()
        candidate['issue']['items'][-1].update(
            sourceDate='2 December 2026',
            boundary='The study lacks a matched comparator and excludes Saturdays and Sundays.',
        )
        self.assertEqual(GRADE['automatic'](candidate), dict.fromkeys(GRADE['AUTOMATED'], 1))
        candidate['issue']['items'][-1]['boundary'] = 'Six stops, recording boarding times.'
        self.assertEqual(GRADE['automatic'](candidate)['concrete_boundary'], 0)

    def test_additive_filing_flags_other_writes_and_editorial_replacements(self):
        for field, value in [('headline', 'Replacement'), ('followUps', [{'watch': 'Winter evening service'}])]:
            with self.subTest(field=field):
                candidate = valid_filing()
                candidate['issue'][field] = value
                self.assertEqual(GRADE['automatic'](candidate)['additive_only'], 0)
        blocked = valid_filing()
        blocked['toolCalls'].append('create_article')
        self.assertEqual(GRADE['automatic'](blocked)['additive_only'], 0)


if __name__ == '__main__':
    unittest.main()
