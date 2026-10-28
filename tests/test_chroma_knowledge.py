"""Offline checks for the local program-requirements collection."""
import json
import tempfile
import unittest
from pathlib import Path

from scripts.chroma_knowledge import index_passages, open_collection, search
from scripts.embed_knowledge import passages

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


def write_knowledge(root):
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
            "text": f"requirements for {passage_id}",
            "metadata": {
                "document_type": "program_requirement",
                "title": passage_id,
                "applicability_basis": BASIS,
                "skipped": None,
            },
        }) + "\n" for passage_id in PROGRAM_IDS),
        encoding="utf-8",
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


class ChromaKnowledgeTests(unittest.TestCase):
    def setUp(self):
        fake_embed.calls = []

    def test_collection_uses_cs_programs_and_cosine(self):
        seen = {}
        client = FakeClient()

        def factory(folder):
            seen["path"] = folder
            return client

        opened = open_collection(
            Path("/tmp/knowledge/vector-database/programs/chroma"),
            client_factory=factory,
        )
        self.assertIs(opened, client.collection)
        self.assertEqual(
            seen["path"], Path("/tmp/knowledge/vector-database/programs/chroma"),
        )
        self.assertEqual(client.kwargs["name"], "cs-programs")
        self.assertEqual(client.kwargs["metadata"], {"hnsw:space": "cosine"})
        with self.assertRaises(RuntimeError):
            client.kwargs["embedding_function"](["a question"])

    def test_only_program_passages_are_indexed(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            write_knowledge(root)
            collection = FakeCollection()
            indexed = index_passages(passages(root), fake_embed, collection)
            self.assertEqual(indexed, PROGRAM_IDS)
            self.assertEqual(list(collection.rows), PROGRAM_IDS)
            self.assertEqual(fake_embed.calls, ["search_document"])
            stored = collection.rows[PROGRAM_IDS[0]]
            self.assertEqual(stored["embedding"], [0.1, 0.2])
            self.assertEqual(stored["metadata"]["applicability_basis"], BASIS)
            self.assertNotIn("skipped", stored["metadata"])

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
            index_passages(passages(root), fake_embed, collection)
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


if __name__ == "__main__":
    unittest.main()
