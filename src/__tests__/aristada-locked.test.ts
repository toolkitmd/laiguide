/**
 * Locks the Aristada guidance as corrected via the admin portal (Dec 2026).
 *
 * These tests pin the exact text and the exact day boundaries a user sees, so
 * that code changes (admin editor, loader, renderer) cannot silently alter it.
 *
 * If the Aristada guidance is intentionally changed again through the admin
 * portal, update the expected values below to match the new clinical content.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MED_REGISTRY } from '../medLoader';
import type { GuidanceResult } from '../interfaces/guidance';
import { localDaysAgo } from './helpers';

const NOT_YET_DUE =
    'The Aristada injection is not yet due. Please consult the guidance on early dosing.';
const NO_SUPP = 'Administer the usual dose as soon as possible. No supplementation required.';
const SUPP_7 =
    'Administer the usual dose as soon as possible. Supplement oral aripiprazole for 7 days **OR** Aristada Initio 675 mg IM once (now or within next few days)';
const SUPP_21 =
    'Administer the usual dose as soon as possible. Supplement oral aripiprazole for 21 days **OR** Aristada Initio 675 mg IM once (now or within next few days)';
const SUPP_NOTIF =
    'Notify provider with patient preference for supplementation and to order medications';

const W441_1 =
    'If earlier than the ordered injection interval (typically 28-30 days), please consult "early administration guidance".  If injection is not early but less than 6 weeks since last administration, please administer usual dose as soon as possible; no supplementation required.\n\nIf injection is late (beyond 28-30 days): Administer the usual dose as soon as possible. No supplementation required.';
const W441_4 = 'Please consult a provider';
const W441_4_NOTIF = 'Notify provider';

const OVER_12_WEEKS =
    'If greater than 12 weeks since last injection but less than 4 months:  \nAdminister the usual dose as soon as possible. Supplement oral aripiprazole for 21 days **OR** Aristada Initio 675 mg IM once (now or within next few days)\n\nIf over 4 months since last injection:  consult provider';
const OVER_12_WEEKS_NOTIF =
    'Notify provider with patient preference for supplementation and to order medications (if less than 4 months); if over 4 months, notify provider for guidance';

type Expected = { idealSteps: string[]; providerNotifications?: string[] };

const notDue: Expected = { idealSteps: [NOT_YET_DUE] };
const noSupp: Expected = { idealSteps: [NO_SUPP] };
const supp7: Expected = { idealSteps: [SUPP_7], providerNotifications: [SUPP_NOTIF] };
const supp21: Expected = { idealSteps: [SUPP_21], providerNotifications: [SUPP_NOTIF] };
const over12: Expected = {
    idealSteps: [OVER_12_WEEKS],
    providerNotifications: [OVER_12_WEEKS_NOTIF],
};

/** [daysSinceLastInjection, expected guidance] — every window's first and last day. */
const CASES: Record<string, Array<[number, Expected]>> = {
    '441': [
        [1, { idealSteps: [W441_1] }],
        [42, { idealSteps: [W441_1] }],
        [43, supp7],
        [49, supp7],
        [50, supp21],
        [120, supp21],
        [121, { idealSteps: [W441_4], providerNotifications: [W441_4_NOTIF] }],
        [365, { idealSteps: [W441_4], providerNotifications: [W441_4_NOTIF] }],
    ],
    '662': [
        [1, notDue],
        [27, notDue],
        [28, noSupp],
        [56, noSupp],
        [57, supp7],
        [84, supp7],
        [85, over12],
        [365, over12],
    ],
    '1064': [
        [1, notDue],
        [53, notDue],
        [54, noSupp],
        [70, noSupp],
        [71, supp7],
        [84, supp7],
        [85, over12],
        [365, over12],
    ],
};
// 882 mg shares 662 mg's guidance ("sameAs": "662").
CASES['882'] = CASES['662'];

function guidance(daysSince: number, dose: string): GuidanceResult {
    return MED_REGISTRY['aristada'].getLateGuidance({ daysSince, dose }) as GuidanceResult;
}

function check(actual: GuidanceResult, expected: Expected): void {
    expect(actual.idealSteps).toEqual(expected.idealSteps);
    expect(actual.providerNotifications ?? []).toEqual(expected.providerNotifications ?? []);
    expect(actual.pragmaticVariations ?? []).toEqual([]);
}

describe('Aristada locked guidance (Dec 2026 admin correction)', () => {
    describe('overdue guidance at every window boundary', () => {
        for (const [dose, cases] of Object.entries(CASES)) {
            for (const [days, expected] of cases) {
                it(`${dose} mg, day ${days}`, () => check(guidance(days, dose), expected));
            }
        }
    });

    describe('same results when days come from the last-injection date', () => {
        const entry = MED_REGISTRY['aristada'];
        for (const [dose, cases] of Object.entries(CASES)) {
            for (const [days, expected] of cases) {
                it(`${dose} mg, last injection ${days} days ago`, () => {
                    const params = entry.buildLateParams({
                        'last-aristada': localDaysAgo(days),
                        'aristada-dose': dose,
                    });
                    expect(params.daysSince).toBe(days);
                    check(entry.getLateGuidance(params) as GuidanceResult, expected);
                });
            }
        }
    });

    describe('stored data', () => {
        const raw = JSON.parse(
            readFileSync(resolve(__dirname, '../meds/aristada.json'), 'utf8'),
        ) as {
            guidance: {
                early: Record<string, unknown>;
                late: {
                    variants: Array<{
                        key: string;
                        sameAs?: string;
                        tiers?: Array<{ maxDays: number | null }>;
                    }>;
                };
            };
        };
        const variants = raw.guidance.late.variants;

        it('has the four dose scenarios in order', () => {
            expect(variants.map((v) => v.key)).toEqual(['441', '662', '882', '1064']);
        });

        it('882 mg uses 662 mg guidance', () => {
            expect(variants.find((v) => v.key === '882')?.sameAs).toBe('662');
        });

        it('window ceilings (days overdue) are unchanged', () => {
            const ceilings = Object.fromEntries(
                variants.filter((v) => v.tiers).map((v) => [v.key, v.tiers!.map((t) => t.maxDays)]),
            );
            expect(ceilings).toEqual({
                '441': [42, 49, 120, null],
                '662': [27, 56, 84, null],
                '1064': [53, 70, 84, null],
            });
        });

        it('early administration settings are unchanged', () => {
            expect(raw.guidance.early).toEqual({ daysBeforeDue: 2, minDays: 21, guidanceNote: [] });
        });
    });
});
