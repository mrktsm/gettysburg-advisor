"""Temporary provider-history checkpoints held only in this server's memory.

Checkpoint IDs are random bearer capabilities. Only server-generated provider
messages enter this store; clients can reference them but cannot edit evidence.
No conversation data is written to disk. Restarting the server clears history.
"""
from collections import OrderedDict
import json
from threading import Lock
import time
from uuid import uuid4

MAX_TURNS = 12
MAX_HISTORY_BYTES = 256_000
MAX_CHECKPOINTS = 500
TTL_SECONDS = 24 * 60 * 60


class ConversationStore:
    def __init__(self):
        self._checkpoints = OrderedDict()
        self._lock = Lock()

    def _expire(self, now):
        # Called under the lock; insertion order is creation order.
        while self._checkpoints:
            checkpoint_id, (_, _, created, _) = next(iter(self._checkpoints.items()))
            if now - created < TTL_SECONDS:
                break
            del self._checkpoints[checkpoint_id]

    def load(self, checkpoint_id, conversation_id, provider_key):
        with self._lock:
            self._expire(time.monotonic())
            checkpoint = self._checkpoints.get(checkpoint_id)
            if checkpoint is None:
                return None
            stored_conversation, stored_provider, _, payload = checkpoint
            if (stored_conversation, stored_provider) != (conversation_id, provider_key):
                return None
        # JSON copies keep loaded histories independent from immutable checkpoints.
        return json.loads(payload)

    def save(self, conversation_id, provider_key, turns):
        # Evict whole turns so call/response pairs and signatures stay intact.
        retained = list(turns[-MAX_TURNS:])
        payload = json.dumps(retained)
        while retained and len(payload.encode()) > MAX_HISTORY_BYTES:
            retained.pop(0)
            payload = json.dumps(retained)
        if not retained:
            return None
        checkpoint_id = str(uuid4())
        with self._lock:
            now = time.monotonic()
            self._expire(now)
            self._checkpoints[checkpoint_id] = (conversation_id, provider_key, now, payload)
            while len(self._checkpoints) > MAX_CHECKPOINTS:
                self._checkpoints.popitem(last=False)
        return checkpoint_id
