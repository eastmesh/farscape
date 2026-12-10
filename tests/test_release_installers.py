import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]

class ReleaseInstallerContractTest(unittest.TestCase):
    def test_release_workflow_builds_all_supported_platforms_and_includes_install_helpers(self):
        workflow = (ROOT / '.github/workflows/release.yml').read_text()
        for target in ('linux-x86_64', 'windows-x86_64', 'macos-aarch64', 'macos-x86_64'):
            with self.subTest(target=target):
                self.assertIn(target, workflow)
        for helper in ('scripts/install-binary.sh', 'packaging/windows/install.ps1', 'packaging/macos/install.sh'):
            with self.subTest(helper=helper):
                self.assertIn(helper, workflow)

    def test_every_push_to_main_publishes_what_the_updater_reads(self):
        workflow = (ROOT / '.github/workflows/release.yml').read_text()
        updater = (ROOT / 'src/updater.rs').read_text()
        self.assertIn('branches: [main]', workflow)
        self.assertIn('pub const MAIN_TAG: &str = "latest-main";', updater)
        self.assertIn('tag=latest-main', workflow)
        for name in ('build.json', 'CHANGELOG.md', 'SHA256SUMS.txt'):
            with self.subTest(name=name):
                self.assertIn(name, workflow)
                self.assertIn(name, updater)
        # The checksums and build description replace the old ones only after the archives they describe.
        self.assertLess(workflow.index('dist/*.tar.gz dist/*.zip dist/CHANGELOG.md --clobber'), workflow.index('dist/SHA256SUMS.txt dist/build.json --clobber'))
        for name in ('FARSCAPE_VERSION', 'FARSCAPE_CHANNEL'):
            with self.subTest(name=name):
                self.assertIn(name + ':', workflow)
                self.assertIn(name, (ROOT / 'build.rs').read_text())

    def test_platform_install_guides_cover_install_uninstall_and_preserve_data(self):
        guides = [ROOT / 'INSTALL.md', ROOT / 'packaging/linux/INSTALL.txt', ROOT / 'packaging/windows/INSTALL.txt', ROOT / 'packaging/macos/INSTALL.txt']
        text = '\n'.join(path.read_text().lower() for path in guides)
        for phrase in ('install', 'uninstall', 'user data'):
            with self.subTest(phrase=phrase):
                self.assertIn(phrase, text)
        for path in (ROOT / 'packaging/windows/uninstall.ps1', ROOT / 'packaging/macos/uninstall.sh'):
            with self.subTest(path=path.name):
                self.assertTrue(path.is_file())

    def test_linux_binary_installer_does_not_install_rust_or_build_from_source(self):
        script = (ROOT / 'scripts/install-binary.sh').read_text()
        self.assertNotRegex(script, re.compile(r'rustup|cargo\s+build|apt-get\s+install[^\n]*build-essential'))
        self.assertIn('systemctl --user', script)
        self.assertIn('SHA256SUMS.txt', script)

if __name__ == '__main__':
    unittest.main()
