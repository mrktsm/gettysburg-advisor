"""Offline checks for local domain collections."""
import json
import tempfile
import unittest
from pathlib import Path

from scripts.embed_knowledge import DOMAINS as EMBED_DOMAINS, passages
from scripts.index_knowledge import (
    DOMAINS,
    clear_program_parents_cache,
    expand_hits,
    index_passages,
    open_collection,
    search,
    search_all,
)

PROGRAM_IDS = [
    "program:cs-web:ba:requirements",
    "program:cs-web:bs:requirements",
    "program:cs-web:minor:requirements",
]
BASIS = (
    "User confirmed on 2026-10-20 that CS major and minor requirements "
    "apply regardless of entry year; not explicitly stated on source page."
)


def fake_embed(*, texts, model, task_type, inference_mode):
    fake_embed.calls.append(task_type)
    return {"embeddings": [[0.1, 0.2] for _ in texts]}


def write_jsonl(path, records):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "".join(json.dumps(record) + "\n" for record in records),
        encoding="utf-8",
    )


def write_knowledge(root):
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
            "text": f"requirements for {passage_id}",
            "metadata": {
                "document_type": "program_requirement",
                "title": passage_id,
                "applicability_basis": BASIS,
                "skipped": None,
            },
        } for passage_id in PROGRAM_IDS],
    )


class FakeCollection:
    def __init__(self):
        self.rows = {}
        self.deleted = []
        self.query_result = None

    def upsert(self, ids, documents, embeddings, metadatas):
        for item_id, document, embedding, metadata in zip(
            ids, documents, embeddings, metadatas,
        ):
            self.rows[item_id] = {
                "document": document,
                "embedding": embedding,
                "metadata": metadata,
            }

    def get(self, include=None):
        return {"ids": list(self.rows)}

    def delete(self, ids):
        self.deleted.extend(ids)
        for item_id in ids:
            self.rows.pop(item_id, None)

    def query(self, query_embeddings, n_results, include):
        return self.query_result


class FakeClient:
    def __init__(self):
        self.kwargs = None
        self.collection = FakeCollection()

    def get_or_create_collection(self, **kwargs):
        self.kwargs = kwargs
        return self.collection


class IndexKnowledgeTests(unittest.TestCase):
    def setUp(self):
        fake_embed.calls = []
        clear_program_parents_cache()

    def test_collection_uses_domain_name_and_cosine(self):
        seen = {}
        client = FakeClient()

        def factory(folder):
            seen["path"] = folder
            return client

        opened = open_collection(
            Path("/tmp/knowledge/vector-database/programs/chroma"),
            client_factory=factory,
            domain="programs",
        )
        self.assertIs(opened, client.collection)
        self.assertEqual(
            seen["path"], Path("/tmp/knowledge/vector-database/programs/chroma"),
        )
        self.assertEqual(client.kwargs["name"], "programs")
        self.assertEqual(client.kwargs["metadata"], {"hnsw:space": "cosine"})
        with self.assertRaises(RuntimeError):
            client.kwargs["embedding_function"](["a question"])

    def test_each_domain_opens_its_path_and_collection(self):
        for domain, config in DOMAINS.items():
            with self.subTest(domain=domain):
                seen = {}
                client = FakeClient()

                def factory(folder, seen=seen):
                    seen["path"] = folder
                    return client

                open_collection(client_factory=factory, domain=domain)
                self.assertTrue(
                    str(seen["path"]).endswith(config["chroma"]),
                    seen["path"],
                )
                self.assertEqual(client.kwargs["name"], config["collection"])

    def test_only_program_passages_are_indexed(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_knowledge(root)
            collection = FakeCollection()
            indexed, source, _dump = index_passages(
                passages(root), fake_embed, collection, knowledge=root,
            )
            self.assertEqual(indexed, PROGRAM_IDS)
            self.assertEqual(source, "nomic")
            self.assertEqual(list(collection.rows), PROGRAM_IDS)
            self.assertEqual(fake_embed.calls, ["search_document"])
            stored = collection.rows[PROGRAM_IDS[0]]
            self.assertEqual(stored["embedding"], [0.1, 0.2])
            self.assertEqual(stored["metadata"]["applicability_basis"], BASIS)
            self.assertNotIn("skipped", stored["metadata"])

    def test_reuses_complete_embedding_dump(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_knowledge(root)
            write_jsonl(
                root / EMBED_DOMAINS["programs"]["embeddings"],
                [
                    {"id": passage_id, "embedding": [float(i), 0.9]}
                    for i, passage_id in enumerate(PROGRAM_IDS)
                ],
            )
            collection = FakeCollection()
            indexed, source, dump = index_passages(
                passages(root), fake_embed, collection, knowledge=root,
            )
            self.assertEqual(indexed, PROGRAM_IDS)
            self.assertEqual(source, "dump")
            self.assertEqual(dump, root / EMBED_DOMAINS["programs"]["embeddings"])
            self.assertEqual(fake_embed.calls, [])
            self.assertEqual(
                collection.rows[PROGRAM_IDS[0]]["embedding"], [0.0, 0.9],
            )

    def test_incomplete_dump_fails_clearly(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_knowledge(root)
            write_jsonl(
                root / EMBED_DOMAINS["programs"]["embeddings"],
                [{"id": PROGRAM_IDS[0], "embedding": [9.0, 9.0]}],
            )
            with self.assertRaisesRegex(ValueError, "re-run embed_knowledge"):
                index_passages(
                    passages(root), fake_embed, FakeCollection(), knowledge=root,
                )
            self.assertEqual(fake_embed.calls, [])

    def test_each_domain_indexes_only_its_passages(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_knowledge(root)
            expected = {
                "programs": PROGRAM_IDS,
                "courses": ["course:cs-216"],
                "general-curriculum": ["curriculum:checksheet:1", "curriculum:degree:1", "advising:sample"],
            }
            for domain, ids in expected.items():
                with self.subTest(domain=domain):
                    collection = FakeCollection()
                    indexed, source, _dump = index_passages(
                        passages(root, domain=domain),
                        fake_embed,
                        collection,
                        domain=domain,
                        knowledge=root,
                    )
                    self.assertEqual(indexed, ids)
                    self.assertEqual(source, "nomic")
                    self.assertEqual(list(collection.rows), ids)

    def test_old_program_ids_are_removed(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_knowledge(root)
            collection = FakeCollection()
            collection.rows["program:cs-web:old"] = {
                "document": "old requirements",
                "embedding": [0.0, 0.0],
                "metadata": {},
            }
            index_passages(
                passages(root), fake_embed, collection, knowledge=root,
            )
            self.assertEqual(collection.deleted, ["program:cs-web:old"])
            self.assertEqual(list(collection.rows), PROGRAM_IDS)

    def test_search_uses_query_task_and_keeps_basis(self):
        collection = FakeCollection()
        collection.rows["program:cs-web:minor:requirements"] = {}
        collection.query_result = {
            "ids": [["program:cs-web:minor:requirements"]],
            "documents": [["CS 440 does not count toward the minor."]],
            "metadatas": [[{
                "title": "Computer Science minor",
                "applicability_basis": BASIS,
            }]],
            "distances": [[0.2]],
        }
        hits = search(
            "What does the CS minor leave out?", fake_embed, collection,
        )
        self.assertEqual(fake_embed.calls, ["search_query"])
        self.assertEqual(hits[0]["id"], "program:cs-web:minor:requirements")
        self.assertEqual(hits[0]["metadata"]["applicability_basis"], BASIS)
        self.assertEqual(hits[0]["distance"], 0.2)

    def test_search_reuses_supplied_query_embedding(self):
        collection = FakeCollection()
        collection.rows["program:cs-web:minor:requirements"] = {}
        collection.query_result = {
            "ids": [["program:cs-web:minor:requirements"]],
            "documents": [["CS 440 does not count toward the minor."]],
            "metadatas": [[{}]],
            "distances": [[0.2]],
        }
        hits = search(
            collection=collection,
            query_embedding=[0.5, 0.5],
            embed_text=fake_embed,
        )
        self.assertEqual(fake_embed.calls, [])
        self.assertEqual(hits[0]["id"], "program:cs-web:minor:requirements")

    def test_search_all_embeds_once_and_tags_domain(self):
        programs = FakeCollection()
        programs.rows["program:a"] = {}
        programs.query_result = {
            "ids": [["program:a"]],
            "documents": [["program text"]],
            "metadatas": [[{}]],
            "distances": [[0.3]],
        }
        courses = FakeCollection()
        courses.rows["course:b"] = {}
        courses.query_result = {
            "ids": [["course:b"]],
            "documents": [["course text"]],
            "metadatas": [[{}]],
            "distances": [[0.1]],
        }
        hits = search_all(
            "a question",
            embed_text=fake_embed,
            collections={"programs": programs, "courses": courses},
        )
        self.assertEqual(fake_embed.calls, ["search_query"])
        self.assertEqual([hit["id"] for hit in hits], ["course:b", "program:a"])
        self.assertEqual(hits[0]["domain"], "courses")

    def test_expand_dedupes_parents_and_leaves_courses(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_jsonl(
                root / "passages/programs/programs-parents.jsonl",
                [{
                    "id": "parent:math-minor",
                    "text": "Full mathematics minor section with all rules.",
                    "metadata": {"title": "Mathematics Minor", "document_type": "program_requirement"},
                }],
            )
            hits = [
                {
                    "id": "parent:math-minor:chunk:1",
                    "text": "child one",
                    "distance": 0.1,
                    "domain": "programs",
                    "metadata": {"parent_id": "parent:math-minor", "title": "chunk"},
                },
                {
                    "id": "parent:math-minor:chunk:2",
                    "text": "child two",
                    "distance": 0.2,
                    "domain": "programs",
                    "metadata": {"parent_id": "parent:math-minor"},
                },
                {
                    "id": "course:cs-216",
                    "text": "trees and graphs",
                    "distance": 0.15,
                    "domain": "courses",
                    "metadata": {"title": "Data Structures"},
                },
            ]
            expanded = expand_hits(hits, knowledge=root)
            self.assertEqual(len(expanded), 2)
            self.assertEqual(expanded[0]["id"], "parent:math-minor")
            self.assertEqual(
                expanded[0]["text"],
                "Full mathematics minor section with all rules.",
            )
            self.assertTrue(expanded[0]["expanded_from_parent"])
            self.assertEqual(expanded[1]["id"], "course:cs-216")
            self.assertEqual(expanded[1]["text"], "trees and graphs")
            self.assertFalse(expanded[1]["expanded_from_parent"])

    def test_expand_keeps_child_when_parent_missing(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            hits = [{
                "id": "parent:gone:chunk:1",
                "text": "child only",
                "distance": 0.1,
                "domain": "programs",
                "metadata": {"parent_id": "parent:gone"},
            }]
            expanded = expand_hits(hits, knowledge=root)
            self.assertEqual(len(expanded), 1)
            self.assertEqual(expanded[0]["text"], "child only")
            self.assertFalse(expanded[0]["expanded_from_parent"])

    def test_unknown_domain_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "Unknown domain"):
            open_collection(domain="alumni")


if __name__ == "__main__":
    unittest.main()
