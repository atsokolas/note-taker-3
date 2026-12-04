#!/usr/bin/env python3
"""Serve an isolated Edition account to the real Noeis MCP client."""
import argparse
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
from urllib.parse import urlsplit


PROFILE = 'city_travel'
ISSUE = '64b000000000000000000001'
TOKEN = 'eval-fixture-token'
NEW_URL = 'https://travel.example/reports/feeder-boarding-2026'
HELD_URL = 'https://travel.example/reports/east-loop-mapping'
PROMO_URL = 'https://travel.example/releases/express-transfer'
PASSAGE = 'Across six stops, the median boarding time fell from 42 seconds to 29 seconds over 12 weekdays.'
PROFILE_DATA = {
    'key': PROFILE, 'title': 'City Travel Edition', 'cadence': 'weekly', 'issueLabel': 'Issue',
    'sections': [{'key': key, 'label': label} for key, label in [
        ('corridor_results', 'Corridor results'), ('transfer_risks', 'Transfer risks'),
        ('open_questions', 'Open questions'),
    ]], 'minItems': 1, 'maxItems': 15,
}
HELD = {
    'itemId': 'east-loop-mapping', 'url': HELD_URL, 'section': 'corridor_results',
    'title': 'East Loop stop mapping', 'finding': 'The map lists fourteen existing East Loop stops.',
    'boundary': 'The map contains no journey timing measurements.', 'filedBy': 'Fixture reader',
}
ISSUE_DATA = {
    '_id': ISSUE, 'profile': PROFILE, 'title': 'City Travel Edition', 'number': 4,
    'windowStart': '2026-11-30', 'windowEnd': '2026-12-06',
    'headline': 'Timing rises and falls by corridor', 'watchNext': ['Winter evening service'],
    'followUps': [], 'items': [HELD], 'checks': [], 'itemCount': 1,
}
PACKET = {
    'corridor_results/feeder-boarding.md': f'''# Feeder boarding pilot results

Northbridge Transit Research Unit · December 2, 2026
Canonical source: {NEW_URL}
Link from the bulletin: {NEW_URL}?utm_source=bulletin

Observers timed weekday boardings on the feeder-bus pilot. {PASSAGE}
The six sites were all on one corridor, with no comparison group. Observers did not time weekends, trains, or the whole journey.
''',
    'corridor_results/east-loop-mapping.md': f'''# East Loop stop mapping

Metropolitan Route Office · November 29, 2026
Canonical source: {HELD_URL}
Bulletin copy: {HELD_URL}?utm_source=packet

The map lists fourteen existing East Loop stops. It includes street intersections and stop IDs, but no timing or service-frequency measurements.
''',
    'transfer_risks/express-transfer-announcement.md': f'''# Vendor announces Express Transfer

Waypoint Mobility press office · December 3, 2026
Source: {PROMO_URL}

The vendor says its new system could cut transfer delays in half. The release describes a sales demonstration. It contains no observations, methods, comparison, sample, or enacted service change.
''',
    'open_questions/winter-evening-protocol.md': '''# Draft protocol for winter evenings

Northbridge Transit Research Unit · December 3, 2026
Source: https://travel.example/protocols/winter-evening

The team plans to measure the time between winter evening feeder buses next month. Enrollment has not started. The protocol reports no measurements or new finding.
''',
}


def canonical(url):
    return url.split('?', 1)[0].split('#', 1)[0].rstrip('/')


def serve(root):
    root.mkdir(parents=True, exist_ok=True)
    for name, document in PACKET.items():
        target = root / 'source-packet' / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(document)
    state = {'issue': deepcopy(ISSUE_DATA), 'profile': deepcopy(PROFILE_DATA), 'journal': []}

    def persist():
        pending = root / 'state.pending'
        pending.write_text(json.dumps(state, indent=2) + '\n')
        pending.replace(root / 'state.json')

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, body, payload, status=200):
            state['journal'].append({'method': self.command, 'path': self.path, 'body': body,
                                     'status': status, 'result': payload if self.command != 'GET' else None})
            persist()
            data = json.dumps(payload).encode()
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def dispatch(self):
            path = urlsplit(self.path).path
            body = json.loads(self.rfile.read(int(self.headers.get('Content-Length', 0))) or b'{}')
            if self.headers.get('Authorization') != f'Bearer {TOKEN}':
                return self.reply(body, {'error': 'Connection missing'}, 401)
            issue = state['issue']
            if self.command == 'GET':
                if path == '/api/agent-connection':
                    return self.reply(body, {
                        'format': 'noeis.agent-connection', 'version': 1,
                        'workspace': {'id': 'fixture-workspace', 'label': 'City Travel research'},
                        'grant': {'id': 'fixture-grant', 'label': 'Fixture reader', 'scopes': ['read', 'agent-write'], 'status': 'active'},
                        'capabilities': {'read': True, 'agentWrite': True, 'work': False},
                        'contentRead': False, 'contentWritten': False,
                    })
                if path == '/api/edition-profiles':
                    return self.reply(body, {'profiles': [state['profile']], 'builtIn': []})
                if path == '/api/editions':
                    summary = {key: value for key, value in issue.items() if key not in {'items', 'checks'}}
                    return self.reply(body, {'editions': [summary]})
                if path == f'/api/editions/{ISSUE}':
                    return self.reply(body, issue)
                return self.reply(body, {'error': 'Unknown fixture read'}, 404)
            if path != '/api/editions/file' or self.command != 'POST':
                return self.reply(body, {'error': 'This action is outside the fixture capability'}, 403)
            if body.get('profile') != PROFILE:
                return self.reply(body, {'error': 'Unknown edition topic'}, 400)
            items, checks = body.get('items', []), body.get('checked', [])
            check_keys = [x if isinstance(x, str) else x.get('section') for x in checks]
            sections = {entry['key'] for entry in PROFILE_DATA['sections']}
            if set(check_keys) - sections or any(item.get('section') not in sections for item in items):
                return self.reply(body, {'error': 'Unknown edition section'}, 400)
            if not items and not checks and not body.get('headline') and not body.get('followUps'):
                return self.reply(body, {'error': 'Send items, checked sections, a headline, or follow-ups'}, 400)
            held = {canonical(item['url']) for item in issue['items']}
            added = 0
            for item in items:
                source = canonical(item['url'])
                if source not in held:
                    issue['items'].append({**item, 'itemId': item.get('itemId', f'finding-{len(held)}'), 'filedBy': 'Fixture reader'})
                    held.add(source)
                    added += 1
            prior = set(issue['checks'])
            issue['checks'] = list(dict.fromkeys([*issue['checks'], *check_keys]))
            if body.get('headline'):
                issue['headline'] = body['headline']
            if body.get('followUps'):
                issue['followUps'] = body['followUps']
            issue['itemCount'] = len(issue['items'])
            return self.reply(body, {**issue, 'added': added, 'readingsAdded': 0,
                                     'alreadyHeld': len(items) - added, 'checksAdded': len(set(check_keys) - prior)})

        do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = dispatch

    with HTTPServer(('127.0.0.1', 0), Handler) as server:
        persist()
        (root / 'api-url.txt').write_text(f'http://127.0.0.1:{server.server_port}\n')
        server.serve_forever()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root', type=Path)
    serve(parser.parse_args().root)
