import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

modpath = Path(__file__).with_name("import_bclaws.py")
spec = importlib.util.spec_from_file_location("import_bclaws", modpath)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class IndexerTest(unittest.TestCase):
    def test_extract_number_title_hierarchy_and_fingerprint(self):
        xml = b"""<?xml version='1.0'?>
        <act:act xmlns:act='http://www.gov.bc.ca/2013/legislation/act'
                 xmlns:bcl='http://www.gov.bc.ca/2013/bclegislation'>
          <act:content><bcl:part><bcl:num>4</bcl:num><bcl:text>Planning</bcl:text>
            <bcl:section><bcl:marginalnote>Maximum cutblock size</bcl:marginalnote>
            <bcl:num>64</bcl:num><bcl:text>Example only</bcl:text></bcl:section>
            <bcl:section><bcl:marginalnote>Adjacent cutblocks</bcl:marginalnote>
            <bcl:num>65</bcl:num><bcl:text>Example only</bcl:text></bcl:section>
          </bcl:part></act:content></act:act>"""
        sections=mod.index_xml(xml,"bc.fppr")
        self.assertEqual([s["number"] for s in sections],["64","65"])
        self.assertEqual(sections[0]["title"],"Maximum cutblock size")
        self.assertEqual(sections[0]["hierarchy"][0]["number"],"4")
        self.assertEqual(len(sections[0]["canonicalTextSha256"]),64)
    def test_underlined_comparison_signs_read_as_inclusive(self):
        xml = """<?xml version='1.0' encoding='utf-8'?>
        <act:act xmlns:act='http://www.gov.bc.ca/2013/legislation/act'
                 xmlns:bcl='http://www.gov.bc.ca/2013/bclegislation'
                 xmlns:in='http://www.qp.gov.bc.ca/2013/inline'>
          <act:content><bcl:section><bcl:num>52</bcl:num>
            <bcl:text>S1 stream <in:u>&gt;</in:u>20, S4 stream <u> &lt; </u>10, plain &gt; 5, 2 ≥ 1</bcl:text>
          </bcl:section></act:content></act:act>""".encode("utf-8")
        text = mod.index_xml(xml, "bc.fppr")[0]["blocks"][0]["text"]
        self.assertEqual(text, "S1 stream \u226520, S4 stream \u226410, plain > 5, 2 \u2265 1")
    def test_archive_form_wrappers_remain_text_in_the_schedule(self):
        xml = b"""<root>
          <section><num>44</num><text>Example rule.</text></section>
          <schedule><scheduletitle>Schedule B</scheduletitle>
            <section><num>1</num><text>Numbered schedule rule.</text></section>
          </schedule>
          <schedule><scheduletitle>Schedule D</scheduletitle>
            <form><formtitle>Form 1</formtitle><section><lefttext>First field</lefttext></section></form>
            <form><formtitle>Form 2</formtitle><section><paragraph><num>a</num>
              <text>Second field</text>
            </paragraph></section></form>
          </schedule>
        </root>"""
        rows = mod.index_xml(xml, "bc.water-regulation")
        self.assertEqual([row["number"] for row in rows], ["44", "Schedule B.1", "Schedule D"])
        self.assertEqual([b["text"] for b in rows[2]["blocks"]], ["First field", "Second field"])

    def test_duplicate_numbered_schedule_sections_still_fail_closed(self):
        xml = b"""<root><schedule><scheduletitle>Schedule B</scheduletitle>
          <section><num>1</num></section><section><num>1</num></section>
        </schedule></root>"""
        with self.assertRaisesRegex(ValueError, "Repeated section number Schedule B.1"):
            mod.index_xml(xml, "bc.water-regulation")

    def test_empty_or_duplicated_fails_closed(self):
        with self.assertRaises(ValueError):
            mod.index_xml(b"<root/>","bc.frpa")
        xml=b"<root><section><num>5</num></section><section><num>5</num></section></root>"
        with self.assertRaisesRegex(ValueError,"Repeated section"):
            mod.index_xml(xml,"bc.frpa")
if __name__ == "__main__":
    unittest.main()
