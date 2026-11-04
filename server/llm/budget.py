"""How many lookups one reply may make, shared by both chat providers."""

# Draws cards from courses already found rather than searching, so it never spends the budget.
DISPLAY_TOOLS = frozenset({"show_courses"})
# Lookups refused after the budget is spent before the reply is given up on.
MAX_REFUSALS = 3

BUDGET_SPENT = {
    "status": "tool_budget_spent",
    "message": (
        "No more lookups this turn. Answer now from what you already found; you can still call "
        "show_courses for courses you found. If something is missing, say briefly that you could "
        "not check it, without mentioning tools or limits."
    ),
}


class ToolBudget:
    """Counts lookups. Past the limit a lookup is refused rather than failing the reply, so the
    model answers from what it has; only a model that keeps asking anyway ends the reply."""

    def __init__(self, limit):
        self.limit = limit
        self.used = 0
        self.refused = 0

    def allow(self, name):
        if name in DISPLAY_TOOLS:
            return True
        if self.used < self.limit:
            self.used += 1
            return True
        self.refused += 1
        if self.refused > MAX_REFUSALS:
            raise RuntimeError("Course tool call limit exceeded")
        return False
