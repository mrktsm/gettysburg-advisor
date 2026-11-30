"""show_course_card, remove_from_plan, and eligibility passthrough (FR-46/48/49)."""
import unittest

from server.llm.tools import execute_tool, split_display, TOOL_DECLARATIONS
from server.services.course_cards import build_plan_removals
from test_course_list_services import CourseListFixture


class ShowCourseCardAlwaysCalledPromptTests(unittest.TestCase):
    """A repeat single-course question later in the same conversation still needs its own
    show_course_card call — answering from reused evidence doesn't excuse skipping it."""

    def test_the_model_is_told_to_call_it_every_time_not_just_the_first(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            "call show_course_card every single time this situation comes up",
            "it only excuses looking the course up again, never excuses the card",
            "answering a single-course question in text alone, with no card, is a bug",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)


class ShowCourseCardToolTests(CourseListFixture, unittest.TestCase):
    def test_dispatch_and_split_produces_a_single_course_card_event(self):
        result = execute_tool("show_course_card", {
            "term": "fall", "code": "ECON 103", "reason": "You asked about it.", "eligible": True,
        }, db_path=self.db)
        summary, event = split_display("show_course_card", result)
        self.assertEqual(event["type"], "course_card")
        self.assertEqual(len(event["courses"]), 1)
        self.assertEqual(event["courses"][0]["code"], "ECON 103")
        self.assertEqual(summary["shown"], ["ECON 103"])
        self.assertNotIn("cards", summary)

    def test_ineligible_course_still_shows_with_the_reason_attached(self):
        result = execute_tool("show_course_card", {
            "term": "fall", "code": "ECON 241", "reason": "What ECON 241 covers.",
            "eligible": False, "ineligible_reason": "ECON 103 with a C- or better not yet completed.",
        }, db_path=self.db)
        card = result["cards"][0]
        self.assertFalse(card["eligible"])
        self.assertEqual(card["ineligible_reason"], "ECON 103 with a C- or better not yet completed.")
        # Unlike show_courses, an already-shown course is never pre-filtered out.
        summary, event = split_display("show_course_card", result, shown_ids={"011-ECON 241"})
        self.assertIsNotNone(event)
        self.assertEqual(event["courses"][0]["code"], "ECON 241")

    def test_eligible_true_card_has_no_ineligible_reason_key(self):
        result = execute_tool("show_course_card", {
            "term": "fall", "code": "ECON 103", "reason": "Fits.", "eligible": True,
        }, db_path=self.db)
        self.assertNotIn("ineligible_reason", result["cards"][0])

    def test_invalid_arguments(self):
        for args in (
            {"term": "fall", "code": "ECON 103", "reason": "x"},  # missing eligible
            {"term": "fall", "code": "ECON 103", "eligible": True},  # missing reason
            {"term": "fall", "code": " ", "reason": "x", "eligible": True},
        ):
            with self.subTest(args=args):
                self.assertEqual(execute_tool("show_course_card", args, db_path=self.db)["status"], "invalid_arguments")

    def test_the_model_is_offered_the_tool(self):
        declaration = next(item for item in TOOL_DECLARATIONS if item["name"] == "show_course_card")
        schema = declaration["parameters_json_schema"]
        self.assertEqual(set(schema["required"]), {"term", "code", "reason", "eligible"})


class ShowCourseCardUnscheduledCourseTests(CourseListFixture, unittest.TestCase):
    """A course that exists but has no sections this term still gets a card (FR-46) —
    unlike show_courses/add_to_plan, which correctly keep excluding it (nothing to schedule).
    The base fixture's 'empty' term has no sections for anything (test_course_lookup.py)."""

    def test_show_course_card_still_produces_a_card_with_no_sections(self):
        result = execute_tool("show_course_card", {
            "term": "empty", "code": "ECON 103", "reason": "About ECON 103.", "eligible": True,
        }, db_path=self.db)
        self.assertEqual(result["status"], "ok")
        self.assertEqual(result["missing"], [])
        card = result["cards"][0]
        self.assertEqual(card["code"], "ECON 103")
        self.assertEqual(card["sections"], [])

    def test_show_courses_still_excludes_an_unscheduled_course(self):
        result = execute_tool("show_courses", {"term": "empty", "courses": [
            {"code": "ECON 103", "reason": "About ECON 103.", "eligible": True}]}, db_path=self.db)
        self.assertEqual(result["status"], "no_cards")
        self.assertEqual(result["missing"], ["ECON 103"])

    def test_add_to_plan_still_excludes_an_unscheduled_course(self):
        from server.services.course_cards import build_plan_additions
        result = build_plan_additions("empty", [{"code": "ECON 103"}], db_path=self.db)
        self.assertEqual(result["status"], "no_cards")
        self.assertEqual(result["missing"], ["ECON 103"])


class AddToPlanEligibilityTests(CourseListFixture, unittest.TestCase):
    """add_to_plan cards don't carry an add button, so eligibility there is moot — defaults true."""

    def test_add_to_plan_cards_default_eligible_true(self):
        from server.services.course_cards import build_plan_additions
        result = build_plan_additions("fall", [{"code": "ECON 103"}], db_path=self.db)
        self.assertTrue(result["cards"][0]["eligible"])
        self.assertNotIn("ineligible_reason", result["cards"][0])


class RemoveFromPlanToolTests(CourseListFixture, unittest.TestCase):
    def test_dispatch_and_split_produces_a_plan_removed_event(self):
        result = execute_tool("remove_from_plan", {"term": "fall", "codes": ["ECON 103"]}, db_path=self.db)
        self.assertEqual(result["removed"], [{"id": "010-ECON 103-Fall 2026", "code": "ECON 103"}])
        summary, event = split_display("remove_from_plan", result)
        self.assertEqual(event, {"type": "plan_removed", "courses": [{"id": "010-ECON 103-Fall 2026", "code": "ECON 103"}]})
        self.assertEqual(summary["removed"], ["ECON 103"])

    def test_id_matches_the_same_card_id_format_show_courses_uses(self):
        cards = execute_tool("show_courses", {"term": "fall", "courses": [
            {"code": "ECON 103", "reason": "Fits.", "eligible": True}]}, db_path=self.db)
        removal = build_plan_removals("fall", ["ECON 103"], db_path=self.db)
        self.assertEqual(cards["cards"][0]["id"], removal["removed"][0]["id"])

    def test_nonexistent_code_is_missing(self):
        result = execute_tool("remove_from_plan", {"term": "fall", "codes": ["XX 999"]}, db_path=self.db)
        self.assertEqual(result["missing"], ["XX 999"])
        self.assertEqual(result["removed"], [])

    def test_term_not_found(self):
        result = execute_tool("remove_from_plan", {"term": "no-such-term", "codes": ["ECON 103"]}, db_path=self.db)
        self.assertEqual(result["status"], "term_not_found")

    def test_split_display_omits_the_event_when_nothing_was_removed(self):
        result = execute_tool("remove_from_plan", {"term": "fall", "codes": ["XX 999"]}, db_path=self.db)
        summary, event = split_display("remove_from_plan", result)
        self.assertIsNone(event)

    def test_invalid_arguments(self):
        for args in ({"term": "fall", "codes": []}, {"term": "fall", "codes": [" "]}):
            with self.subTest(args=args):
                self.assertEqual(execute_tool("remove_from_plan", args, db_path=self.db)["status"], "invalid_arguments")

    def test_the_model_is_offered_the_tool(self):
        declaration = next(item for item in TOOL_DECLARATIONS if item["name"] == "remove_from_plan")
        schema = declaration["parameters_json_schema"]
        self.assertEqual(schema["required"], ["term", "codes"])


class ProfilePanelContinuationPromptTests(unittest.TestCase):
    """When a student edits their profile in the My Profile panel (rather than typing in
    chat), the client sends a silent nudge on close so the advisor can pick back up: either
    continuing whatever it was waiting on, or just acknowledging the update plainly."""

    def test_the_model_is_told_how_to_handle_the_profile_panel_nudge(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            "(i just updated my profile in the my profile panel.)",
            "not something the student typed or asked",
            "go ahead and do that now, in this reply",
            "just acknowledge it plainly in one short sentence",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)


class NoProfileRecommendationPromptTests(unittest.TestCase):
    """A profile-less student gets real course suggestions right away, never a blocking
    question first — interests/major are asked afterward, for personalizing the next list."""

    def test_the_model_is_told_to_suggest_immediately_and_ask_afterward(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            "class year is never a prerequisite for suggesting courses",
            "still gets a list of real courses in that same reply",
            "never a precondition for suggesting this one",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)


class SearchKnowledgeCitationPromptTests(unittest.TestCase):
    """The model is told to cite a search_knowledge match's source_url (the real
    gettysburg.edu page it came from) when answering from it."""

    def test_the_model_is_told_to_cite_the_source_url(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            "each search_knowledge match may carry a source_url",
            "cite it once you've answered from that match",
            "needs no citation at all",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)


class IncomingStudentPriorityPromptTests(unittest.TestCase):
    """An Incoming Student's intended major never outranks a stated interest when picking
    which courses to suggest — too uncertain this early to drive the list."""

    def test_the_model_is_told_to_skip_major_priority_for_incoming_students(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            'for a student whose class year is "incoming student," skip the major/minor',
            "never let the major decide which courses you choose over their stated interest",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)


class InterestVsMajorPromptTests(unittest.TestCase):
    """A bare statement of interest in a subject is saved as an interest, not a major or
    minor, unless the student actually says they intend to major/minor in it."""

    def test_the_model_is_told_to_default_a_stated_interest_to_the_interests_field(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            "is stating an interest, not a major or minor",
            "save it under interests even when the subject matches a program name",
            "a major or minor is never the default reading of a bare statement of interest",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)


class NoRawMarkupOrInternalFieldsPromptTests(unittest.TestCase):
    """A real bug report: the model sometimes writes its own fake HTML course card (invisible
    rendering is disabled client-side, so it shows as literal garbled tag text) and/or recites
    a raw tool-internal field -- a database term ID, course_id, or a *_at timestamp -- straight
    into its reply, instead of only ever calling show_courses/show_course_card."""

    def test_the_model_is_told_never_to_write_html_or_hand_build_a_card(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            "never write html tags",
            "never hand-build your own text or html representation of a course",
            "the reply surface does not render raw html",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)

    def test_the_model_is_told_never_to_repeat_internal_fields_or_raw_term_ids(self):
        from server.llm.prompt import SYSTEM_INSTRUCTION
        flat = " ".join(SYSTEM_INSTRUCTION.split()).lower()
        for rule in (
            "never repeat a tool result's internal fields to the student verbatim",
            "translate a term id to its real semester name",
            "never mention an internal id or timestamp at all",
        ):
            with self.subTest(rule=rule):
                self.assertIn(rule.lower(), flat)


if __name__ == "__main__":
    unittest.main()
