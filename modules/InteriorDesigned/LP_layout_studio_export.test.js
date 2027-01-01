import { describe, expect, it } from 'vitest';
import {
    extractLayoutStudioExtras,
    mergeLayoutStudioExtrasIntoExport,
    LP_LAYOUT_STUDIO_EXTRA_KEYS,
} from './LP_core.js';

describe('Layout JSON v17 studio extras round-trip', () => {
    it('extracts only fields present on import', () => {
        const imported = {
            version: '2.0',
            placedCabinets: [],
            roomHeightCm: 280,
            background: { position: { x: 0, y: 0 }, scale: 1, opacity: 42 },
        };
        const extras = extractLayoutStudioExtras(imported);
        expect(extras.roomHeightCm).toBe(280);
        expect(extras.backgroundOpacity).toBe(42);
        expect(extras.quoteExtras).toBeUndefined();
        expect(extras.snapEnabled).toBeUndefined();
    });

    it('re-exports imported v17 fields without injecting defaults', () => {
        const v17Like = {
            version: '2.0',
            placedCabinets: [{ id: 'a', x: 1, y: 2 }],
            quoteExtras: [{ id: 'q1', label: '測試加列' }],
            roomHeightCm: 300,
            wallFinish: 'matte_paint',
            counterFinish: 'quartz_white',
            lightingMood: 'warm_evening',
            snapEnabled: false,
            background: { position: { x: 0, y: 0 }, scale: 1, src: '', opacity: 55 },
        };
        const extras = extractLayoutStudioExtras(v17Like);
        const formalBase = {
            version: '2.0',
            placedCabinets: v17Like.placedCabinets,
            background: { position: { x: 0, y: 0 }, scale: 1, src: '' },
        };
        const exported = mergeLayoutStudioExtrasIntoExport(formalBase, extras);
        for (const key of LP_LAYOUT_STUDIO_EXTRA_KEYS) {
            expect(exported[key]).toEqual(v17Like[key]);
        }
        expect(exported.background.opacity).toBe(55);
    });

    it('formal-only JSON stays free of studio keys', () => {
        const base = {
            version: '2.0',
            placedCabinets: [],
            background: { position: { x: 0, y: 0 }, scale: 1, src: '' },
        };
        const exported = mergeLayoutStudioExtrasIntoExport(base, {});
        for (const key of LP_LAYOUT_STUDIO_EXTRA_KEYS) {
            expect(Object.prototype.hasOwnProperty.call(exported, key)).toBe(false);
        }
        expect(exported.background.opacity).toBeUndefined();
    });

    const formalBase = () => ({
        version: '2.0',
        placedCabinets: [{ id: 'a', x: 1, y: 2 }],
        background: { position: { x: 0, y: 0 }, scale: 1, src: '' },
    });

    const v17Import = () => ({
        version: '2.0',
        placedCabinets: [{ id: 'a', x: 1, y: 2 }],
        quoteExtras: [{ id: 'q1', label: '路徑探針' }],
        roomHeightCm: 292,
        wallFinish: 'eggshell',
        counterFinish: 'wood_oak',
        lightingMood: 'cool_day',
        snapEnabled: true,
        background: { position: { x: 0, y: 0 }, scale: 1, src: '', opacity: 61 },
    });

    /** 與 saveLayout / ZIP / autoSave 共用 merge，僅 envelope 欄位不同 */
    const EXPORT_PATHS = [
        ['saveLayout 下載', {}],
        ['ZIP 佈局 JSON', {}],
        ['localStorage 自動備份', { timestampMs: true, prettyTime: true }],
    ];

    for (const [pathLabel, envelope] of EXPORT_PATHS) {
        it(`${pathLabel}：export → 再 import 保留 v17 欄位`, () => {
            const imported = v17Import();
            const extras = extractLayoutStudioExtras(imported);
            const base = formalBase();
            if (envelope.timestampMs) base.timestamp = Date.now();
            if (envelope.prettyTime) base.prettyTime = 'fixture-time';
            const exported = mergeLayoutStudioExtrasIntoExport(base, extras);
            const roundTripExtras = extractLayoutStudioExtras(exported);
            for (const key of LP_LAYOUT_STUDIO_EXTRA_KEYS) {
                if (imported[key] !== undefined) {
                    expect(exported[key]).toEqual(imported[key]);
                    expect(roundTripExtras[key]).toEqual(imported[key]);
                }
            }
            expect(exported.background.opacity).toBe(61);
            expect(roundTripExtras.backgroundOpacity).toBe(61);
        });
    }
});