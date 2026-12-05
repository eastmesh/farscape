"""Disposable end-to-end updater tests; no real systemd service or network."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


RUNNING_AS_ROOT = hasattr(os, "geteuid") and os.geteuid() == 0
# Tests that do not run update.sh to completion, so they also work as root.
ROOT_SAFE_TESTS = {"test_worker_respects_shell_update_lock", "test_root_is_refused_without_changes"}


class UpdateInstallationTests(unittest.TestCase):
    def setUp(self):
        # update.sh deliberately refuses root, so as root only the refusal itself can be tested.
        if RUNNING_AS_ROOT and self._testMethodName not in ROOT_SAFE_TESTS:
            self.skipTest("update.sh refuses to run as root by design; run these tests as a normal user")
        self.tmp = tempfile.TemporaryDirectory(prefix="updater-", dir=os.environ.get("TMPDIR"))
        self.addCleanup(self.tmp.cleanup)
        base = Path(self.tmp.name)
        self.home = base / "home"
        self.home.mkdir()
        self.bin = base / "bin"
        self.bin.mkdir()
        self.seed = base / "seed"
        self.seed.mkdir()
        (self.seed / "scripts").mkdir()
        for name in ("update.sh", "service-common.sh", "update-worker.py"):
            shutil.copy2(ROOT / "scripts" / name, self.seed / "scripts" / name)
        (self.seed / ".gitignore").write_text("target/\n")
        (self.seed / "version").write_text("old\n")
        self.env = dict(os.environ, HOME=str(self.home), XDG_CONFIG_HOME=str(self.home / ".config"),
                        PATH=str(self.bin) + ":/usr/bin:/bin", GIT_CONFIG_NOSYSTEM="1",
                        GIT_AUTHOR_NAME="Test", GIT_AUTHOR_EMAIL="test@example.com",
                        GIT_COMMITTER_NAME="Test", GIT_COMMITTER_EMAIL="test@example.com")
        self.git("init", "-b", "main", cwd=self.seed)
        self.git("add", ".", cwd=self.seed)
        self.git("commit", "-m", "old", cwd=self.seed)
        self.old = self.git("rev-parse", "HEAD", cwd=self.seed).stdout.strip()
        self.remote = base / "remote.git"
        self.git("clone", "--bare", str(self.seed), str(self.remote), cwd=base)
        self.checkout = base / "checkout"
        self.git("clone", str(self.remote), str(self.checkout), cwd=base)
        (self.seed / "version").write_text("new\n")
        self.git("commit", "-am", "new", cwd=self.seed)
        self.new = self.git("rev-parse", "HEAD", cwd=self.seed).stdout.strip()
        self.git("push", str(self.remote), "main", cwd=self.seed)
        self.git("config", "--global", f"url.{self.remote.as_uri()}.insteadOf", "https://github.com/eastmesh/farscape.git", cwd=base)
        self.config = self.home / ".config/meshcore-timeline"
        self.config.mkdir(parents=True)
        (self.config / "bind").write_text("127.0.0.1:8876\n")
        self.unit = self.home / ".config/systemd/user/meshcore-web-preview.service"
        self.unit.parent.mkdir(parents=True)
        self.unit.write_text("fixture\n")
        self.installed = self.home / ".local/libexec/meshcore-web"
        self.installed.parent.mkdir(parents=True)
        self.installed.write_text("old binary\n")
        self.installed.chmod(0o755)
        (self.config / "installed-commit").write_text(self.old + "\n")
        self.log = base / "calls"
        self.env["TEST_LOG"] = str(self.log)
        self.stub("systemctl", 'echo "systemctl $*" >> "$TEST_LOG"\nif [[ "$*" == *MainPID* ]]; then echo $$; fi\n')
        self.stub("curl", 'echo "curl $*" >> "$TEST_LOG"\necho \'{"connection":{}}\'\n')
        self.stub("cmp", 'echo "cmp $*" >> "$TEST_LOG"\nexit 0\n')
        self.stub("cargo", 'echo "cargo $*" >> "$TEST_LOG"\nif [[ ${FAIL_BUILD:-0} == 1 ]]; then exit 42; fi\nmkdir -p target/release\nprintf "new binary\\n" > target/release/meshcore-rust-client\n')

    def stub(self, name, body):
        path = self.bin / name
        path.write_text("#!/bin/bash\nset -e\n" + body)
        path.chmod(0o755)

    def git(self, *args, cwd):
        return subprocess.run(["git", *args], cwd=cwd, env=self.env, text=True, capture_output=True, check=True)

    def run_update(self, *args, **extra):
        return subprocess.run(["bash", "scripts/update.sh", *args], cwd=self.checkout,
                              env={**self.env, **extra}, capture_output=True, text=True)

    def assert_old(self):
        self.assertEqual(self.git("rev-parse", "HEAD", cwd=self.checkout).stdout.strip(), self.old)
        self.assertEqual(self.installed.read_text(), "old binary\n")
        self.assertEqual((self.config / "installed-commit").read_text().strip(), self.old)

    def test_bookkeeping_failure_keeps_active_checkout_and_invalidates_metadata(self):
        self.stub("install", 'if [[ "$*" == *meshcore-update-worker.py* ]]; then exit 42; fi\nexec /usr/bin/install "$@"\n')
        result = self.run_update("--expected", self.new)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata", result.stderr.lower())
        self.assertEqual(self.git("rev-parse", "HEAD", cwd=self.checkout).stdout.strip(), self.new)
        self.assertEqual(self.installed.read_text(), "new binary\n")
        self.assertFalse((self.config / "installed-commit").exists())

    def test_worker_respects_shell_update_lock(self):
        import fcntl
        import importlib.util
        spec = importlib.util.spec_from_file_location('worker_lock_test', ROOT / 'scripts/update-worker.py')
        worker = importlib.util.module_from_spec(spec); spec.loader.exec_module(worker)
        (self.config / 'checkout').write_text(str(self.checkout))
        with (self.config / 'update.lock').open('w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            with self.assertRaisesRegex((RuntimeError, OSError), 'update|lock'):
                worker.run('check-update', self.config, str(self.remote))
        self.assertFalse((self.checkout / '.git/FETCH_HEAD').exists())

    def test_worker_install_inherits_lock_without_deadlock(self):
        (self.config / 'checkout').write_text(str(self.checkout))
        result = subprocess.run(['python3', str(ROOT / 'scripts/update-worker.py'), 'install-update'],
                                env=self.env, text=True, capture_output=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((self.config / 'installed-commit').read_text().strip(), self.new)

    def test_checkout_ahead_of_installed_revision_can_install(self):
        # A locally fast-forwarded checkout (e.g. after `git pull`) that still contains
        # the installed revision must not block an update to the newer upstream commit.
        self.git("pull", "--ff-only", cwd=self.checkout)
        self.assertEqual(self.git("rev-parse", "HEAD", cwd=self.checkout).stdout.strip(), self.new)
        (self.config / "checkout").write_text(str(self.checkout))
        (self.config / "installed-commit").write_text(self.old + "\n")
        result = subprocess.run(["python3", str(ROOT / "scripts/update-worker.py"), "install-update"],
                                env=self.env, text=True, capture_output=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((self.config / "installed-commit").read_text().strip(), self.new)
        self.assertEqual(self.installed.read_text(), "new binary\n")

    def test_fast_forward_build_and_activation(self):
        result = self.run_update("--expected", self.new)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(self.git("rev-parse", "HEAD", cwd=self.checkout).stdout.strip(), self.new)
        self.assertEqual(self.installed.read_text(), "new binary\n")
        self.assertEqual((self.config / "installed-commit").read_text().strip(), self.new)
        self.assertEqual((self.config / "checkout").read_text().strip(), str(self.checkout))
        self.assertEqual((self.installed.parent / "meshcore-web.previous").read_text(), "old binary\n")
        calls = self.log.read_text()
        for command in ("cargo build --release --locked", "cargo test --locked", "systemctl --user restart", "curl "):
            self.assertIn(command, calls)

    def test_build_failure_restores_checkout_and_preserves_install(self):
        result = self.run_update("--expected", self.new, FAIL_BUILD="1")
        self.assertNotEqual(result.returncode, 0)
        self.assert_old()
        self.assertNotIn("systemctl --user restart", self.log.read_text())

    def test_moved_pin_is_rejected_before_build(self):
        result = self.run_update("--expected", self.old)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Upstream moved", result.stderr)
        self.assert_old()
        self.assertNotIn("cargo ", self.log.read_text())

    def test_dirty_checkout_is_rejected_before_fetch_or_build(self):
        (self.checkout / "version").write_text("local edit\n")
        result = self.run_update("--expected", self.new)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Checkout is dirty", result.stderr)
        self.assert_old()
        self.assertEqual((self.checkout / "version").read_text(), "local edit\n")
        self.assertNotIn("cargo ", self.log.read_text())
        self.assertFalse((self.checkout / ".git/FETCH_HEAD").exists())

    @unittest.skipUnless(RUNNING_AS_ROOT, "only meaningful when the tests run as root")
    def test_root_is_refused_without_changes(self):
        result = self.run_update("--expected", self.new)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("not sudo", result.stderr)
        self.assert_old()
        self.assertFalse(self.log.exists() and "cargo " in self.log.read_text())
        self.assertFalse((self.checkout / ".git/FETCH_HEAD").exists())


if __name__ == "__main__":
    unittest.main()
