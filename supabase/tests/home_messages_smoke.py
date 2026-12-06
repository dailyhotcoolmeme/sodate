"""Live opt-in smoke test. Creates one marked note and deletes it through its owner API."""
import argparse
import json
import secrets
import urllib.error
import urllib.request
from pathlib import Path

PROJECT = 'https://kmakdtcavtheaqobktlj.supabase.co'

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--write-test', action='store_true', required=True)
    parser.parse_args()
    key = Path.home().joinpath('.config/sodate/supabase-anon-key-moit').read_text().strip()
    headers = {'Authorization': 'Bearer ' + key, 'apikey': key, 'Content-Type': 'application/json'}
    owner, other = secrets.token_hex(32), secrets.token_hex(32)

    def request(path, data=None):
        req = urllib.request.Request(PROJECT + path, data=json.dumps(data).encode() if data is not None else None, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=30) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    def call(action, token=owner, **body):
        return request('/functions/v1/board', {'action': action, 'ownerToken': token, **body})

    note_id = None
    try:
        assert call('createHomeMessage', content='')[0] == 400
        assert call('createHomeMessage', content='a' * 301)[0] == 400
        assert call('createHomeMessage', content='<b>invalid</b>')[0] == 400
        assert call('listHomeMessages', before={'id': 'bad', 'at': 'bad'})[0] == 400
        status, created = call('createHomeMessage', content='[설치 검증 · 자동 삭제] 공개 글 등록과 소유권 확인')
        assert status == 200, created
        note_id = created['post']['id']
        status, duplicate = call('createHomeMessage', content='[설치 검증 · 자동 삭제] 공개 글 등록과 소유권 확인')
        assert status == 200 and duplicate['post']['id'] == note_id, duplicate
        status, listed = call('listHomeMessages')
        mine = next(row for row in listed['messages'] if row['id'] == note_id)
        assert status == 200 and mine['mine'] is True and 'nickname' not in mine
        status, listed_other = call('listHomeMessages', token=other)
        assert next(row for row in listed_other['messages'] if row['id'] == note_id)['mine'] is False
        status, old_board = request('/rest/v1/board_posts?select=id&id=eq.' + note_id)
        assert status == 200 and old_board == [], (status, old_board)
        assert call('deletePost', token=other, postId=note_id)[0] == 403
        assert call('deletePost', postId=note_id)[0] == 200
        assert all(row['id'] != note_id for row in call('listHomeMessages')[1]['messages'])
        note_id = None
        print('PASS: validation, idempotency, ownership, old-board isolation, deletion')
    finally:
        if note_id:
            status, result = call('deletePost', postId=note_id)
            assert status == 200, ('Test note cleanup failed', result)

if __name__ == '__main__':
    main()
