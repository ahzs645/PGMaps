"""The current-law reader's own logic, offline."""
import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('current_law_source', Path(__file__).with_name('current_law_source.py'))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class RepealedPartsTest(unittest.TestCase):
    def test_names_each_repealed_part(self):
        blocks = [
            {'ref': '(1)', 'text': 'A repealed form is not used.'},
            {'ref': '(2)(a)', 'text': 'Repealed. [B.C. Reg. 1/2027, s. 2.]'},
            {'ref': '(3) and (3.1)', 'text': '[Repealed 2027-1-2.]'},
            {'ref': '(4)-(6)', 'text': 'Repealed. [B.C. Reg. 1/2027, s. 3.]'},
        ]
        self.assertEqual(mod.repealed_parts({'blocks': blocks}), {'(2)(a)', '(3)', '(3.1)', '(4)', '(5)', '(6)'})


if __name__ == '__main__':
    unittest.main()
