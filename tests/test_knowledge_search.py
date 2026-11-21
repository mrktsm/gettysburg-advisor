"""The search_knowledge service and its tool dispatch."""
import unittest

from server.llm.tools import execute_tool
from server.services.knowledge_search import search_knowledge


class FakeCollection:
    def __init__(self, ids, query_result):
        self._ids = ids
        self.query_result = query_result
        self.query_embeddings = None

    def get(self, include=None):
        return {"ids": list(self._ids)}

    def query(self, query_embeddings, n_results, include):
        self.query_embeddings = query_embeddings
        return self.query_result


def fake_embed(*, texts, model, task_type, inference_mode):
    fake_embed.calls.append(task_type)
    return {"embeddings": [[0.1, 0.2] for _ in texts]}


class KnowledgeSearchTests(unittest.TestCase):
    def setUp(self):
        fake_embed.calls = []

    def test_embeds_once_and_merges_by_distance(self):
        programs = FakeCollection(
            ["program:cs:bs"],
            {
                "ids": [["program:cs:bs"]],
                "documents": [["Fifteen courses are required for the BS."]],
                "metadatas": [[{
                    "title": "Computer Science BS",
                    "degree": "BS",
                    "program_type": "major",
                    "document_type": "program_requirement",
                }]],
                "distances": [[0.4]],
            },
        )
        courses = FakeCollection(
            ["course:cs-216"],
            {
                "ids": [["course:cs-216"]],
                "documents": [["Trees, graphs, and asymptotic analysis."]],
                "metadatas": [[{
                    "title": "Data Structures",
                    "document_type": "course_description",
                }]],
                "distances": [[0.1]],
            },
        )
        checksheet = FakeCollection(
            ["curriculum:checksheet:1"],
            {
                "ids": [["curriculum:checksheet:1"]],
                "documents": [["First-year writing requirement."]],
                "metadatas": [[{
                    "title": "Curriculum Checksheet",
                    "document_type": "graduation_requirement",
                }]],
                "distances": [[0.2]],
            },
        )
        result = search_knowledge(
            "What is data structures?",
            embed_text=fake_embed,
            collections={
                "programs": programs,
                "courses": courses,
                "general-curriculum": checksheet,
            },
        )
        self.assertEqual(fake_embed.calls, ["search_query"])
        self.assertEqual(programs.query_embeddings, [[0.1, 0.2]])
        self.assertEqual(courses.query_embeddings, [[0.1, 0.2]])
        self.assertEqual(checksheet.query_embeddings, [[0.1, 0.2]])
        self.assertEqual(result["status"], "ok")
        self.assertEqual(
            [match["domain"] for match in result["matches"]],
            ["courses", "general-curriculum", "programs"],
        )
        self.assertEqual(result["matches"][0]["text"], "Trees, graphs, and asymptotic analysis.")
        self.assertEqual(result["matches"][0]["distance"], 0.1)
        self.assertEqual(result["matches"][2]["degree"], "BS")

    def test_carries_the_source_url_for_citing_and_none_when_there_is_no_scraped_page(self):
        programs = FakeCollection(
            ["program:cs:bs"],
            {
                "ids": [["program:cs:bs"]],
                "documents": [["Fifteen courses are required for the BS."]],
                "metadatas": [[{
                    "title": "Computer Science BS",
                    "source_url": "https://www.gettysburg.edu/academics/all-programs/computer-science",
                }]],
                "distances": [[0.1]],
            },
        )
        # "courses" is sourced from the SQLite catalog, not a scraped page -- no source_url at all.
        courses = FakeCollection(
            ["course:cs-216"],
            {
                "ids": [["course:cs-216"]],
                "documents": [["Trees, graphs, and asymptotic analysis."]],
                "metadatas": [[{"title": "Data Structures"}]],
                "distances": [[0.2]],
            },
        )
        result = search_knowledge(
            "What does the CS BS need?",
            embed_text=fake_embed,
            collections={"programs": programs, "courses": courses},
        )
        by_domain = {match["domain"]: match for match in result["matches"]}
        self.assertEqual(
            by_domain["programs"]["source_url"],
            "https://www.gettysburg.edu/academics/all-programs/computer-science",
        )
        self.assertIsNone(by_domain["courses"]["source_url"])

    def test_dedupes_and_caps_results(self):
        # Same id from two domains should appear once (best distance wins order)
        programs = FakeCollection(
            ["course:cs-216"],
            {
                "ids": [["course:cs-216"]],
                "documents": [["from programs"]],
                "metadatas": [[{}]],
                "distances": [[0.09]],
            },
        )
        courses = FakeCollection(
            ["course:cs-216", "a", "b", "c", "d", "e", "f"],
            {
                "ids": [["course:cs-216", "a", "b", "c", "d", "e"]],
                "documents": [["from courses", "a", "b", "c", "d", "e"]],
                "metadatas": [[{}, {}, {}, {}, {}, {}]],
                "distances": [[0.01, 0.02, 0.03, 0.04, 0.05, 0.06]],
            },
        )
        result = search_knowledge(
            "data structures",
            embed_text=fake_embed,
            collections={"programs": programs, "courses": courses},
            n_per_domain=6,
            max_results=4,
        )
        ids_via_text = [m["text"] for m in result["matches"]]
        self.assertEqual(len(result["matches"]), 4)
        self.assertEqual(ids_via_text[0], "from courses")
        self.assertNotIn("from programs", ids_via_text)

    def test_no_stored_passages_is_no_matches(self):
        empty = FakeCollection([], None)

        def query(self, query_embeddings, n_results, include):
            raise AssertionError("empty collection should not query")

        empty.query = query.__get__(empty, FakeCollection)
        result = search_knowledge(
            "What do I need for the BS?",
            embed_text=fake_embed,
            collections={
                "programs": empty,
                "courses": empty,
                "general-curriculum": empty,
            },
        )
        self.assertEqual(result, {"status": "no_matches", "matches": []})

    def test_tool_dispatch_rejects_blank_query(self):
        result = execute_tool("search_knowledge", {"query": "  "}, db_path="unused")
        self.assertEqual(result["status"], "invalid_arguments")


if __name__ == "__main__":
    unittest.main()
