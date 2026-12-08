"""Start the dashboard: `uv run dashboard` (http://localhost:8027)."""

import uvicorn

from dashboard.config import settings


def main() -> None:
    print(f"Volunteer seats dashboard: http://{settings.host}:{settings.port}")
    uvicorn.run("dashboard.app:app", host=settings.host, port=settings.port, reload=settings.reload)


if __name__ == "__main__":
    main()
