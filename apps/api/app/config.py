import os
from pathlib import Path


def _load_dotenv() -> None:
    env_file = Path(__file__).resolve().parents[1] / ".env"
    if not env_file.exists():
        return
    for line in env_file.read_text(encoding="utf-8").splitlines():
        key, separator, value = line.partition("=")
        if separator and key.strip() and not key.strip().startswith("#"):
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv()


class Settings:
    database_url = os.environ.get("DATABASE_URL", "sqlite:///./transport.db")
    secret_key = os.environ.get("SECRET_KEY", "")
    access_token_minutes = int(os.environ.get("ACCESS_TOKEN_MINUTES", "30"))

    if len(secret_key) < 32:
        raise RuntimeError("SECRET_KEY must be set to at least 32 characters")


settings = Settings()
