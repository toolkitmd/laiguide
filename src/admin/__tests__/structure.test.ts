// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
    renderForm,
    collectFormData,
    getActiveTabLabel,
    addWindow,
    removeWindow,
    addDoseRule,
    removeDoseRule,
} from '../forms/index';
import { validateMedJson } from '../validate';
import type { RawMedJson } from '../types';

function loadMed(name: string): RawMedJson {
    return JSON.parse(
        readFileSync(resolve(__dirname, `../../meds/${name}.json`), 'utf8'),
    ) as RawMedJson;
}

function makeMed(): RawMedJson {
    return {
        displayName: 'Test Med',
        optgroupLabel: 'Antipsychotics',
        guidance: {
            late: {
                variants: [
                    {
                        key: 'a',
                        tiers: [
                            { maxDays: 30, guidance: { idealSteps: ['One'] } },
                            { maxDays: 60, guidance: { idealSteps: ['Two'] } },
                            { maxDays: null, guidance: { idealSteps: ['Last'] } },
                        ],
                    },
                    { key: 'b', sameAs: 'a' },
                    {
                        key: 'c',
                        tiers: [
                            {
                                maxDays: 40,
                                guidanceByDoseRules: [
                                    { doses: ['100'], guidance: { idealSteps: ['Low'] } },
                                    { doses: ['200'], guidance: { idealSteps: ['High'] } },
                                ],
                            },
                            { maxDays: null, guidance: { idealSteps: ['Consult'] } },
                        ],
                    },
                ],
            },
        },
    };
}

const tiers = (d: RawMedJson, v: number) => d.guidance.late.variants[v].tiers!;

describe('addWindow', () => {
    it('inserts before the open-ended window, leaves the original untouched', () => {
        const med = makeMed();
        const before = structuredClone(med);
        const { data, tierIdx } = addWindow(med, 0);
        expect(tierIdx).toBe(2);
        expect(tiers(data, 0).map((t) => t.maxDays)).toEqual([30, 60, null, null]);
        expect(tiers(data, 0)[3].guidance?.idealSteps).toEqual(['Last']);
        expect(med).toEqual(before);
    });

    it('appends when there is no open-ended window', () => {
        const med = makeMed();
        tiers(med, 0)[2].maxDays = 90;
        const { data, tierIdx } = addWindow(med, 0);
        expect(tierIdx).toBe(3);
        expect(tiers(data, 0).length).toBe(4);
    });

    it('uses dose rules when the scenario already uses them', () => {
        const { data, tierIdx } = addWindow(makeMed(), 2);
        expect(tiers(data, 2)[tierIdx].guidanceByDoseRules).toHaveLength(1);
        expect(tiers(data, 2)[tierIdx].guidance).toBeUndefined();
    });

    it('refuses a "same as" scenario', () => {
        expect(() => addWindow(makeMed(), 1)).toThrow();
    });

    it('cannot be saved until the new window is filled in', () => {
        const { data } = addWindow(makeMed(), 0);
        const res = validateMedJson(data);
        expect(res.ok).toBe(false);
    });
});

describe('removeWindow', () => {
    it('removes the chosen window', () => {
        const data = removeWindow(makeMed(), 0, 1);
        expect(tiers(data, 0).map((t) => t.maxDays)).toEqual([30, null]);
    });

    it('keeps at least one window', () => {
        let d = removeWindow(makeMed(), 0, 0);
        d = removeWindow(d, 0, 0);
        expect(() => removeWindow(d, 0, 0)).toThrow();
    });
});

describe('addDoseRule / removeDoseRule', () => {
    it('adds a blank dose rule at the end', () => {
        const data = addDoseRule(makeMed(), 2, 0);
        const rules = tiers(data, 2)[0].guidanceByDoseRules!;
        expect(rules).toHaveLength(3);
        expect(rules[2]).toEqual({ doses: [''], guidance: { idealSteps: [''] } });
    });

    it('refuses a window without dose rules', () => {
        expect(() => addDoseRule(makeMed(), 2, 1)).toThrow();
    });

    it('removes the chosen dose rule and keeps at least one', () => {
        const data = removeDoseRule(makeMed(), 2, 0, 0);
        expect(tiers(data, 2)[0].guidanceByDoseRules!.map((r) => r.doses)).toEqual([['200']]);
        expect(() => removeDoseRule(data, 2, 0, 0)).toThrow();
    });
});

describe('admin form buttons', () => {
    let container: HTMLDivElement;
    beforeEach(() => {
        container = document.createElement('div');
        document.body.innerHTML = '';
        document.body.appendChild(container);
    });

    function events(name: string): unknown[] {
        const got: unknown[] = [];
        container.addEventListener(name, (e) => got.push((e as CustomEvent).detail));
        return got;
    }

    it('shows one Add Window button per scenario that has its own windows', () => {
        renderForm(container, makeMed());
        expect(container.querySelectorAll('.add-window-btn')).toHaveLength(2);
    });

    it('Add Window reports its scenario', () => {
        renderForm(container, makeMed());
        const got = events('addwindow');
        container.querySelectorAll<HTMLButtonElement>('.add-window-btn')[1].click();
        expect(got).toEqual([{ variantIdx: 2 }]);
    });

    it('Remove on a window reports its position and does not collapse it', () => {
        renderForm(container, makeMed());
        const got = events('removewindow');
        const tier = container
            .querySelectorAll<HTMLElement>('.variant-block')[0]
            .querySelectorAll<HTMLElement>('.tier-block')[1];
        const wasCollapsed = tier.classList.contains('collapsed');
        tier.querySelector<HTMLButtonElement>('.tier-header .remove-small-btn')!.click();
        expect(got).toEqual([{ variantIdx: 0, tierIdx: 1 }]);
        expect(tier.classList.contains('collapsed')).toBe(wasCollapsed);
    });

    it('a scenario with one window has no Remove on it', () => {
        const med = makeMed();
        med.guidance.late.variants[0].tiers = [{ maxDays: null, guidance: { idealSteps: ['x'] } }];
        renderForm(container, med);
        const first = container.querySelectorAll<HTMLElement>('.variant-block')[0];
        expect(first.querySelector('.tier-header .remove-small-btn')).toBeNull();
    });

    it('dose rule buttons report their position', () => {
        renderForm(container, makeMed());
        const adds = events('adddoserule');
        const removes = events('removedoserule');
        const rules = container.querySelector<HTMLElement>('.dose-rules-container')!;
        rules.querySelector<HTMLButtonElement>('.add-dose-rule-btn')!.click();
        rules
            .querySelectorAll<HTMLElement>('.dose-rule-block')[1]
            .querySelector<HTMLButtonElement>('.remove-small-btn')!
            .click();
        expect(adds).toEqual([{ variantIdx: 2, tierIdx: 0 }]);
        expect(removes).toEqual([{ variantIdx: 2, tierIdx: 0, ruleIdx: 1 }]);
    });

    it('a new window is labelled as needing a ceiling', () => {
        renderForm(container, addWindow(makeMed(), 0).data);
        const labels = Array.from(
            container
                .querySelectorAll<HTMLElement>('.variant-block')[0]
                .querySelectorAll('.tier-label-text'),
        ).map((l) => l.textContent);
        expect(labels[2]).toBe('Window 3: enter a Days Overdue Ceiling');
        expect(labels[3]).toBe('Window 4: beyond all time windows');
    });

    it('re-rendering stays on the tab that was open', () => {
        renderForm(container, makeMed());
        container
            .querySelectorAll<HTMLButtonElement>('.form-tab-btn')
            .forEach((b) => b.textContent === 'Overdue Guidance' && b.click());
        const tab = getActiveTabLabel(container);
        expect(tab).toBe('Overdue Guidance');
        renderForm(container, makeMed(), [], tab);
        expect(getActiveTabLabel(container)).toBe('Overdue Guidance');
    });
});

/** Drops empty lists: the admin form has always saved missing lists as [], which shows nothing. */
function withoutEmptyLists(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(withoutEmptyLists);
    if (v && typeof v === 'object') {
        return Object.fromEntries(
            Object.entries(v)
                .filter(([, x]) => !(Array.isArray(x) && x.length === 0))
                .map(([k, x]) => [k, withoutEmptyLists(x)]),
        );
    }
    return v;
}

describe('existing medications are unchanged by rendering and collecting the form', () => {
    it('aristada round-trips exactly', () => {
        const container = document.createElement('div');
        const med = loadMed('aristada');
        renderForm(container, med);
        expect(collectFormData(container, med as unknown as Record<string, unknown>)).toEqual(med);
    });

    for (const name of ['invega_sustenna', 'invega_trinza']) {
        it(`${name} (dose rules) keeps all its content`, () => {
            const container = document.createElement('div');
            const med = loadMed(name);
            renderForm(container, med);
            const out = collectFormData(container, med as unknown as Record<string, unknown>);
            expect(withoutEmptyLists(out)).toEqual(withoutEmptyLists(med));
        });
    }
});
