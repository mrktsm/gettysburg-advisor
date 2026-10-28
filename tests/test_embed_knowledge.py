"""Offline checks for which passages are embedded, and which Nomic task type."""
import json
import tempfile
import unittest
from pathlib import Path

from scripts.embed_knowledge import embed_passages, embed_query, passages


def fake_embed(*, texts, model, task_type, inference_mode):
    fake_embed.calls.append(task_type)
    return {"embeddings": [[0.1, 0.2] for _ in texts]}


class EmbedKnowledgeTests(unittest.TestCase):
    def setUp(self):
        fake_embed.calls = []

    def test_only_program_passages_are_embedded(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            courses = root / "passages/courses"
            curriculum = root / "passages/general-curriculum"
            programs = root / "passages/programs"
            courses.mkdir(parents=True)
            curriculum.mkdir(parents=True)
            programs.mkdir(parents=True)
            (courses / "courses.jsonl").write_text(
                json.dumps({
                    "id": "course:cs-216",
                    "text": "trees and graphs",
                    "metadata": {"document_type": "course_description"},
                }) + "\n",
                encoding="utf-8",
            )
            (curriculum / "checksheet.jsonl").write_text(
                json.dumps({
                    "id": "curriculum:checksheet:1",
                    "text": "First-year writing",
                    "metadata": {"document_type": "graduation_requirement"},
                }) + "\n",
                encoding="utf-8",
            )
            (programs / "programs-parents.jsonl").write_text(
                json.dumps({
                    "id": "parent:should-not-index",
                    "text": "parent section",
                    "metadata": {"document_type": "program_requirement"},
                }) + "\n",
                encoding="utf-8",
            )
            (programs / "programs.jsonl").write_text(
                "".join(json.dumps({
                    "id": passage_id,
                    "text": "requirements",
                    "metadata": {"document_type": "program_requirement"},
                }) + "\n" for passage_id in (
                    "program:cs-web:ba:requirements",
                    "program:cs-web:bs:requirements",
                    "program:cs-web:minor:requirements",
                )),
                encoding="utf-8",
            )
            self.assertEqual(
                [record["id"] for record in passages(root)],
                [
                    "program:cs-web:ba:requirements",
                    "program:cs-web:bs:requirements",
                    "program:cs-web:minor:requirements",
                ],
            )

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
