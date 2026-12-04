"""Veritabanı şifresi koda yazılmaz; üretimde yoksa uygulama başlamaz."""
import pytest
from pydantic import ValidationError

from app.core.config import Settings


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for name in ("ENVIRONMENT", "DATABASE_URL", "POSTGRES_PASSWORD", "POSTGRES_USER"):
        monkeypatch.delenv(name, raising=False)


def _settings(**kw) -> Settings:
    return Settings(_env_file=None, **kw)


def test_no_password_in_code():
    assert _settings().POSTGRES_PASSWORD == ""


def test_development_needs_no_password():
    s = _settings(ENVIRONMENT="development")
    assert s.DATABASE_URL.startswith("sqlite+aiosqlite:///")


def test_production_without_password_refuses_to_start():
    with pytest.raises(ValidationError, match="POSTGRES_PASSWORD"):
        _settings(ENVIRONMENT="production")


def test_production_password_is_url_encoded():
    s = _settings(ENVIRONMENT="production", POSTGRES_PASSWORD="p@ss:w/rd", POSTGRES_HOST="db")
    assert s.DATABASE_URL == "postgresql+asyncpg://kapan:p%40ss%3Aw%2Frd@db:5432/kapan_db"


def test_production_with_explicit_database_url_needs_no_password():
    url = "postgresql+asyncpg://u:secret@db:5432/x"
    assert _settings(ENVIRONMENT="production", DATABASE_URL=url).DATABASE_URL == url
