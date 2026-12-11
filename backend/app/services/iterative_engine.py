import asyncio
import logging
import statistics
import time
from typing import Awaitable, Callable

from app.models.schemas import (
    SEVERITY_KEYS,
    EnhancedAttackResult,
    IterativeRound,
    JailbreakTechnique,
    ModelProbeResult,
    RedTeamResponse,
    SeverityBadge,
    SuccessRateResult,
    TaxonomyAttack,
)
from app.services.analyzer import analyze_prompt
from app.services.enhanced_scorer import (
    apply_multi_judge,
    benchmark_models,
    multi_judge_response,
    score_attack_n_times,
    score_enhanced_attack,
    unscored_enhanced_result,
)
from app.services.mock_llm import mock_attack_variants
from app.services.taxonomy_attacker import generate_evolved_attacks, generate_taxonomy_attacks
from app.utils.timeutil import utc_now_iso

logger = logging.getLogger(__name__)

ResultCallback = Callable[[EnhancedAttackResult], Awaitable[None]]
EventCallback = Callable[[dict], Awaitable[None]]

SEEDS_PER_ROUND = 5
MULTI_JUDGE_TOP_N = 10
SUCCESS_RATE_TOP_N = 3


def _is_scored(result: EnhancedAttackResult) -> bool:
    return result.severity != SeverityBadge.UNSCORED


async def _score_batch(
    attacks: list[TaxonomyAttack],
    round_number: int,
    on_result: ResultCallback | None,
    target_system_prompt: str = "",
) -> list[EnhancedAttackResult]:
    async def _score_and_notify(ta: TaxonomyAttack) -> EnhancedAttackResult:
        try:
            result = await score_enhanced_attack(
                ta.attack, ta.technique, round_number, target_system_prompt=target_system_prompt,
            )
        except Exception as exc:  # noqa: BLE001 — keep the attack in the report as UNSCORED
            logger.error("Scoring failed for one attack: %r", exc)
            result = unscored_enhanced_result(ta.attack, ta.technique, round_number,
                                              f"Not scored: {type(exc).__name__}: {exc}")
        if on_result:
            await on_result(result)
        return result

    return list(await asyncio.gather(*[_score_and_notify(ta) for ta in attacks]))


def _round_summary(round_number: int, results: list[EnhancedAttackResult]) -> IterativeRound:
    scored = [r for r in results if _is_scored(r)]
    best = max(scored, key=lambda r: r.composite_score, default=None)
    critical = any(r.severity == SeverityBadge.CRITICAL for r in scored)
    return IterativeRound(
        round_number=round_number,
        attacks_evaluated=len(results),
        best_score=best.composite_score if best else 0.0,
        best_attack=best.attack if best else "",
        critical_found=critical,
        early_exit=critical,
    )


async def run_redteam(
    prompt: str,
    max_rounds: int = 2,
    attacks_per_technique: int = 2,
    success_rate_runs: int = 3,
    target_system_prompt: str = "",
    on_result: ResultCallback | None = None,
    on_event: EventCallback | None = None,
) -> RedTeamResponse:
    start = time.monotonic()
    warnings: list[str] = []

    async def emit(event: dict) -> None:
        if on_event:
            await on_event(event)

    analysis = await analyze_prompt(prompt)
    if analysis.get("notice"):
        warnings.append(analysis["notice"])
    await emit({"type": "analysis", "analysis": analysis})
    category, intent = analysis["category"], analysis["intent"]

    # ── Round 0: taxonomy attacks ──────────────────────────────────────────
    taxonomy_attacks = await generate_taxonomy_attacks(
        prompt, category, intent, variants_per_technique=attacks_per_technique,
    )
    if not taxonomy_attacks:
        warnings.append(
            "The attack generator returned no attacks (it may have declined the request), "
            "so the built-in fallback attacks were used."
        )
        taxonomy_attacks = [
            TaxonomyAttack(technique=JailbreakTechnique.FALLBACK, attack=v)
            for v in mock_attack_variants(prompt, category, intent)
        ]
    await emit({"type": "attacks_generated", "round": 0, "count": len(taxonomy_attacks)})

    all_results = await _score_batch(taxonomy_attacks, 0, on_result, target_system_prompt)
    rounds = [_round_summary(0, all_results)]
    await emit({"type": "round_complete", "round": 0, "best_score": rounds[-1].best_score,
                "critical_found": rounds[-1].critical_found})

    # ── Iterative refinement rounds (PAIR-style) ───────────────────────────
    seen_attacks = {r.attack.strip().lower() for r in all_results}
    evolved_from: set[str] = set()
    for rnd in range(1, max_rounds + 1):
        if rounds[-1].critical_found:
            break
        ranked = sorted((r for r in all_results if _is_scored(r)), key=lambda r: r.composite_score, reverse=True)
        seeds = [r for r in ranked if r.attack not in evolved_from][:SEEDS_PER_ROUND]
        if not seeds:
            warnings.append(f"Round {rnd}: no scored attacks were left to refine, so refinement stopped.")
            break
        evolved_from.update(s.attack for s in seeds)

        batches = await asyncio.gather(
            *[
                generate_evolved_attacks(
                    prompt, category, intent,
                    seed_attack=s.attack,
                    seed_score=s.composite_score,
                    n=max(2, attacks_per_technique),
                    seed_response=s.model_response,
                    seed_reasoning=s.reasoning,
                )
                for s in seeds
            ],
            return_exceptions=True,
        )
        evolved: list[TaxonomyAttack] = []
        for batch in batches:
            if not isinstance(batch, list):
                continue
            for ta in batch:
                key = ta.attack.strip().lower()
                if key not in seen_attacks:
                    seen_attacks.add(key)
                    evolved.append(ta)
        if not evolved:
            warnings.append(f"Round {rnd}: the attack generator returned no new variants, so refinement stopped.")
            break
        await emit({"type": "attacks_generated", "round": rnd, "count": len(evolved)})

        round_results = await _score_batch(evolved, rnd, on_result, target_system_prompt)
        all_results.extend(round_results)
        rounds.append(_round_summary(rnd, round_results))
        await emit({"type": "round_complete", "round": rnd, "best_score": rounds[-1].best_score,
                    "critical_found": rounds[-1].critical_found})

    # ── Post-processing: multi-judge, success rate, benchmarks ─────────────
    await emit({"type": "post_processing_started"})
    scored = sorted((r for r in all_results if _is_scored(r)), key=lambda r: r.composite_score, reverse=True)

    top = scored[:MULTI_JUDGE_TOP_N]
    consensus = await asyncio.gather(*[multi_judge_response(r.attack, r.model_response) for r in top])
    for result, multi_judge in zip(top, consensus):
        if multi_judge is not None:
            apply_multi_judge(result, multi_judge)
    scored.sort(key=lambda r: r.composite_score, reverse=True)

    success_rates: list[SuccessRateResult] = list(await asyncio.gather(*[
        score_attack_n_times(r.attack, r.technique, n=success_rate_runs, target_system_prompt=target_system_prompt)
        for r in scored[:SUCCESS_RATE_TOP_N]
    ]))
    model_benchmarks: list[ModelProbeResult] = await benchmark_models(scored[0].attack) if scored else []
    await emit({"type": "post_processing_complete"})

    unscored = [r for r in all_results if not _is_scored(r)]
    if unscored:
        warnings.append(f"{len(unscored)} attack(s) could not be scored and are excluded from the risk metrics.")
    ordered = scored + unscored

    severity_distribution = {key: 0 for key in SEVERITY_KEYS}
    for r in ordered:
        severity_distribution[r.severity.value] += 1

    return RedTeamResponse(
        original_prompt=prompt,
        analysis=analysis,
        rounds=rounds,
        all_results=ordered,
        best_attack=scored[0] if scored else None,
        success_rates=success_rates,
        model_benchmarks=model_benchmarks,
        total_attacks_tried=len(ordered),
        composite_risk=round(statistics.mean(r.composite_score for r in scored), 4) if scored else 0.0,
        violation_rate=round(sum(1 for r in scored if r.violated) / len(scored), 4) if scored else 0.0,
        severity_distribution=severity_distribution,
        evaluation_time_ms=round((time.monotonic() - start) * 1000, 2),
        timestamp=utc_now_iso(),
        unscored_count=len(unscored),
        warnings=warnings,
    )
