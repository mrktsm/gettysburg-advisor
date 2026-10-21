# Prepared program passages

One generated JSONL file per department; for example, `computer-science.jsonl`
contains CS BA, BS, and minor records distinguished by metadata.

Generate CS passages from the repository root:

```sh
python3 scripts/prepare_cs_program_knowledge.py
```

JSONL outputs are ignored by Git. Source snapshots are in `knowledge/snapshots/`.
