"""Offline checks for which passages are embedded, and which Nomic task type."""
import json
import tempfile
import unittest
from pathlib import Path

from scripts.embed_knowledge import embed_passages, embed_query, passages


def fake_embed(*, texts, model, task_type, inference_mode):
    fake_embed.calls.append(task_type)
    return {"embeddings": [[0.1, 0.2] for _ in texts]}


def write_jsonl(path, records):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "".join(json.dumps(record) + "\n" for record in records),
        encoding="utf-8",
    )


class EmbedKnowledgeTests(unittest.TestCase):
    def setUp(self):
        fake_embed.calls = []

    def _fixture_tree(self, root):
        write_jsonl(
            root / "passages/courses/courses.jsonl",
            [{
                "id": "course:cs-216",
                "text": "trees and graphs",
                "metadata": {"document_type": "course_description"},
            }],
        )
        write_jsonl(
            root / "passages/general-curriculum/checksheet.jsonl",
            [{
                "id": "curriculum:checksheet:1",
                "text": "First-year writing",
                "metadata": {"document_type": "graduation_requirement"},
            }],
        )
        write_jsonl(
            root / "passages/general-curriculum/degree-requirements.jsonl",
            [{"id": "curriculum:degree:1", "text": "32 course units",
              "metadata": {"document_type": "graduation_requirement"}}],
        )
        write_jsonl(
            root / "passages/general-curriculum/advising.jsonl",
            [{"id": "advising:sample", "text": "AP score policy",
              "metadata": {"document_type": "exam_equivalency"}}],
        )
        write_jsonl(
            root / "passages/programs/programs-parents.jsonl",
            [{
                "id": "parent:should-not-index",
                "text": "parent section",
                "metadata": {"document_type": "program_requirement"},
            }],
        )
        write_jsonl(
            root / "passages/programs/programs.jsonl",
            [{
                "id": passage_id,
                "text": "requirements",
                "metadata": {"document_type": "program_requirement"},
            } for passage_id in (
                "program:cs-web:ba:requirements",
                "program:cs-web:bs:requirements",
                "program:cs-web:minor:requirements",
            )],
        )

    def test_only_program_passages_are_embedded(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            self._fixture_tree(root)
            self.assertEqual(
                [record["id"] for record in passages(root)],
                [
                    "program:cs-web:ba:requirements",
                    "program:cs-web:bs:requirements",
                    "program:cs-web:minor:requirements",
                ],
            )

    def test_each_domain_loads_only_its_passages(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            self._fixture_tree(root)
            self.assertEqual(
                [record["id"] for record in passages(root, domain="programs")],
                [
                    "program:cs-web:ba:requirements",
                    "program:cs-web:bs:requirements",
                    "program:cs-web:minor:requirements",
                ],
            )
            self.assertEqual(
                [record["id"] for record in passages(root, domain="courses")],
                ["course:cs-216"],
            )
            self.assertEqual(
                [
                    record["id"]
                    for record in passages(root, domain="general-curriculum")
                ],
                ["curriculum:checksheet:1", "curriculum:degree:1", "advising:sample"],
            )

    def test_unknown_domain_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            with self.assertRaisesRegex(ValueError, "Unknown domain"):
                passages(Path(folder), domain="alumni")

    def test_general_curriculum_requires_both_sources(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_jsonl(
                root / "passages/general-curriculum/checksheet.jsonl",
                [{"id": "checksheet:1", "text": "First-year writing"}],
            )
            with self.assertRaisesRegex(ValueError, "degree-requirements.jsonl"):
                passages(root, domain="general-curriculum")

    def test_passages_and_questions_use_different_task_types(self):
        embedded = embed_passages(
            [{"id": "program:cs-web:ba:requirements", "text": "Eleven courses"}],
            fake_embed,
        )
        query = embed_query("What do I need for a CS minor?", fake_embed)
        self.assertEqual(fake_embed.calls, ["search_document", "search_query"])
        self.assertEqual(embedded[0]["id"], "program:cs-web:ba:requirements")
        self.assertEqual(query, [0.1, 0.2])


if __name__ == "__main__":
    unittest.main()
