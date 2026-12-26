"""
Pydantic Schemas for AI-Generated Procurement Evaluation Explanations.
ProcureFlow AI — Phase 5, Sprint 1, Task 1.4
"""

from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


class RecommendedQuotationExplanation(BaseModel):
    quotation_id: Optional[str] = Field(
        default=None,
        description="UUID of the recommended quotation (only if eligible winner exists)."
    )
    supplier_name: Optional[str] = Field(
        default=None,
        description="Name of the winning supplier."
    )
    rank: Optional[int] = Field(
        default=None,
        description="Rank assigned by the deterministic ranking engine."
    )
    weighted_score: Optional[float] = Field(
        default=None,
        description="Final deterministic weighted score (0-100)."
    )
    explanation: Optional[str] = Field(
        default=None,
        description="Detailed justification of why this quotation is recommended based on technical compliance and commercial scores."
    )


class EvaluationExplanationResponse(BaseModel):
    status: str = Field(
        default="generated",
        description="Status of the explanation generation."
    )
    comparison_status: str = Field(
        description="Comparison status: 'competitive_evaluation', 'single_bid', or 'no_eligible_quotations'."
    )
    executive_summary: str = Field(
        description="High-level summary of the quotation evaluation and ranking outcome."
    )
    recommended_quotation_explanation: Optional[RecommendedQuotationExplanation] = Field(
        default=None,
        description="Explanation for the top-ranked quotation (None if single bid or all disqualified)."
    )
    comparison_insights: List[str] = Field(
        default_factory=list,
        description="Key factual differentiators and variances across eligible quotations."
    )
    technical_findings: List[str] = Field(
        default_factory=list,
        description="Technical compliance findings, mandatory specs satisfied/mismatched, and disqualification reasons."
    )
    commercial_tradeoffs: List[str] = Field(
        default_factory=list,
        description="Commercial analysis covering price, delivery, warranty, payment terms, and common excluded criteria."
    )
    risks_and_missing_information: List[str] = Field(
        default_factory=list,
        description="Identified risks, missing commercial/technical fields, or currency/unit comparability issues."
    )
    procurement_considerations: List[str] = Field(
        default_factory=list,
        description="Neutral questions or verification checks for the procurement manager prior to finalizing award."
    )
    limitations: List[str] = Field(
        default_factory=list,
        description="Evaluation limitations (e.g. lack of competing bids, unparseable terms, common excluded criteria)."
    )
    generated_at: str = Field(
        description="ISO-8601 timestamp of explanation generation."
    )
    model: str = Field(
        description="Gemini model identifier used to produce the explanation."
    )

    model_config = ConfigDict(from_attributes=True)
