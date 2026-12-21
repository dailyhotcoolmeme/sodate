"""Resolve the existing local credentials only for the two explicitly invoked jobs."""
import os
from pathlib import Path


def configure_supplement():
    project = 'https://kmakdtcavtheaqobktlj.supabase.co'
    if os.environ.get('SUPABASE_URL', project).rstrip('/') != project:
        raise ValueError('운영 프로젝트 불일치')
    if not os.environ.get('SUPABASE_SERVICE_ROLE_KEY'):
        key = Path.home()/'.config/sodate/supabase-service-key-moit'
        os.environ['SUPABASE_SERVICE_ROLE_KEY'] = key.read_text().strip()
    os.environ['SUPABASE_URL'] = project
