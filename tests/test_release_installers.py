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

    def test_releases_publish_what_the_updater_reads(self):
        workflow = (ROOT / '.github/workflows/release.yml').read_text()
        updater = (ROOT / 'src/updater.rs').read_text()
        self.assertIn('tags: ["v*"]', workflow)
        # Pushes to main build nothing; a build of main is made by hand.
        self.assertNotIn('branches:', workflow)
        self.assertIn('workflow_dispatch:', workflow)
        self.assertIn('/releases/latest', updater)
        # A tag publishes the Latest release; main replaces the latest-main pre-release, which never becomes Latest.
        self.assertIn('--verify-tag --latest', workflow)
        main_step = workflow.split('Publish the latest build of main', 1)[1]
        self.assertIn('tag=latest-main', main_step)
        self.assertEqual(main_step.count('--prerelease --latest=false'), 2)
        self.assertIn('"latest-main"', updater)
        self.assertIn('releases/tags/latest-main', (ROOT / 'scripts/install-binary.sh').read_text())
        # Only builds of main give way to a newer one.
        self.assertIn("cancel-in-progress: ${{ github.ref == 'refs/heads/main' }}", workflow)
        for name in ('build.json', 'CHANGELOG.md', 'SHA256SUMS.txt'):
            with self.subTest(name=name):
                self.assertIn(name, workflow)
                self.assertIn(name, updater)
        self.assertIn('FARSCAPE_VERSION:', workflow)
        self.assertIn('FARSCAPE_VERSION', (ROOT / 'build.rs').read_text())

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

    def test_every_installer_lets_lan_devices_connect_unless_told_otherwise(self):
        installers = {
            'linux': ROOT / 'scripts/install-binary.sh',
            'windows': ROOT / 'packaging/windows/install.ps1',
            'macos': ROOT / 'packaging/macos/install.sh',
        }
        for name, path in installers.items():
            with self.subTest(installer=name):
                script = path.read_text()
                self.assertIn('FARSCAPE_BIND', script)
                self.assertIn('0.0.0.0:8876', script)
                self.assertNotRegex(script, re.compile(r"--web['\"]?\s*(</string><string>)?127\.0\.0\.1|--web 127\.0\.0\.1"))

if __name__ == '__main__':
    unittest.main()
