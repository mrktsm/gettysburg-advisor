"""The search_program_requirements service and its tool dispatch."""
import unittest

from server.llm.tools import execute_tool
from server.services.program_requirements import search_program_requirements


class FakeCollection:
    def __init__(self, query_result):
        self.query_result = query_result

    def get(self, include=None):
        return {"ids": ["program:cs-web:bs:requirements"]}

    def query(self, query_embeddings, n_results, include):
        return self.query_result


def fake_embed(*, texts, model, task_type, inference_mode):
    return {"embeddings": [[0.1, 0.2] for _ in texts]}


class ProgramRequirementsTests(unittest.TestCase):
    def test_matches_carry_requirement_text_and_degree(self):
        collection = FakeCollection({
            "ids": [["program:cs-web:bs:requirements"]],
            "documents": [["Fifteen courses are required for the BS."]],
            "metadatas": [[{
                "title": "Computer Science BS", "degree": "BS", "program_type": "major",
                "program_id": "computer-science-bs",
            }]],
            "distances": [[0.1]],
        })
        result = search_program_requirements(
            "What do I need for the BS?", embed_text=fake_embed, collection=collection)
        self.assertEqual(result, {"status": "ok", "matches": [{
            "text": "Fifteen courses are required for the BS.",
            "title": "Computer Science BS", "degree": "BS", "program_type": "major",
            "id": "program:cs-web:bs:requirements", "program_id": "computer-science-bs",
        }]})

    def test_checksheet_match_has_no_program_id_not_a_crash_or_empty_string(self):
        # A Gettysburg Curriculum checksheet passage genuinely has no
        # program_id/program_type in its stored metadata -- confirm this
        # comes back as None, not an exception and not coerced to "".
        collection = FakeCollection({
            "ids": [["curriculum:entry-fall-2025:checksheet:2"]],
            "documents": [["Gettysburg Seminars: two courses, one per semester."]],
            "metadatas": [[{"title": "Curriculum Checksheet"}]],
            "distances": [[0.2]],
        })
        result = search_program_requirements(
            "What are the Gettysburg Seminars requirements?",
            embed_text=fake_embed, collection=collection)
        self.assertEqual(result["status"], "ok")
        match = result["matches"][0]
        self.assertEqual(match["id"], "curriculum:entry-fall-2025:checksheet:2")
        self.assertIsNone(match["program_id"])

    def test_no_stored_passages_is_no_matches(self):
        class EmptyCollection:
            def get(self, include=None):
                return {"ids": []}
        result = search_program_requirements(
            "What do I need for the BS?", embed_text=fake_embed, collection=EmptyCollection())
        self.assertEqual(result, {"status": "no_matches", "matches": []})

    def test_tool_dispatch_rejects_blank_query(self):
        result = execute_tool("search_program_requirements", {"query": "  "}, db_path="unused")
        self.assertEqual(result["status"], "invalid_arguments")


if __name__ == "__main__":
    unittest.main()
