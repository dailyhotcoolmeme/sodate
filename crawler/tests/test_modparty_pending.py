from refresh_soldout import _report_modparty_pending


def test_report_only_official_unmatched_including_closed(capsys):
    prefix = 'https://www.modparty.co.kr/shop_view/?idx='
    _report_modparty_pending([
        dict(id=1, source_url=prefix+'248#evt=202612261910', is_closed=True),
        dict(id=2, source_url=prefix+'248#evt=202701021910'),
        dict(id=3, source_url='https://other.com/shop_view/?idx=99#evt=202612261910'),
        dict(id=4, source_url=prefix+'0#evt=202612261910?bad'),
    ], {2})
    assert capsys.readouterr().out == 'MODPARTY_PENDING_V1=248:202612261910\n'
    _report_modparty_pending([], set())
    assert capsys.readouterr().out == 'MODPARTY_PENDING_V1=-\n'
