"""Pure chunking helpers: source offsets always use whitespace-delimited words."""
import re


def validate_settings(window_words, overlap_words):
    if window_words <= 0 or not 0 <= overlap_words < window_words:
        raise ValueError("Require window_words > 0 and 0 <= overlap_words < window_words")


def word_slice(text, start, end):
    """Keep original line/list formatting rather than joining the words again."""
    matches = list(re.finditer(r"\S+", text))
    if not 0 <= start < end <= len(matches):
        raise ValueError("Invalid source word range")
    return text[matches[start].start():matches[end - 1].end()]


def section_spans(text, labels):
    """Require an exact partition: never silently drop text between source labels."""
    previous = 0
    for start, end, label in labels:
        if start != previous or end <= start or not label.strip():
            raise ValueError("Section labels must form a contiguous, nonempty partition")
        previous = end
    if previous != len(text.split()):
        raise ValueError("Section labels do not cover the source document")
    return labels


def section_windows(text, window_words=250, overlap_words=40):
    """Prefer line endings near the size limit, with exact overlap and no word loss.

    A line longer than the limit falls back to word boundaries. Short sections
    stay intact. Only the end boundary is adjusted; the next window starts exactly
    overlap_words before it, so context may begin partway through a repeated line.
    """
    validate_settings(window_words, overlap_words)
    total = len(text.split())
    ends, count = [], 0
    for line in text.splitlines():
        count += len(line.split())
        if line.strip():
            ends.append(count)
    result, start = [], 0
    while start < total:
        end = min(start + window_words, total)
        if end < total:
            minimum = start + max(overlap_words + 1, (window_words + 1) // 2)
            candidates = [point for point in ends if minimum <= point <= end]
            if candidates:
                end = candidates[-1]
        result.append((start, end, word_slice(text, start, end)))
        if end == total:
            break
        start = end - overlap_words
    return result
