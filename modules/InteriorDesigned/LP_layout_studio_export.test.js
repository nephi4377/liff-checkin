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
});