# Move Teams recordings

This Python script moves selected recordings in SharePoint. Review the
configured tenant, paths, and file list in `move_recordings.py` before running:
the script performs real file moves.

From this directory, with [uv](https://docs.astral.sh/uv/) installed:

```sh
uv run --script move_recordings.py
```

The script requires Python 3.11 or later and opens an interactive Microsoft
sign-in. Its dependencies are declared in the script and in `requirements.txt`.
