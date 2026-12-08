"""Start the dashboard: `uv run dashboard` (http://localhost:8027)."""

import uvicorn

from dashboard.config import settings


def main() -> None:
    print(f"Volunteer seats dashboard: http://localhost:{settings.port}")
    # Local only: the data holds applicants' personal details.
    uvicorn.run("dashboard.app:app", host="127.0.0.1", port=settings.port, reload=settings.reload)


if __name__ == "__main__":
    main()
