"""HTTP integration checks with an isolated SQLite fixture."""
from fastapi.testclient import TestClient
from server.app import create_app
import unittest
from test_course_lookup import CourseDatabaseFixture

class ApiTests(CourseDatabaseFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.client = TestClient(create_app(self.db))
        self.addCleanup(self.client.close)

    def test_http_contract(self):
        response = self.client.get("/courses", params={"code": "CS 1", "term": "fall"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["matches"][0]["sections"]), 2)
        
        for term, status, http in [("empty", "no_sections", 200), ("absent", "term_not_found", 404)]:
            response = self.client.get("/courses", params={"code": "CS 1", "term": term})
            self.assertEqual(response.status_code, http)
            self.assertEqual(response.json()["status"], status)
            
        self.assertEqual(self.client.get("/courses").status_code, 422)
        self.assertEqual(self.client.get("/courses", params={"code": " ", "term": "fall"}).status_code, 422)
        self.assertEqual(self.client.get("/courses", params={"code": "missing", "term": "fall"}).status_code, 404)

    def test_database_failure_and_health(self):
        with TestClient(create_app(self.db.parent / "absent.db")) as client:
            response = client.get("/courses", params={"code": "CS 1", "term": "fall"})
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"detail": "Course data is temporarily unavailable."})
            self.assertEqual(client.get("/health").json(), {"status": "ok"})

    def test_multiple_matches_over_http(self):
        import sqlite3
        with sqlite3.connect(self.db) as con:
            con.execute("INSERT INTO courses (course_id, code, subject, catalog_number, title) VALUES (?, ?, ?, ?, ?)",
                        ('002', 'CS 1', 'CS', '1', 'Honors'))
        response = self.client.get('/courses', params={'code': 'cs 1', 'term': 'fall'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual([m['course']['course_id'] for m in response.json()['matches']], ['001', '002'])
        self.assertEqual(response.json()['matches'][1]['sections'], [])

    def test_card_links_resolve_names_and_keep_unoffered_catalog_details(self):
        response = self.client.get("/courses/cards", params={"code": "CS 1", "term": "Fall"})
        self.assertEqual(response.status_code, 200)
        card = response.json()["cards"][0]
        self.assertEqual(card["code"], "CS 1")
        self.assertEqual(len(card["sections"]), 2)
        self.assertIn("prerequisites", card)
        self.assertIn("description", card)
        self.assertNotIn("reason", card)
        response = self.client.get("/courses/cards", params={"code": "CS 1", "term": "Empty"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["cards"][0]["sections"], [])

    def test_card_link_default_and_errors(self):
        response = self.client.get("/courses/cards", params={"code": "CS 1"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["cards"][0]["term"], "Spring")
        for params, status in [({"code": "CS 1", "term": "unknown"}, 404),
                               ({"code": "CS 999"}, 404),
                               ({"code": " "}, 422), ({}, 422)]:
            self.assertEqual(self.client.get("/courses/cards", params=params).status_code, status)
        with TestClient(create_app(self.db.parent / "absent.db")) as client:
            self.assertEqual(client.get("/courses/cards", params={"code": "CS 1"}).status_code, 503)
