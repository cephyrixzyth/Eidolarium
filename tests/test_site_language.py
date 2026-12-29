"""The language for everyone: who may change it, and that it is kept."""
import json
import pathlib
import tempfile
import unittest
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))

import site_language
from account_error import AccountError
from site_language import SiteLanguage


class SiteLanguageTests(unittest.TestCase):
    def test_it_is_kept_and_comes_before_the_start_value(self):
        with tempfile.TemporaryDirectory() as folder:
            self.assertEqual(SiteLanguage(folder).info(), {"language": ""})
            site = SiteLanguage(folder, "es-MX")
            self.assertEqual(site.info(), {"language": "es-MX"})
            self.assertEqual(site.choose({"language": "pt-BR"}), {"language": "pt-BR"})
            self.assertEqual(SiteLanguage(folder, "es-MX").code, "pt-BR")
            site.choose({"language": ""})
            self.assertEqual(SiteLanguage(folder, "es-MX").code, "")

    def test_only_codes_are_taken(self):
        site = SiteLanguage()
        for good in ("auto", "en-US", "zh-Hant", "ja"):
            self.assertEqual(site.choose({"language": good})["language"], good)
        for bad in ("../x", "english", "EN", 3, ["es"], "es-MX\n"):
            with self.assertRaises(AccountError):
                site.choose({"language": bad})
        for bad in ({}, [], None):
            with self.assertRaises(AccountError):
                site.choose(bad)
        self.assertEqual(site.code, "ja")

    def test_a_broken_file_and_a_folder_that_cannot_be_written(self):
        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder, site_language.FILE)
            for text in ("nonsense", "[]", json.dumps({"language": "../x"})):
                path.write_text(text)
                self.assertEqual(SiteLanguage(folder, "fr").code, "fr")
            file = pathlib.Path(folder, "file")
            file.write_text("")
            site = SiteLanguage(file / "below")
            with self.assertRaises(AccountError) as caught:
                site.choose({"language": "fr"})
            self.assertEqual(caught.exception.status, 500)
            self.assertEqual(site.code, "")

    def test_every_word_file_is_served(self):
        self.assertIn("words/es-MX.json", site_language.ASSETS)
        self.assertIn("words/es.json", site_language.ASSETS)


if __name__ == "__main__":
    unittest.main()
