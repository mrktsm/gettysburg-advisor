"""The lookup budget: refuse past the limit, never count card display, give up on a model that insists."""
import pytest

from server.llm.budget import MAX_REFUSED_ROUNDS, ToolBudget


def test_allows_lookups_up_to_the_limit_then_refuses():
    budget = ToolBudget(2)
    assert [budget.allow("search_courses") for _ in range(3)] == [True, True, False]


def test_showing_cards_is_free_even_after_the_limit():
    budget = ToolBudget(1)
    assert budget.allow("lookup_course")
    assert not budget.allow("lookup_course")
    assert all(budget.allow("show_courses") for _ in range(10))


def test_one_round_of_many_refused_lookups_is_not_the_end():
    budget = ToolBudget(1)
    assert budget.plan_round(["search_courses"] * 5) == [True, False, False, False, False]
    assert budget.plan_round(["search_courses"] * 4) == [False] * 4
    assert budget.refused_rounds == 1


def test_a_round_that_shows_cards_is_not_refused():
    budget = ToolBudget(0)
    assert budget.plan_round(["search_courses", "show_courses"]) == [False, True]
    assert budget.refused_rounds == 0


def test_insisting_round_after_round_ends_the_reply():
    budget = ToolBudget(0)
    for _ in range(MAX_REFUSED_ROUNDS):
        budget.plan_round(["lookup_term", "lookup_term"])
    with pytest.raises(RuntimeError, match="limit exceeded"):
        budget.plan_round(["lookup_term"])
