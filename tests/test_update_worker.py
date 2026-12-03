import importlib.util
import json
import os
import pathlib
import subprocess
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]

class UpdateWorkerTest(unittest.TestCase):
    def test_check_rejects_dirty_checkout(self):
        spec = importlib.util.spec_from_file_location('worker', ROOT / 'scripts/update-worker.py')
        worker = importlib.util.module_from_spec(spec); spec.loader.exec_module(worker)
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp); repo = root / 'repo'; repo.mkdir()
            subprocess.run(['git', 'init', '-q', '-b', 'main', str(repo)], check=True)
            subprocess.run(['git', '-C', str(repo), 'config', 'user.email', 'test@example.com'], check=True)
            subprocess.run(['git', '-C', str(repo), 'config', 'user.name', 'Test'], check=True)
            (repo/'a').write_text('a')
            subprocess.run(['git', '-C', str(repo), 'add', 'a'], check=True)
            subprocess.run(['git', '-C', str(repo), 'commit', '-qm', 'first'], check=True)
            commit = subprocess.check_output(['git', '-C', str(repo), 'rev-parse', 'HEAD'], text=True).strip()
            config = root/'config'; config.mkdir()
            (config/'checkout').write_text(str(repo)); (config/'installed-commit').write_text(commit)
            (repo/'a').write_text('dirty')
            with self.assertRaisesRegex(ValueError, 'dirty'):
                worker.run('check-update', config, str(repo))

    def test_check_compares_remote_to_installed_not_checkout(self):
        spec = importlib.util.spec_from_file_location('worker', ROOT / 'scripts/update-worker.py')
        worker = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(worker)
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            subprocess.run(['git', 'init', '-q', '-b', 'main', str(root/'repo')], check=True)
            repo = root/'repo'
            subprocess.run(['git', '-C', str(repo), 'config', 'user.email', 'test@example.com'], check=True)
            subprocess.run(['git', '-C', str(repo), 'config', 'user.name', 'Test'], check=True)
            (repo/'a').write_text('a')
            subprocess.run(['git', '-C', str(repo), 'add', 'a'], check=True)
            subprocess.run(['git', '-C', str(repo), 'commit', '-qm', 'first'], check=True)
            latest = subprocess.check_output(['git', '-C', str(repo), 'rev-parse', 'HEAD'], text=True).strip()
            config = root/'config'; config.mkdir()
            (config/'checkout').write_text(str(repo))
            (config/'installed-commit').write_text(latest)
            worker.run('check-update', config, str(repo))
            result = json.loads((config/'update-status.json').read_text())
            self.assertEqual(result['state'], 'ready')
            self.assertEqual(result['latest'], latest)
            (repo/'a').write_text('modified')
            with self.assertRaisesRegex(ValueError, 'dirty'):
                worker.run('install-update', config, str(repo))
            self.assertEqual(json.loads((config/'update-status.json').read_text())['state'], 'error')
            self.assertEqual((repo/'a').read_text(), 'modified')

if __name__ == '__main__': unittest.main()
