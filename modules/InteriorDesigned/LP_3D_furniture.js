/**
 * 櫃體／家具類別與簡化 3D 造型（Three.js mesh group）
 */

/** @typedef {'wardrobe'|'tvCabinet'|'kitchen'|'bed'|'sofa'|'desk'|'bathroom'|'appliance'|'cabinet'|'shoeCabinet'|'tallCabinet'|'wallCabinet'|'door'|'window'|'wallSegment'} FixtureDisplayCategory */

export const LP_3D_CATEGORY_COLORS = {
    wardrobe: 0x7c3aed,
    tvCabinet: 0x334155,
    kitchen: 0xea580c,
    bed: 0xfbbf24,
    sofa: 0x65a30d,
    desk: 0x2563eb,
    bathroom: 0x06b6d4,
    appliance: 0x71717a,
    cabinet: 0xb45309,
    shoeCabinet: 0x9a3412,
    tallCabinet: 0x92400e,
    wallCabinet: 0xc2410c,
    door: 0x78350f,
    window: 0x38bdf8,
    wallSegment: 0x475569,
};

const SYSTEM_CABINET_CATEGORIES = new Set([
    'cabinet',
    'wardrobe',
    'shoeCabinet',
    'tallCabinet',
    'wallCabinet',
]);

/**
 * @param {{ data?: { name?: string, group?: string } }} cab
 * @param {'wallSegment'|'door'|'window'|'cabinet'} kind
 * @returns {FixtureDisplayCategory}
 */
export function resolveFixtureDisplayCategory(cab, kind) {
    if (kind === 'wallSegment') return 'wallSegment';
    if (kind === 'door') return 'door';
    if (kind === 'window') return 'window';
    const name = String(cab?.data?.name || '');
    const group = String(cab?.data?.group || '');
    const hay = `${name} ${group}`;
    if (/衣櫃|衣櫥|衣帽|衣櫃/.test(hay)) return 'wardrobe';
    if (/電視/.test(hay)) return 'tvCabinet';
    if (/沙發/.test(hay)) return 'sofa';
    if (/床/.test(hay) && !/床頭櫃/.test(hay)) return 'bed';
    if (/書桌|辦公桌|餐桌|茶几/.test(hay)) return 'desk';
    if (/廚|中島|流理|爐台|水槽|廚具|廚房/.test(hay)) return 'kitchen';
    if (/馬桶|浴缸|淋浴|洗手台|洗手臺/.test(hay)) return 'bathroom';
    if (/冰箱|洗衣|烘衣|洗碗|微波/.test(hay)) return 'appliance';
    if (/吊櫃/.test(hay)) return 'wallCabinet';
    if (/鞋櫃/.test(hay)) return 'shoeCabinet';
    if (/高櫃/.test(hay)) return 'tallCabinet';
    if (/系統櫃|收納|矮櫃|高櫃|櫃/.test(hay)) return 'cabinet';
    return 'cabinet';
}

/**
 * @param {FixtureDisplayCategory} category
 * @param {{ data?: { height?: number } }} cab
 * @param {number} defaultCabinetH
 */
export function resolveFixtureDisplayHeightCm(category, cab, defaultCabinetH) {
    const custom = cab?.data?.height;
    if (custom > 0) return custom;
    const name = String(cab?.data?.name || '');
    switch (category) {
        case 'wardrobe': return 240;
        case 'tallCabinet': return 240;
        case 'shoeCabinet': return /高鞋櫃/.test(name) ? 180 : 110;
        case 'wallCabinet': return 70;
        case 'kitchen': return 90;
        case 'bed': return 45;
        case 'sofa': return 85;
        case 'desk': return 75;
        case 'tvCabinet': return 50;
        case 'bathroom': return 85;
        case 'appliance': return 90;
        default: return defaultCabinetH;
    }
}

/**
 * 吊櫃離地；其餘落地櫃從地板起算。
 * @param {FixtureDisplayCategory} category
 */
export function resolveFixtureDisplayBaseYCm(category) {
    if (category === 'wallCabinet') return 145;
    return 0;
}

function mat(THREE, color, opts = {}) {
    return new THREE.MeshStandardMaterial({
        color,
        roughness: opts.roughness ?? 0.72,
        metalness: opts.metalness ?? 0.06,
        transparent: opts.transparent ?? false,
        opacity: opts.opacity ?? 1,
    });
}

function addBox(group, THREE, w, h, d, material, y, zOff = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(0, y + h / 2, zOff);
    group.add(m);
    return m;
}

function addBoxAt(group, THREE, w, h, d, material, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y + h / 2, z);
    group.add(m);
    return m;
}

/**
 * 俯視貼地門／窗標記（立體 mesh 在斜視／walk 時顯示）
 * @param {typeof import('three')} THREE
 * @param {THREE.Group} group
 * @param {{ displayCategory?: string, widthCm: number, depthCm: number }} fix
 */
export function attachDoorWindowPlanMarker(THREE, group, fix) {
    const cat = fix.displayCategory;
    if (cat !== 'door' && cat !== 'window') return;
    const w = fix.widthCm;
    const d = fix.depthCm;
    const color = LP_3D_CATEGORY_COLORS[cat] ?? LP_3D_CATEGORY_COLORS.door;
    const material = new THREE.MeshBasicMaterial({
        color,
        transparent: cat === 'window',
        opacity: cat === 'window' ? 0.55 : 0.92,
    });
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.92, 1.8, Math.max(d, 6)),
        material,
    );
    mesh.position.set(0, 1.0, 0);
    mesh.renderOrder = 7;
    mesh.visible = false;
    mesh.userData.lp3dPlanMarker = true;
    group.add(mesh);
}

/**
 * @param {typeof import('three')} THREE
 * @param {object} fix — descriptor fixture（含 displayCategory）
 */
export function buildFixtureMeshGroup(THREE, fix) {
    const group = new THREE.Group();
    const cat = fix.displayCategory || 'cabinet';
    const w = fix.widthCm;
    const d = fix.depthCm;
    const h = fix.heightCm;
    const base = fix.baseYCm;

    if (cat === 'door') {
        const leaf = mat(THREE, LP_3D_CATEGORY_COLORS.door);
        const leafMesh = addBox(
            group,
            THREE,
            w * 0.94,
            h * 0.98,
            Math.max(d * 0.55, 3),
            leaf,
            base,
            0,
        );
        leafMesh.userData.lp3dDoorLeaf = true;
        return group;
    }

    if (cat === 'window') {
        const depth = Math.max(d, 4);
        const sill = mat(THREE, 0xe7e5e4);
        addBoxAt(group, THREE, w, 4, depth, sill, 0, base - 2, 0);
        const glass = mat(THREE, LP_3D_CATEGORY_COLORS.window, {
            roughness: 0.15,
            metalness: 0.2,
            transparent: true,
            opacity: 0.45,
        });
        const glassDepth = Math.max(depth * 0.35, 2);
        addBoxAt(group, THREE, w * 0.9, h * 0.88, glassDepth, glass, 0, base + h * 0.06, 0);
        const frame = mat(THREE, 0x94a3b8);
        const fw = Math.max(2, Math.min(w * 0.08, 8));
        addBoxAt(group, THREE, fw, h, depth, frame, -w / 2 + fw / 2, base, 0);
        addBoxAt(group, THREE, fw, h, depth, frame, w / 2 - fw / 2, base, 0);
        addBoxAt(group, THREE, w, fw, depth, frame, 0, base + h - fw / 2, 0);
        return group;
    }

    if (cat === 'bed') {
        const frameC = mat(THREE, 0x92400e);
        const mattressC = mat(THREE, LP_3D_CATEGORY_COLORS.bed);
        const frameH = Math.min(28, h * 0.45);
        const matH = h - frameH;
        addBox(group, THREE, w, frameH, d, frameC, base);
        addBox(group, THREE, w * 0.96, matH, d * 0.96, mattressC, base + frameH);
        const pillow = mat(THREE, 0xfef9c3);
        addBox(group, THREE, w * 0.22, matH * 0.35, d * 0.18, pillow, base + frameH + matH * 0.55, -d * 0.32);
        return group;
    }

    if (cat === 'sofa') {
        const fabric = mat(THREE, LP_3D_CATEGORY_COLORS.sofa);
        const seatH = h * 0.42;
        const backH = h * 0.58;
        addBox(group, THREE, w, seatH, d * 0.85, fabric, base);
        addBox(group, THREE, w, backH, d * 0.22, fabric, base + seatH * 0.35, -d * 0.36);
        const arm = mat(THREE, 0x4d7c0f);
        addBox(group, THREE, d * 0.18, h * 0.75, d * 0.85, arm, base, -w / 2 + d * 0.09);
        addBox(group, THREE, d * 0.18, h * 0.75, d * 0.85, arm, base, w / 2 - d * 0.09);
        return group;
    }

    if (SYSTEM_CABINET_CATEGORIES.has(cat)) {
        return buildSystemCabinetMesh(THREE, group, fix, cat);
    }

    if (cat === 'kitchen') {
        const carcass = mat(THREE, 0xf5f5f4);
        const front = mat(THREE, LP_3D_CATEGORY_COLORS.kitchen);
        const top = mat(THREE, 0x78716c, { roughness: 0.35 });
        const bodyH = h * 0.88;
        addBox(group, THREE, w, bodyH, d, carcass, base);
        addBox(group, THREE, w * 0.98, bodyH * 0.96, 2, front, base + bodyH * 0.02, d / 2 - 1);
        addBox(group, THREE, w, 3, d * 1.02, top, base + bodyH);
        return group;
    }

    if (cat === 'tvCabinet') {
        const body = mat(THREE, LP_3D_CATEGORY_COLORS.tvCabinet);
        addBox(group, THREE, w, h, d, body, base);
        const screen = mat(THREE, 0x0f172a, { roughness: 0.2, metalness: 0.3 });
        addBox(group, THREE, w * 0.7, h * 1.6, 3, screen, base + h + h * 0.5, -d * 0.15);
        return group;
    }

    if (cat === 'desk') {
        const top = mat(THREE, 0xd6d3d1);
        const leg = mat(THREE, LP_3D_CATEGORY_COLORS.desk);
        const topH = Math.max(4, h * 0.08);
        addBox(group, THREE, w, topH, d, top, base + h - topH);
        const legW = Math.max(4, w * 0.06);
        const legH = h - topH;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
            const legMesh = new THREE.Mesh(new THREE.BoxGeometry(legW, legH, legW), leg);
            legMesh.position.set(sx * (w / 2 - legW), base + legH / 2, sz * (d / 2 - legW));
            group.add(legMesh);
        }
        return group;
    }

    const color = LP_3D_CATEGORY_COLORS[cat] ?? LP_3D_CATEGORY_COLORS.cabinet;
    const body = new THREE.MeshBasicMaterial({ color });
    const mesh = addBox(group, THREE, w, h, d, body, base);
    mesh.renderOrder = 3;
    const topCap = new THREE.Mesh(
        new THREE.BoxGeometry(w, 6, d),
        new THREE.MeshBasicMaterial({ color }),
    );
    topCap.position.set(0, base + h - 3, 0);
    topCap.renderOrder = 8;
    topCap.userData.lp3dCabinetTop = true;
    group.add(topCap);
    const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x3f1f08 });
    const edges = new THREE.LineSegments(edgeGeo, edgeMat);
    edges.position.set(0, base + h / 2, 0);
    edges.renderOrder = 6;
    group.add(edges);
    mesh.userData.lp3dCabinetBody = true;
    return group;
}

function doorColumnCount(widthCm) {
    if (widthCm < 70) return 1;
    if (widthCm >= 200) return 3;
    return 2;
}

function doorRowCount(cat, heightCm, label) {
    if (cat === 'shoeCabinet') return /高鞋櫃/.test(String(label || '')) || heightCm >= 160 ? 3 : 2;
    if (cat === 'wardrobe' || cat === 'tallCabinet') return 2;
    return 1;
}

function cabinetPalette(cat) {
    if (cat === 'wardrobe') {
        return {
            carcass: 0x6d28d9,
            door: 0x5b21b6,
            side: 0x4c1d95,
            kick: 0x3b0764,
            top: LP_3D_CATEGORY_COLORS.wardrobe,
            handle: 0xe9d5ff,
            edge: 0x2e1065,
            hanging: false,
            topUnlit: false,
        };
    }
    if (cat === 'shoeCabinet') {
        return {
            carcass: 0x7c2d12,
            door: 0x9a3412,
            side: 0x6c2a12,
            kick: 0x431407,
            top: LP_3D_CATEGORY_COLORS.shoeCabinet,
            handle: 0xfed7aa,
            edge: 0x431407,
            hanging: false,
            topUnlit: true,
        };
    }
    if (cat === 'tallCabinet') {
        return {
            carcass: 0x78350f,
            door: 0x92400e,
            side: 0x6b2f0c,
            kick: 0x451a03,
            top: LP_3D_CATEGORY_COLORS.tallCabinet,
            handle: 0xfde68a,
            edge: 0x451a03,
            hanging: false,
            topUnlit: true,
        };
    }
    if (cat === 'wallCabinet') {
        return {
            carcass: 0x9a3412,
            door: 0xc2410c,
            side: 0x7c2d12,
            kick: 0x7c2d12,
            top: LP_3D_CATEGORY_COLORS.wallCabinet,
            handle: 0xffedd5,
            edge: 0x7c2d12,
            hanging: true,
            topUnlit: true,
        };
    }
    return {
        carcass: 0x9a4a0a,
        door: 0xb45309,
        side: 0x8a3f08,
        kick: 0x5b2a08,
        top: LP_3D_CATEGORY_COLORS.cabinet,
        handle: 0xfde68a,
        edge: 0x3f1f08,
        hanging: false,
        topUnlit: true,
    };
}

/**
 * 系統櫃：踢腳、側板、門片、把手，避免只剩一整塊方塊。
 * 矮櫃頂面維持原本櫃體色，俯視取樣測試才不會誤判。
 */
function buildSystemCabinetMesh(THREE, group, fix, cat) {
    const w = fix.widthCm;
    const d = fix.depthCm;
    const h = fix.heightCm;
    const base = fix.baseYCm;
    const pal = cabinetPalette(cat);
    const hanging = pal.hanging;
    const kickH = hanging ? 0 : Math.min(8, Math.max(5, h * 0.08));
    const topH = Math.min(4, Math.max(2.4, h * 0.03));
    const bodyH = Math.max(8, h - kickH - topH);
    const carcassD = Math.max(4, d - 1.8);
    const sideT = Math.max(1.6, Math.min(2.6, w * 0.035));

    const carcassMat = mat(THREE, pal.carcass, { roughness: 0.62 });
    const doorMat = mat(THREE, pal.door, { roughness: 0.48 });
    const sideMat = mat(THREE, pal.side, { roughness: 0.58 });
    const kickMat = mat(THREE, pal.kick, { roughness: 0.8 });
    const handleMat = mat(THREE, pal.handle, { roughness: 0.28, metalness: 0.45 });
    const topMat = pal.topUnlit
        ? new THREE.MeshBasicMaterial({ color: pal.top })
        : mat(THREE, pal.top, { roughness: 0.5 });

    if (kickH > 0) {
        addBox(group, THREE, w * 0.9, kickH, Math.max(4, d * 0.82), kickMat, base, -d * 0.04);
    }

    const body = addBoxAt(group, THREE, w - 0.4, bodyH, carcassD, carcassMat, 0, base + kickH, -0.7);
    body.userData.lp3dCabinetBody = true;
    body.renderOrder = 3;

    addBoxAt(group, THREE, sideT, bodyH, d, sideMat, -w / 2 + sideT / 2, base + kickH, 0);
    addBoxAt(group, THREE, sideT, bodyH, d, sideMat, w / 2 - sideT / 2, base + kickH, 0);

    const topCap = addBox(group, THREE, w, topH, d, topMat, base + h - topH);
    topCap.renderOrder = 8;
    topCap.userData.lp3dCabinetTop = true;

    const cols = doorColumnCount(w);
    const rows = doorRowCount(cat, h, fix.label);
    const gap = Math.max(1.1, Math.min(2.2, w * 0.018));
    const innerW = Math.max(8, w - sideT * 2);
    const doorBandH = Math.max(6, bodyH - gap * 2);
    const doorW = (innerW - gap * (cols + 1)) / cols;
    const doorH = (doorBandH - gap * (rows - 1)) / rows;
    const doorZ = d / 2 - 0.7;
    const doorStartX = -innerW / 2 + gap + doorW / 2;
    const doorStartY = base + kickH + gap;

    for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
            const dx = doorStartX + c * (doorW + gap);
            const dy = doorStartY + r * (doorH + gap);
            addBoxAt(group, THREE, Math.max(4, doorW), Math.max(4, doorH), 1.6, doorMat, dx, dy, doorZ);
            const handleH = Math.min(12, Math.max(5, doorH * 0.18));
            const handleX = dx + (c === 0 && cols > 1 ? doorW * 0.32 : -doorW * 0.32);
            addBoxAt(
                group,
                THREE,
                1.3,
                handleH,
                1.4,
                handleMat,
                handleX,
                dy + doorH * 0.42,
                doorZ + 1.1,
            );
        }
    }

    if (cat === 'shoeCabinet' || cat === 'tallCabinet' || cat === 'wardrobe') {
        const rail = mat(THREE, pal.side, { roughness: 0.55 });
        addBoxAt(group, THREE, innerW, 1.4, 1.8, rail, 0, base + kickH + bodyH * (rows === 2 ? 0.28 : 0.5), doorZ - 0.2);
    }

    const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(w, h, d));
    const edges = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: pal.edge }));
    edges.position.set(0, base + h / 2, 0);
    edges.renderOrder = 6;
    group.add(edges);
    return group;
}

/**
 * @param {typeof import('three')} THREE
 * @param {string} text
 */
/**
 * @param {typeof import('three')} THREE
 * @param {string} text
 * @param {number} [accentHex]
 */
export function createLabelSprite(THREE, text, accentHex = 0xb45309) {
    const label = String(text || '').slice(0, 24);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const fontSize = 30;
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    const metrics = ctx.measureText(label);
    const pad = 14;
    canvas.width = Math.ceil(metrics.width + pad * 2);
    canvas.height = fontSize + pad * 2;
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    const accent = `#${(accentHex >>> 0).toString(16).padStart(6, '0')}`;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    const r = 8;
    const w = canvas.width;
    const h = canvas.height;
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, r);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, pad, fontSize + pad / 2 - 2);

    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    const matSprite = new THREE.SpriteMaterial({
        map: tex,
        depthTest: false,
        transparent: true,
        sizeAttenuation: true,
    });
    const sprite = new THREE.Sprite(matSprite);
    sprite.scale.set(1, 1, 1);
    sprite.renderOrder = 999;
    sprite.userData.lp3dCabinetLabel = true;
    return sprite;
}
