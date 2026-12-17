import type { RawMedJson, RawTier, RawDoseRule } from '../types';

/**
 * Pure edits to a med's structure (windows and dose rules) used by the admin
 * form's add/remove buttons. Each returns a new object; the input is untouched.
 */

function cloneTiers(data: RawMedJson, variantIdx: number): { next: RawMedJson; tiers: RawTier[] } {
    const next = structuredClone(data);
    const variant = next.guidance.late?.variants?.[variantIdx];
    if (!variant || variant.sameAs || !Array.isArray(variant.tiers)) {
        throw new Error(`Scenario ${variantIdx + 1} has no windows of its own.`);
    }
    return { next, tiers: variant.tiers };
}

function blankDoseRule(): RawDoseRule {
    return { doses: [''], guidance: { idealSteps: [''] } };
}

/**
 * Adds a blank window to a scenario. It goes just before the open-ended
 * ("beyond all time windows") window when there is one, so the order stays
 * valid; otherwise at the end. The new window has no ceiling yet, and the
 * admin must enter one before Save will accept it.
 *
 * Returns the new data and the index of the added window.
 */
export function addWindow(
    data: RawMedJson,
    variantIdx: number,
): { data: RawMedJson; tierIdx: number } {
    const { next, tiers } = cloneTiers(data, variantIdx);
    const last = tiers[tiers.length - 1];
    const insertAt = last && last.maxDays == null ? tiers.length - 1 : tiers.length;
    const usesDoseRules = tiers.some((t) => Array.isArray(t.guidanceByDoseRules));
    const tier: RawTier = usesDoseRules
        ? { maxDays: null, guidanceByDoseRules: [blankDoseRule()] }
        : { maxDays: null, guidance: { idealSteps: [''] } };
    tiers.splice(insertAt, 0, tier);
    return { data: next, tierIdx: insertAt };
}

/** Removes a window. A scenario always keeps at least one window. */
export function removeWindow(data: RawMedJson, variantIdx: number, tierIdx: number): RawMedJson {
    const { next, tiers } = cloneTiers(data, variantIdx);
    if (tiers.length <= 1) throw new Error('A scenario needs at least one window.');
    if (tierIdx < 0 || tierIdx >= tiers.length) throw new Error('No such window.');
    tiers.splice(tierIdx, 1);
    return next;
}

/** Adds a blank dose rule at the end of a window's dose rules. */
export function addDoseRule(data: RawMedJson, variantIdx: number, tierIdx: number): RawMedJson {
    const { next, tiers } = cloneTiers(data, variantIdx);
    const rules = tiers[tierIdx]?.guidanceByDoseRules;
    if (!Array.isArray(rules)) throw new Error('This window has no dose rules.');
    rules.push(blankDoseRule());
    return next;
}

/** Removes a dose rule. A window with dose rules always keeps at least one. */
export function removeDoseRule(
    data: RawMedJson,
    variantIdx: number,
    tierIdx: number,
    ruleIdx: number,
): RawMedJson {
    const { next, tiers } = cloneTiers(data, variantIdx);
    const rules = tiers[tierIdx]?.guidanceByDoseRules;
    if (!Array.isArray(rules)) throw new Error('This window has no dose rules.');
    if (rules.length <= 1) throw new Error('A window needs at least one dose rule.');
    if (ruleIdx < 0 || ruleIdx >= rules.length) throw new Error('No such dose rule.');
    rules.splice(ruleIdx, 1);
    return next;
}
