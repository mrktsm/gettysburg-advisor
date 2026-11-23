"""Regression checks for source scope, table semantics, and repeatable ingestion."""
import json
from pathlib import Path
import unittest

from scripts.prepare_advising_knowledge import SOURCES, parse_page, passages, snapshot

ROOT = Path(__file__).resolve().parents[1]


class AdvisingKnowledgeTests(unittest.TestCase):
    def test_accordion_body_and_relative_links_exclude_navigation(self):
        blocks = parse_page('''<nav><p>Navigation</p></nav>
          <div class="field--name-body"><h2>Overview</h2><p>Read this.</p></div>
          <button class="gbc-accordion__toggle"><span>Registration</span></button>
          <div class="field--name-field-body"><p>Use <a href="/academics">academics</a>.</p></div>
          <footer><p>Footer</p></footer>''')
        text = str(blocks)
        self.assertIn('Registration', text)
        self.assertIn('https://www.gettysburg.edu/academics', text)
        self.assertNotIn('Navigation', text)
        self.assertNotIn('Footer', text)

    def test_malformed_table_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'table shape'):
            parse_page('<div class="field--name-body"><table><tr><td>Unlabeled</td></tr></table></div>')

    def test_ib_rows_include_higher_level_threshold_and_column_labels(self):
        source = json.loads((ROOT / 'knowledge/sources/advising/ib-transfer-credit-equivalency.json').read_text())
        rows = passages('ib-transfer-credit-equivalency', source)
        spanish = next(r for r in rows if 'Subject: Spanish B' in r['text'])
        self.assertIn('High Level (HL) with a score of 5 or above', spanish['text'])
        self.assertIn('Equivalent Course Code: SPAN 201-IB', spanish['text'])
        self.assertIn('Counts toward requirement, but does not fulfill', spanish['text'])
        self.assertEqual(sum('Subject:' in r['text'] for r in rows), 16)

    def test_ap_music_equivalencies_are_distinct_and_keep_approval_caveat(self):
        source = json.loads((ROOT / 'knowledge/sources/advising/ap-exam-equivalency.json').read_text())
        rows = passages('ap-exam-equivalency', source)
        music = [r for r in rows if 'AP Course Title: AP Music Theory' in r['text']]
        self.assertEqual(len(music), 2)
        self.assertNotEqual(music[0]['id'], music[1]['id'])
        for row in music:
            self.assertIn('department approval', row['text'])
            self.assertIn('score of four or five', row['text'])
        self.assertEqual(sum('AP Course Title:' in r['text'] for r in rows), 35)

    def test_every_guide_passage_carries_explicit_class_year(self):
        source = json.loads((ROOT / 'knowledge/sources/advising/first-year-advising-registration-guide.json').read_text())
        for row in passages('first-year-advising-registration-guide', source):
            self.assertEqual(row['metadata']['graduating_class'], 2030)
            self.assertIn('Source audience: Class of 2030', row['text'])

    def test_repeatable_unique_records_and_existing_degree_source_reused(self):
        all_rows = []
        for slug in SOURCES:
            source = json.loads((ROOT / f'knowledge/sources/advising/{slug}.json').read_text())
            rows = passages(slug, source)
            self.assertEqual(rows, passages(slug, source))
            all_rows.extend(rows)
        self.assertEqual(len(all_rows), len({r['id'] for r in all_rows}))
        self.assertEqual(len(all_rows), len({r['metadata']['content_hash'] for r in all_rows}))
        self.assertFalse(any('degree-requirements' in r['metadata']['source_url'] for r in all_rows))

    def test_duplicate_source_blocks_do_not_create_duplicate_records(self):
        source = snapshot('academic-advising', b'<div class="field--name-body"><h2>Advisors</h2><p>Contact your advisor.</p><p>Contact your advisor.</p></div>')
        rows = passages('academic-advising', source)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['text'].count('Contact your advisor.'), 1)


if __name__ == '__main__':
    unittest.main()
