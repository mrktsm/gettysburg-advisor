"""HTTP integration checks with an isolated SQLite fixture."""
from fastapi.testclient import TestClient
from backend.app import create_app
from test_course_lookup import CourseLookupTests

class ApiTests(CourseLookupTests):
    def setUp(self):
        super().setUp()
        self.client = TestClient(create_app(self.db))
        self.addCleanup(self.client.close)

    def test_http_contract(self):
        response = self.client.get("/courses/001", params={"code": "CS 1", "term": "fall"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["sections"]), 2)
        
        for term, status, http in [("empty", "no_sections", 200), ("absent", "term_not_found", 404)]:
            response = self.client.get("/courses/001", params={"code": "CS 1", "term": term})
            self.assertEqual(response.status_code, http)
            self.assertEqual(response.json()["status"], status)
            
        self.assertEqual(self.client.get("/courses/001").status_code, 422)
        self.assertEqual(self.client.get("/courses/001", params={"code": " ", "term": "fall"}).status_code, 422)
        self.assertEqual(self.client.get("/courses/missing", params={"code": "CS 1", "term": "fall"}).status_code, 404)

    def test_database_failure_and_health(self):
        with TestClient(create_app(self.db.parent / "absent.db")) as client:
            response = client.get("/courses/001", params={"code": "CS 1", "term": "fall"})
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json(), {"detail": "Course data is temporarily unavailable."})
            self.assertEqual(client.get("/health").json(), {"status": "ok"})
