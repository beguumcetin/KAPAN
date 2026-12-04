from pydantic_settings import BaseSettings, SettingsConfigDict
from pydantic import Field, model_validator
from typing import List
from functools import lru_cache
import json
import logging
from pathlib import Path
from urllib.parse import quote_plus

# Relative artifact paths broke when uvicorn was started from backend/: the
# model silently fell back to heuristic scoring and the demo produced no alerts.
# Walk up instead of a fixed depth: locally the repo root is parents[3], but in
# the container (backend/app copied to /app/app) the artifacts volume is /app.
_ARTIFACTS_DIR = next(
    (p / "model" / "artifacts" for p in Path(__file__).resolve().parents
     if (p / "model" / "artifacts").is_dir()),
    Path(__file__).resolve().parents[3] / "model" / "artifacts",
)
# Same problem for SQLite: "./kapan_dev.db" opened a different file depending on
# the launch directory. Pin it next to the artifacts, at the repo root — that is
# the file local development has been using. Pinning it to backend/ instead
# silently switched the app onto an abandoned copy. Containers set
# DATABASE_URL / POSTGRES_* explicitly and do not reach this default.
_DB_DIR = _ARTIFACTS_DIR.parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
    )

    # App
    APP_NAME: str = "KAPAN - Kiralık Hesap Analiz Platformu"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = Field(default=False)
    ENVIRONMENT: str = Field(default="development")

    # API
    API_V1_PREFIX: str = "/api/v1"
    ALLOWED_ORIGINS: List[str] = Field(
        default=["http://localhost:3000", "http://localhost:5173"]
    )

    # Database — override DATABASE_URL directly for SQLite local dev
    DATABASE_URL: str = Field(default=f"sqlite+aiosqlite:///{_DB_DIR / 'kapan_dev.db'}")

    POSTGRES_HOST: str = Field(default="localhost")
    POSTGRES_PORT: int = Field(default=5432)
    POSTGRES_USER: str = Field(default="kapan")
    # Şifre koda yazılmaz: ortam değişkeninden (ya da .env'den) okunur.
    POSTGRES_PASSWORD: str = Field(default="")
    POSTGRES_DB: str = Field(default="kapan_db")

    # Redis
    REDIS_HOST: str = Field(default="localhost")
    REDIS_PORT: int = Field(default=6379)
    REDIS_DB: int = Field(default=0)
    REDIS_PASSWORD: str = Field(default="")

    @model_validator(mode="after")
    def auto_postgres_url(self) -> "Settings":
        """Docker / production'da Postgres env vars'dan DATABASE_URL otomatik üret."""
        if "sqlite" in self.DATABASE_URL and self.ENVIRONMENT == "production":
            if not self.POSTGRES_PASSWORD:
                raise ValueError(
                    "ENVIRONMENT=production için POSTGRES_PASSWORD ortam değişkeni "
                    "zorunlu (ya da DATABASE_URL'i doğrudan verin)."
                )
            # Şifrede @ : / gibi karakterler adresi bozmasın.
            self.DATABASE_URL = (
                f"postgresql+asyncpg://{quote_plus(self.POSTGRES_USER)}:"
                f"{quote_plus(self.POSTGRES_PASSWORD)}"
                f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
            )
        return self

    @property
    def REDIS_URL(self) -> str:
        if self.REDIS_PASSWORD:
            return f"redis://:{self.REDIS_PASSWORD}@{self.REDIS_HOST}:{self.REDIS_PORT}/{self.REDIS_DB}"
        return f"redis://{self.REDIS_HOST}:{self.REDIS_PORT}/{self.REDIS_DB}"

    # ML Model
    MODEL_PATH: str = Field(default=str(_ARTIFACTS_DIR / "xgboost_model.json"))
    SHAP_EXPLAINER_PATH: str = Field(default=str(_ARTIFACTS_DIR / "shap_explainer.pkl"))
    MODEL_METRICS_PATH: str = Field(default=str(_ARTIFACTS_DIR / "metrics.json"))
    # Yedek değer. Gerçek eşik model/artifacts/metrics.json içinden okunur:
    # train.py onu VALIDATION katında, önceden tanımlı bir ölçütle seçer.
    # Ortam değişkeniyle açıkça verilirse o kazanır.
    MODEL_THRESHOLD: float = Field(default=0.75)

    @model_validator(mode="after")
    def _use_selected_threshold(self) -> "Settings":
        if "MODEL_THRESHOLD" in self.model_fields_set:
            return self
        try:
            with open(self.MODEL_METRICS_PATH) as f:
                selected = json.load(f)["threshold_selection"]["selected"]["threshold"]
            self.MODEL_THRESHOLD = float(selected)
        except (OSError, KeyError, TypeError, ValueError):
            logging.getLogger(__name__).warning(
                "Seçilmiş eşik okunamadı, varsayılan %.2f kullanılıyor.",
                self.MODEL_THRESHOLD,
            )
        return self

    # AML Engine
    SLIDING_WINDOW_HOURS: int = Field(default=24)
    MAX_GRAPH_DEPTH: int = Field(default=5)
    ALERT_AUTO_CLOSE_DAYS: int = Field(default=90)

    # Risk Score Thresholds
    RISK_LOW_THRESHOLD: float = Field(default=0.3)
    RISK_MEDIUM_THRESHOLD: float = Field(default=0.6)
    RISK_HIGH_THRESHOLD: float = Field(default=0.85)

    # Logging
    LOG_LEVEL: str = Field(default="INFO")
    LOG_FORMAT: str = Field(default="json")


@lru_cache()
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
