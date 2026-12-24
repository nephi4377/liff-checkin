import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
    resolveFixtureDisplayCategory,
    resolveFixtureDisplayHeightCm,
    resolveFixtureDisplayBaseYCm,
    buildFixtureMeshGroup,
} from './LP_3D_furniture.js';

describe('resolveFixtureDisplayCategory', () => {
    it('依名稱與群組分辨家具類別', () => {
        expect(resolveFixtureDisplayCategory({ data: { name: '開門高衣櫃' } }, 'cabinet')).toBe('wardrobe');
        expect(resolveFixtureDisplayCategory({ data: { name: '電視櫃' } }, 'cabinet')).toBe('tvCabinet');
        expect(resolveFixtureDisplayCategory({ data: { name: 'L型沙發' } }, 'cabinet')).toBe('sofa');
        expect(resolveFixtureDisplayCategory({ data: { name: '6尺床' } }, 'cabinet')).toBe('bed');
        expect(resolveFixtureDisplayCategory({ data: { name: '流理臺' } }, 'cabinet')).toBe('kitchen');
        expect(resolveFixtureDisplayCategory({ data: { name: '房門' } }, 'door')).toBe('door');
        expect(resolveFixtureDisplayCategory({ data: { name: '半腰鞋櫃' } }, 'cabinet')).toBe('shoeCabinet');
        expect(resolveFixtureDisplayCategory({ data: { name: '高鞋櫃' } }, 'cabinet')).toBe('shoeCabinet');
        expect(resolveFixtureDisplayCategory({ data: { name: '高櫃(D60)' } }, 'cabinet')).toBe('tallCabinet');
        expect(resolveFixtureDisplayCategory({ data: { name: '吊櫃' } }, 'cabinet')).toBe('wallCabinet');
        expect(resolveFixtureDisplayCategory({ data: { name: '電器櫃(D60)' } }, 'cabinet')).toBe('cabinet');
        expect(resolveFixtureDisplayCategory({ data: { name: '窗邊櫃' } }, 'cabinet')).toBe('cabinet');
    });
});

describe('resolveFixtureDisplayHeightCm', () => {
    it('衣櫃與床使用類別預設高度', () => {
        expect(resolveFixtureDisplayHeightCm('wardrobe', {}, 90)).toBe(240);
        expect(resolveFixtureDisplayHeightCm('bed', {}, 90)).toBe(45);
        expect(resolveFixtureDisplayHeightCm('cabinet', { data: { height: 120 } }, 90)).toBe(120);
    });

    it('系統櫃依櫃種分開高度', () => {
        expect(resolveFixtureDisplayHeightCm('cabinet', { data: { name: '電器櫃(D60)' } }, 90)).toBe(90);
        expect(resolveFixtureDisplayHeightCm('shoeCabinet', { data: { name: '半腰鞋櫃' } }, 90)).toBe(110);
        expect(resolveFixtureDisplayHeightCm('shoeCabinet', { data: { name: '高鞋櫃' } }, 90)).toBe(180);
        expect(resolveFixtureDisplayHeightCm('tallCabinet', { data: { name: '高櫃(D60)' } }, 90)).toBe(240);
        expect(resolveFixtureDisplayHeightCm('wardrobe', { data: { name: '開門衣櫃' } }, 90)).toBe(240);
        expect(resolveFixtureDisplayHeightCm('wallCabinet', { data: { name: '吊櫃' } }, 90)).toBe(70);
        expect(resolveFixtureDisplayBaseYCm('wallCabinet')).toBe(145);
        expect(resolveFixtureDisplayBaseYCm('cabinet')).toBe(0);
    });
});

describe('buildFixtureMeshGroup', () => {
    it('系統櫃有門片與櫃頂，不是單一方塊', () => {
        const group = buildFixtureMeshGroup(THREE, {
            displayCategory: 'cabinet',
            widthCm: 120,
            depthCm: 55,
            heightCm: 90,
            baseYCm: 0,
            label: '電器櫃(D60)',
        });
        let meshCount = 0;
        let hasBody = false;
        let hasTop = false;
        group.traverse((obj) => {
            if (!obj.isMesh) return;
            meshCount += 1;
            if (obj.userData?.lp3dCabinetBody) hasBody = true;
            if (obj.userData?.lp3dCabinetTop) hasTop = true;
        });
        expect(meshCount).toBeGreaterThan(6);
        expect(hasBody).toBe(true);
        expect(hasTop).toBe(true);
    });
});
