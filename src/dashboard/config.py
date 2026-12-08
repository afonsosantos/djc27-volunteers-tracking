"""Paths and settings. Everything can be overridden with environment variables (tests point DATA_DIR elsewhere)."""

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


@dataclass
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("DATA_DIR", ROOT / "data")))
    static_dir: Path = ROOT / "static"
    env_file: Path = ROOT / ".env"
    # Local only by default: the data holds applicants' personal details. The LAN server sets HOST=0.0.0.0.
    host: str = os.environ.get("HOST", "127.0.0.1")
    port: int = int(os.environ.get("PORT", "8027"))
    reload: bool = os.environ.get("RELOAD", "") == "1"


settings = Settings()


def load_env(path: Path | None = None) -> dict[str, str]:
    """Read KEY=VALUE lines from .env. Read on every sync, so edits need no restart."""
    path = path or settings.env_file
    env: dict[str, str] = {}
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                env[key.strip()] = value.strip()
    return env
