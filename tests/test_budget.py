"""The lookup budget: refuse past the limit, never count card display, give up on a model that insists."""
import pytest

from server.llm.budget import MAX_REFUSALS, ToolBudget


def test_allows_lookups_up_to_the_limit_then_refuses():
    budget = ToolBudget(2)
    assert [budget.allow("search_courses") for _ in range(3)] == [True, True, False]


def test_showing_cards_is_free_even_after_the_limit():
    budget = ToolBudget(1)
    assert budget.allow("lookup_course")
    assert not budget.allow("lookup_course")
    assert all(budget.allow("show_courses") for _ in range(10))


def test_insisting_past_the_refusals_ends_the_reply():
    budget = ToolBudget(0)
    for _ in range(MAX_REFUSALS):
        assert not budget.allow("lookup_term")
    with pytest.raises(RuntimeError, match="limit exceeded"):
        budget.allow("lookup_term")
