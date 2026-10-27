"""Offline regression checks for curriculum extraction and overlapping windows."""
import hashlib
import json
import unittest
import subprocess
import sys

from scripts.prepare_all_programs_site_knowledge import (
    ROOT, discover_programs, extract_document, prepare, sliding_windows,
)
from scripts.program_chunking import section_windows, section_spans, word_slice


def page(body):
    return ("<nav>Navigation noise</nav><button aria-controls='curriculum'>Curriculum</button>"
            "<div id='curriculum'>" + body + "</div><footer>Footer noise</footer>")


class ProgramSiteTests(unittest.TestCase):
    def test_section_windows_respect_lines_and_keep_every_word(self):
        text = 'Heading\n' + '\n'.join(' '.join(f'{row}-{i}' for i in range(7)) for row in range(12))
        windows = section_windows(text, 25, 5)
        self.assertEqual(windows[0][1], 22)  # Last whole line within the first 25 words.
        recovered = []
        for i, (start, end, body) in enumerate(windows):
            self.assertEqual(body.split(), text.split()[start:end])
            self.assertLessEqual(end - start, 25)
            if i:
                self.assertEqual(windows[i - 1][1] - start, 5)
            recovered.extend(body.split() if not i else body.split()[5:])
        self.assertEqual(recovered, text.split())
        self.assertEqual(section_windows('Short\nsection.', 25, 5), [(0, 2, 'Short\nsection.')])
        # A long line needs word splitting; high overlap must still make progress.
        self.assertEqual(section_windows('a b c d e', 3, 2)[-1][:2], (2, 5))
        self.assertEqual(section_windows('', 25, 5), [])
        for size, overlap in [(0, 0), (5, 5), (5, -1)]:
            with self.assertRaises(ValueError):
                section_windows(text, size, overlap)

    def test_bad_section_boundaries_fail_instead_of_losing_text(self):
        text = 'a b c d'
        for labels in [[], [(1, 4, 'Gap')], [(0, 2, 'A'), (1, 4, 'Overlap')],
                       [(0, 3, 'Incomplete')], [(0, 4, '')]]:
            with self.assertRaises(ValueError):
                section_spans(text, labels)
        self.assertEqual(word_slice('a\nb c\nd', 1, 3), 'b c')

    def test_windows_cover_every_word_with_exact_overlap(self):
        text = " ".join(str(i) for i in range(721))
        windows = sliding_windows(text, 250, 40)
        reconstructed = []
        for index, (start, end, body) in enumerate(windows):
            words = body.split()
            self.assertLessEqual(len(words), 250)
            self.assertEqual(words, text.split()[start:end])
            if index:
                self.assertEqual(windows[index - 1][1] - start, 40)
                self.assertEqual(windows[index - 1][2].split()[-40:], words[:40])
            reconstructed.extend(words if index == 0 else words[40:])
        self.assertEqual(reconstructed, text.split())
        self.assertEqual(sliding_windows("", 250, 40), [])
        self.assertEqual(len(sliding_windows("one two", 2, 0)), 1)
        for size, overlap in [(0, 0), (10, 10), (10, -1), (-1, 0)]:
            with self.assertRaises(ValueError):
                sliding_windows(text, size, overlap)

    def test_extracts_only_curriculum_content_in_document_order(self):
        html = page("<div class='gbc-wysiwyg-text-block'><p>Shared rules.</p></div>"
                    "<div class='gbc-accordion'><div class='gbc-accordion__item'>"
                    "<button class='gbc-accordion__toggle'>Major for Class of 2029</button>"
                    "<div class='gbc-accordion__content'><p>Twelve courses.</p>"
                    "<ul><li>A grade of C is required.</li></ul></div>"
                    "<button class='gbc-accordion__top'>Back to Top</button></div></div>"
                    "<div class='course-list'>Unrelated course description</div>")
        text, labels = extract_document(html)
        self.assertEqual(text, "Shared rules.\n\nMajor for Class of 2029\nTwelve courses.\nA grade of C is required.")
        self.assertEqual(labels[-1][2], "Major for Class of 2029")
        self.assertEqual(labels[-1][1], len(text.split()))
        for noise in ["Navigation", "Footer", "Back to Top", "Unrelated"]:
            self.assertNotIn(noise, text)
        with self.assertRaises(ValueError):
            extract_document("<p>Curriculum</p>")
        with self.assertRaises(ValueError):
            extract_document(page("<div>Unsupported new layout</div>"))

    def test_program_discovery_ignores_non_program_links(self):
        programs = discover_programs("<h3><a href='/academics/all-programs/data-science'>Data Science</a></h3>"
                                     "<h3><a href='/news'>News</a></h3>"
                                     "<h3><a href='/academics/all-programs/data-science/curriculum'>Curriculum</a></h3>")
        self.assertEqual([p['name'] for p in programs], ['Data Science'])

    def test_saved_site_coverage_and_provenance(self):
        records, report, parents = prepare()
        self.assertEqual(report['programs_listed'], 56)
        self.assertEqual(report['programs_failed'], 0)
        self.assertEqual(len(report['coverage']), 56)
        self.assertEqual(report['programs_processed'], 54)
        self.assertEqual(report['programs_with_guidance_only'], 1)
        self.assertEqual(report['programs_without_published_requirements'], 1)
        self.assertEqual(len(report['supplemental_pages']), 7)
        self.assertEqual(report['supplemental_pages_failed'], 0)
        self.assertTrue(report['review_findings'])
        self.assertEqual(len({r['id'] for r in records}), len(records))
        self.assertLess(report['unique_curriculum_documents'], 56)  # Redirected shared curricula deduplicated.
        body = ' '.join(r['text'] for r in records)
        for heading in ['Data Science Minor', 'Greek Minor', 'Latin Minor', 'Neuroscience Minor',
                        'Engineering Dual-Degree', 'Mathematical Economics Major, BS',
                        'English Major Effective with the Class of 2029']:
            self.assertIn(heading, body)
        self.assertIn('Approved Statistics Courses', body)
        self.assertIn('Approved Elective Courses', body)
        self.assertTrue(any('source_conflict_note' in item['metadata'] for item in records))
        self.assertEqual(report['chunking']['strategy'], 'section')
        parent_map = {parent['id']: parent for parent in parents}
        self.assertEqual(report['total_parent_sections'], len(parents))
        grouped = {}
        for item in records:
            metadata = item['metadata']
            self.assertEqual(metadata['content_hash'], hashlib.sha256(item['text'].encode()).hexdigest())
            self.assertEqual(metadata['applicability_status'], 'needs_review')
            self.assertNotIn('entry_year_from', metadata)
            self.assertEqual(metadata['entry_cohort_scope'], 'unspecified')
            words = item['text'].split('\n\n', 1)[1].split()
            self.assertEqual(len(words), metadata['word_end'] - metadata['word_start'])
            self.assertLessEqual(len(words), 250)
            parent = parent_map[metadata['parent_id']]
            self.assertEqual(metadata['section'], parent['metadata']['section'])
            self.assertGreaterEqual(metadata['word_start'], parent['metadata']['word_start'])
            self.assertLessEqual(metadata['word_end'], parent['metadata']['word_end'])
            grouped.setdefault(metadata['parent_id'], []).append(item)
            for context_id in json.loads(metadata['related_context_ids']):
                self.assertEqual(parent_map[context_id]['metadata']['section_kind'], 'context')
                self.assertEqual(parent_map[context_id]['metadata']['source_url'], metadata['source_url'])
        for parent_id, chunks in grouped.items():
            recovered = []
            for i, item in enumerate(chunks):
                words = item['text'].split('\n\n', 1)[1].split()
                recovered.extend(words if i == 0 else words[40:])
                metadata = item['metadata']
                self.assertEqual(metadata['previous_chunk_id'], chunks[i-1]['id'] if i else '')
                self.assertEqual(metadata['next_chunk_id'], chunks[i+1]['id'] if i+1 < len(chunks) else '')
            self.assertEqual(recovered, parent_map[parent_id]['text'].split())
        cs = [r for r in records if r['metadata']['title'] == 'Computer Science']
        ba = [r for r in cs if r['metadata']['section'] == 'Computer Science Major, BA']
        self.assertEqual(len(ba), 1)  # A short, complete requirement section stays intact.
        self.assertNotIn('Fifteen courses', ba[0]['text'])
        self.assertNotIn('no S/U', ba[0]['text'])
        # Even later windows of long sections carry the original cohort heading.
        self.assertTrue(any('Class of 2029' in r['metadata']['section'] for r in records))
        sources = {}
        for item in parents:
            sources.setdefault(item['metadata']['source_reference'], []).append(item)
        for reference, sections in sources.items():
            source = json.loads((ROOT / reference).read_text(encoding='utf-8'))
            recovered = [word for section in sections for word in section['text'].split()]
            self.assertEqual(recovered, source['text'].split())

    def test_whole_document_baseline_and_distinct_configuration_ids(self):
        baseline, report, parents = prepare(strategy='window')
        self.assertEqual(len(baseline), 224)
        self.assertEqual(len(parents), 50)
        self.assertEqual(report['chunking']['strategy'], 'window')
        section, _, _ = prepare()
        larger, _, _ = prepare(window_words=350, overlap_words=60)
        self.assertTrue({r['id'] for r in baseline}.isdisjoint(r['id'] for r in section))
        self.assertTrue({r['id'] for r in section}.isdisjoint(r['id'] for r in larger))
        for parent in parents:
            chunks = [r for r in baseline if r['metadata']['parent_id'] == parent['id']]
            recovered = []
            for i, chunk in enumerate(chunks):
                words = chunk['text'].split('\n\n', 1)[1].split()
                recovered.extend(words if not i else words[40:])
            self.assertEqual(recovered, parent['text'].split())

    def test_cli_rejects_invalid_experiments_and_settings(self):
        script = str(ROOT / 'scripts/prepare_all_programs_site_knowledge.py')
        for args in [['--experiment', '../escape'], ['--window-words', '0'],
                     ['--window-words', '40', '--overlap-words', '40']]:
            result = subprocess.run([sys.executable, script, *args], capture_output=True, text=True)
            self.assertEqual(result.returncode, 2)
            self.assertIn('error:', result.stderr)


if __name__ == '__main__':
    unittest.main()
