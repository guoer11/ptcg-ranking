"""Exercise only synthetic reports and verified public storage names."""
import base64
import importlib.util
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

spec = importlib.util.spec_from_file_location("summary", Path(__file__).resolve().parents[1] / "scripts/security-scan-summary.py")
summary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summary)

class ScanSummaryTest(unittest.TestCase):
    def test_exact_reviewed_storage_assignments(self):
        self.assertTrue(summary.PUBLIC_STORAGE_IDENTIFIERS)
        for path, variable, value in summary.PUBLIC_STORAGE_IDENTIFIERS:
            row = {"RuleID": "generic-api-key", "File": path, "Secret": value, "Match": variable + '="' + value + '"'}
            self.assertEqual(summary.classify(row), "public_browser_storage_identifier")
            self.assertEqual(summary.classify({**row, "File": "scripts/security-scan-summary.py", "Match": variable + '", "' + value + '"'}), "public_browser_storage_identifier")
            for change in ({"File": "unreviewed.js"}, {"RuleID": "another-rule"}, {"Secret": value + "x"}, {"Match": 'secret="' + value + '"'}):
                self.assertEqual(summary.classify({**row, **change}), "unreviewed")

    def test_encrypted_identity_wrapped_keys_are_not_credentials(self):
        wrapped = base64.b64encode(b"x" * 384).decode("ascii")
        self.assertEqual(len(wrapped), 512)
        self.assertTrue(summary.ENCRYPTED_IDENTITY_FILES)
        for path in summary.ENCRYPTED_IDENTITY_FILES:
            row = {
                "RuleID": "generic-api-key",
                "File": path,
                "Secret": wrapped,
                "Match": '"wrapped_key": "' + wrapped + '",',
            }
            self.assertEqual(summary.classify(row), "encrypted_identity_wrapped_key")
            self.assertEqual(
                summary.classify({**row, "Match": '"wrapped_key": "' + wrapped + '"'}),
                "encrypted_identity_wrapped_key",
            )
            self.assertEqual(
                summary.classify({**row, "Match": wrapped}),
                "encrypted_identity_wrapped_key",
            )
            for change in (
                {"File": "data/other.json"},
                {"RuleID": "another-rule"},
                {"Secret": wrapped[:-1]},
                {"Match": '"ciphertext": "' + wrapped + '",'},
            ):
                self.assertEqual(summary.classify({**row, **change}), "unreviewed")

    def test_public_rsa_encryption_key_pem_material(self):
        for value in (
            base64.b64encode(b"x" * 48).decode("ascii"),
            base64.b64encode(b"y" * 39).decode("ascii"),
        ):
            row = {
                "RuleID": "generic-api-key",
                "File": summary.PUBLIC_ENCRYPTION_KEY_FILE,
                "Secret": value,
                "Match": value,
            }
            self.assertEqual(summary.classify(row), "public_rsa_encryption_key_material")
            for change in (
                {"File": "privacy/player_identity_private.pem"},
                {"RuleID": "another-rule"},
                {"Secret": "not-base64"},
                {"Match": "different material"},
            ):
                self.assertEqual(summary.classify({**row, **change}), "unreviewed")

    def test_unknown_still_fails_and_is_not_printed(self):
        unknown = "synthetic_test_unknown_123456789"
        rows = [{"RuleID": "generic-api-key", "File": "private-name.js", "Secret": unknown, "Match": 'key="' + unknown + '"'}]
        with tempfile.TemporaryDirectory() as tmp:
            report = Path(tmp) / "report.json"
            report.write_text(json.dumps(rows), encoding="utf-8")
            out = io.StringIO()
            with redirect_stdout(out):
                self.assertEqual(summary.main(report), 1)
            self.assertNotIn(unknown, out.getvalue())
            self.assertNotIn("private-name.js", out.getvalue())
            self.assertIn("UNREVIEWED_DISTINCT_VALUES=1", out.getvalue())
            self.assertIn("UNREVIEWED_SHAPE web_code_other=1", out.getvalue())
