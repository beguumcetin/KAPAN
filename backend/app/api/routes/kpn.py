"""
KPN kural kataloğu — TEK KAYNAK explainer._ALL_RULES.

Frontend'deki lib/kpnData.ts elle çoğaltılmış bir kopyaydı; eşikler veya
açıklamalar değiştiğinde iki yer birden güncellenmek zorundaydı. Artık katalog
kural motorundan servis ediliyor, kpnData.ts yalnızca API'ye ulaşılamadığında
devreye giren yedek.
"""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from app.services.explainer import _ALL_RULES

router = APIRouter(prefix="/kpn", tags=["kpn"])


class KpnRuleRead(BaseModel):
    code: str
    name: str
    description: str
    severity: str
    """Kuralın tetiklenme eşiği — bilgi amaçlı, 0.0 ise eşik kural gövdesinde."""
    threshold: float
    trigger_summary: str
    analyst_action: str


class KpnRulesResponse(BaseModel):
    items: list[KpnRuleRead]
    total: int
    source: str


@router.get("/rules", response_model=KpnRulesResponse, summary="KPN kural kataloğu")
async def list_kpn_rules() -> KpnRulesResponse:
    """
    Kural motorunda tanımlı tüm KPN tipolojileri.

    **Örnek curl:**
    ```bash
    curl http://localhost:8000/api/v1/kpn/rules
    ```
    """
    items = [
        KpnRuleRead(
            code=rule.code,
            name=rule.name,
            description=rule.description,
            severity=rule.severity,
            threshold=rule.threshold,
            trigger_summary=rule.trigger_summary,
            analyst_action=rule.analyst_action,
        )
        for rule in _ALL_RULES
    ]
    items.sort(key=lambda r: r.code)
    return KpnRulesResponse(
        items=items,
        total=len(items),
        source="app.services.explainer._ALL_RULES",
    )
