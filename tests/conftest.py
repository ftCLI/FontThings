import os

# Qt runs without a display in tests and in CI.
os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
