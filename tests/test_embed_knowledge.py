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
            (root / "samples.jsonl").write_text(
                json.dumps({
                    "id": "course:cs-216",
                    "text": "trees and graphs",
                    "metadata": {"document_type": "course_description"},
                }) + "\n",
                encoding="utf-8",
            )
            (root / "checksheet.jsonl").write_text(
                json.dumps({
                    "id": "curriculum:checksheet:1",
                    "text": "First-year writing",
                    "metadata": {"document_type": "graduation_requirement"},
                }) + "\n",
                encoding="utf-8",
            )
            programs = root / "programs"
            programs.mkdir()
            (programs / "computer-science.jsonl").write_text(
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

    def test_eligible_top_level_jsonl_is_combined_with_programs(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            programs = root / "programs"
            programs.mkdir()
            (programs / "computer-science.jsonl").write_text(
                json.dumps({
                    "id": "program:cs-web:ba:requirements",
                    "text": "requirements",
                    "metadata": {
                        "document_type": "program_requirement",
                        "source_id": "cs-major-minor-current",
                    },
                }) + "\n",
                encoding="utf-8",
            )
            # A real checksheet-shaped file: id, text, metadata.source_id, and
            # metadata.applicability_status == "verified" all present -- an
            # eligible top-level source, must be combined in.
            (root / "checksheet.jsonl").write_text(
                json.dumps({
                    "id": "curriculum:entry-fall-2025:checksheet:1",
                    "text": "First-Year Critical Skills",
                    "metadata": {
                        "document_type": "graduation_requirement",
                        "source_id": "curriculum-checksheet",
                        "applicability_status": "verified",
                    },
                }) + "\n",
                encoding="utf-8",
            )
            # A generated-artifact-shaped file: this script's own prior
            # output, no text/source_id -- excluded by the eligibility check,
            # not by filename.
            (root / "embeddings.jsonl").write_text(
                json.dumps({"id": "program:cs-web:ba:requirements", "embedding": [0.1, 0.2]}) + "\n",
                encoding="utf-8",
            )
            # A samples.jsonl-shaped file: id, text, and metadata.source_id
            # are all genuinely present (unlike embeddings.jsonl), but
            # applicability_status is "needs_review", never promoted to
            # "verified" like the two real v1 sources -- excluded by the
            # applicability_status condition, not by filename.
            (root / "samples.jsonl").write_text(
                json.dumps({
                    "id": "course:001907:CS-216:description",
                    "text": "CS 216: Data Structures and Algorithms",
                    "metadata": {
                        "document_type": "course_description",
                        "source_id": "sqlite-course-catalog",
                        "applicability_status": "needs_review",
                    },
                }) + "\n",
                encoding="utf-8",
            )
            ids = sorted(record["id"] for record in passages(root))
            self.assertEqual(ids, [
                "curriculum:entry-fall-2025:checksheet:1",
                "program:cs-web:ba:requirements",
            ])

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
