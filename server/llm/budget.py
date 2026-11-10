"""How many lookups one reply may make, shared by both chat providers."""

# Draws cards from courses already found rather than searching, so it never spends the budget.
DISPLAY_TOOLS = frozenset({"show_courses", "add_to_plan"})
# Rounds in which every call was refused before the reply is given up on. Counted by round, not by
# call, since one round can ask for several lookups at once.
MAX_REFUSED_ROUNDS = 2

BUDGET_SPENT = {
    "status": "tool_budget_spent",
    "message": (
        "No more lookups this turn. Answer now from what you already found; you can still call "
        "show_courses or add_to_plan for courses you found. If something is missing, say briefly that you could "
        "not check it, without mentioning tools or limits."
    ),
}


class ToolBudget:
    """Counts lookups. Past the limit a lookup is refused rather than failing the reply, so the
    model answers from what it has; only a model that keeps asking anyway ends the reply."""

    def __init__(self, limit):
        self.limit = limit
        self.used = 0
        self.refused_rounds = 0

    def allow(self, name):
        if name in DISPLAY_TOOLS:
            return True
        if self.used < self.limit:
            self.used += 1
            return True
        return False

    def plan_round(self, names):
        """Which of one round's calls may run, in order. Raises once the model has spent too many
        rounds asking only for lookups it can't have."""
        allowed = [self.allow(name) for name in names]
        if names and not any(allowed):
            self.refused_rounds += 1
            if self.refused_rounds > MAX_REFUSED_ROUNDS:
                raise RuntimeError("Course tool call limit exceeded")
        return allowed
