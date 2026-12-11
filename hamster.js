/*
 * 大脸颊仓鼠 · 程序化模型（第三版，按参考照片逐项对齐）
 * 白色“豆子”：两只腮帮子 + 中间的白色口鼻，连成一整团；焦糖色圆头坐在上面，颜色止于眼睛下沿。
 * 眼睛是竖长胶囊，嘴是粗粗的八字小胡子，张嘴时下面是 U 形大嘴和粉色舌头。
 * 形体由带符号距离场 (SDF) 平滑并集而成，沿球面射线求交生成网格，五官贴合表面，距离场烘焙柔和阴影。
 * 浏览器：HamsterModel(THREE)；Node：require('./hamster.js')(THREE)。y 向上，z 朝前，脚底 y = 0，总高约 2。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.HamsterModel = factory;
})(typeof self !== 'undefined' ? self : this, function (THREE) {
  'use strict';

  const COLORS = {
    white: 0xfffcf9,   // 奶白羊毛毡
    tan: 0xf8d7b7,     // 焦糖米色头（照片取色）
    tanDeep: 0xecbe91, // 头顶、耳朵略深
    blush: 0xf7aeb5,   // 腮红
    feature: 0x612724, // 眼睛、鼻子、胡子：酒红棕（照片取色）
    tongue: 0xf3a0a6,  // 张嘴里面的粉色
    overall: 0x585254, // 背带裤：暖深灰（照片取色）
    button: 0xc9ccd1   // 纽扣
  };

  // 可调参数（单位：模型总高约 2）
  const P = {
    headY: 1.44, headZ: 0.02, headRx: 0.6, headRy: 0.42, headRz: 0.5, headP: 2.1, headTaper: 0.06,
    cheekX: 0.61, cheekY: 1.07, cheekZ: -0.1, cheekRx: 0.58, cheekRy: 0.54, cheekRyB: 0.48, cheekRz: 0.62, cheekP: 2.0, cheekPB: 2.2, cheekBackTrim: 0.3,
    muzY: 1.02, muzZ: 0.12, muzRx: 0.5, muzRy: 0.34, muzRz: 0.44,
    backY: 1.242, backZ: -0.274, backRx: 0.66, backRy: 0.497, backRz: 0.42,
    neckK: 0.4, neckSink: 0.03, neckFront: 0.0, neckLow: 0.25,
    kHead: 0.15, kBean: 0.16, kCheeks: 0.35,
    tanFrontY: 1.285, tanBackY: 1.18, tanBump: 0.11, tanBumpW: 0.14,
    eyeX: 0.19, eyeY: 1.41, eyeW: 0.048, eyeH: 0.123, eyeD: 0.028,
    noseY: 1.28, noseW: 0.054, noseH: 0.035,
    mouthW: 0.214, mouthTop: 1.2, mouthBot: 1.118, mouthR: 0.021,
    openW: 0.105, openH: 0.29,
    blushX: 0.78, blushY: 1.29, blushR: 0.25, blushA: 0.5,
    earX: 0.425, earY: 1.69, earZ: -0.02, earR: 0.2, earTilt: 0.36, earThick: 0.9, earDish: 0.1,
    torsoY: 0.45, torsoRx: 0.43, torsoRy: 0.34, torsoRz: 0.42, torsoP: 2.2,
    armX: 0.4, armY: 0.58, armZ: 0.1, armRx: 0.135, armRy: 0.185, armRz: 0.13, armRot: 0.05,
    legX: 0.235, legR: 0.165,
    ovTop: 0.57, ovBackTop: 0.55, ovHem: 0.22, strapX: 0.33, strapW: 0.042, ovThick: 0.14
  };

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;

  function sdEll(x, y, z, cx, cy, cz, rx, ry, rz) {
    const px = (x - cx) / rx, py = (y - cy) / ry, pz = (z - cz) / rz;
    const k0 = Math.hypot(px, py, pz);
    const k1 = Math.hypot(px / rx, py / ry, pz / rz);
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
  }
  function sdSuper(x, y, z, cx, cy, cz, rx, ry, rz, p) {
    const ax = Math.abs((x - cx) / rx), ay = Math.abs((y - cy) / ry), az = Math.abs((z - cz) / rz);
    const k = Math.pow(Math.pow(ax, p) + Math.pow(ay, p) + Math.pow(az, p), 1 / p);
    return (k - 1) * Math.min(rx, ry, rz);
  }
  function smin(a, b, k) {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.min(a, b) - h * h * k * 0.25;
  }

  // ---------- 形体 ----------
  function headShape(p, cheek) {
    const c = cheek;
    const cx = p.cheekX * (0.6 + 0.4 * c), crx = p.cheekRx * c, cry = p.cheekRy * (0.75 + 0.25 * c), crz = p.cheekRz * (0.8 + 0.2 * c);
    const cryB = (p.cheekRyB || p.cheekRy) * (0.75 + 0.25 * c); // 腮帮子下半部更扁
    const parts = (x, y, z) => {
      const tp = 1 - p.headTaper * (1 - smooth(p.headY - p.headRy, p.headY, y));
      const dh0 = sdSuper(x / tp, y, z, 0, p.headY, p.headZ, p.headRx, p.headRy, p.headRz, p.headP);
      // 后脑勺：让背面是一整块宽的焦糖色圆顶
      const db = sdEll(x, y, z, 0, p.backY, p.backZ, p.backRx, p.backRy, p.backRz);
      const dh = smin(dh0, db, 0.12);
      // 上下半部平滑过渡，避免中间出现一道折痕
      const tlo = smooth(p.cheekY + 0.12, p.cheekY - 0.12, y), ry = cry + (cryB - cry) * tlo, cp = p.cheekP + ((p.cheekPB || p.cheekP) - p.cheekP) * tlo;
      // 腮帮子后下方往里收：从上方侧后看（图 3）下沿不鼓出来，正面最宽那一圈不受影响
      const bt = (p.cheekBackTrim || 0) * smooth(p.cheekZ + 0.05, p.cheekZ - 0.35, z) * smooth(p.cheekY + 0.1, p.cheekY - 0.3, y);
      const kx = 1 / (1 - bt);
      const dl = sdSuper(-cx + (x + cx) * kx, y, z, -cx, p.cheekY, p.cheekZ, crx, ry, crz, cp) / kx;
      const dr = sdSuper(cx + (x - cx) * kx, y, z, cx, p.cheekY, p.cheekZ, crx, ry, crz, cp) / kx;
      const dm = sdEll(x, y, z, 0, p.muzY, p.muzZ, p.muzRx, p.muzRy, p.muzRz);
      // 两个腮帮子在后脑下方平滑地连成一片，不留中缝
      return [dh, smin(smin(dl, dr, p.kCheeks), dm, p.kBean)];
    };
    const sdf = (x, y, z) => { const q = parts(x, y, z); return smin(q[0], q[1], p.kHead); };
    return { sdf, parts, ck: { cx, cy: p.cheekY, cz: p.cheekZ, rx: crx, ry: cry, rz: crz }, center: [0, 1.25, 0], rmax: cx + crx + 0.6 };
  }
  const torsoSDF = p => (x, y, z) => smin(
    sdSuper(x, y, z, 0, p.torsoY, 0, p.torsoRx, p.torsoRy, p.torsoRz, p.torsoP),
    sdEll(x, y, z, 0, p.torsoY + 0.27, 0, p.torsoRx * 0.75, 0.25, p.torsoRz * 0.78), 0.15);

  // 背带裤区域（身体局部坐标）
  function overallMaskFn(p) {
    return (x, y, z) => {
      const top = mix(p.ovBackTop, p.ovTop, smooth(-0.12, 0.12, z));
      const shorts = y < top && y > p.ovHem;
      const strap = Math.abs(Math.abs(x) - p.strapX) < p.strapW && y >= top && y < 1.2;
      return shorts || strap;
    };
  }

  // ---------- 射线求交 ----------
  function trace(sdf, ox, oy, oz, dx, dy, dz, tmax) {
    let t = tmax;
    for (let i = 0; i < 220; i++) {
      const d = sdf(ox + dx * t, oy + dy * t, oz + dz * t);
      if (Math.abs(d) < 5e-5) break;
      t -= d * 0.8;
      if (t < 0) { t = 0; break; }
    }
    return t;
  }
  function gradient(sdf, x, y, z) {
    const e = 0.0025;
    const nx = sdf(x + e, y, z) - sdf(x - e, y, z);
    const ny = sdf(x, y + e, z) - sdf(x, y - e, z);
    const nz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  }
  function surfaceFront(sdf, x, y, zStart) {
    let z = zStart;
    for (let i = 0; i < 300; i++) { const d = sdf(x, y, z); if (Math.abs(d) < 1e-5) break; z -= d * 0.8; }
    const g = gradient(sdf, x, y, z);
    return { x, y, z, n: new THREE.Vector3(g[0], g[1], g[2]) };
  }

  // paint(x,y,z) -> [r,g,b,furMask]; offset 可为函数 (y) => 外扩量
  function blobGeometry(sdf, center, rmax, wSeg, hSeg, paint, offset) {
    const n = (wSeg + 1) * (hSeg + 1);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), fur = new Float32Array(n), base = new Float32Array(n * 3);
    let k = 0;
    for (let j = 0; j <= hSeg; j++) {
      const th = j / hSeg * Math.PI;
      for (let i = 0; i <= wSeg; i++) {
        const ph = i / wSeg * Math.PI * 2;
        const dx = Math.sin(th) * Math.sin(ph), dy = Math.cos(th), dz = Math.sin(th) * Math.cos(ph);
        const t = trace(sdf, center[0], center[1], center[2], dx, dy, dz, rmax);
        let x = center[0] + dx * t, y = center[1] + dy * t, z = center[2] + dz * t;
        const g = gradient(sdf, x, y, z);
        const c = paint ? paint(x, y, z) : [1, 1, 1, 1];
        base[k * 3] = x; base[k * 3 + 1] = y; base[k * 3 + 2] = z;
        const off = typeof offset === 'function' ? offset(x, y, z) : (offset || 0);
        if (off) { x += g[0] * off; y += g[1] * off; z += g[2] * off; }
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        nor[k * 3] = g[0]; nor[k * 3 + 1] = g[1]; nor[k * 3 + 2] = g[2];
        col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
        fur[k] = c[3];
        k++;
      }
    }
    const idx = [];
    for (let j = 0; j < hSeg; j++) for (let i = 0; i < wSeg; i++) {
      const a = j * (wSeg + 1) + i, b = a + wSeg + 1;
      if (j !== 0) idx.push(a, b, a + 1);
      if (j !== hSeg - 1) idx.push(b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('fur', new THREE.BufferAttribute(fur, 1));
    if (offset) geo.setAttribute('basePos', new THREE.BufferAttribute(base, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    return geo;
  }

  // 把一个以 (0,0) 为中心、z 为厚度方向的几何体贴到脸上 (cx, cy)，返回以贴合中心为原点的几何体与中心点
  function conform(geo, sdf, cx, cy, lift) {
    const c = surfaceFront(sdf, cx, cy, 1.8);
    const center = new THREE.Vector3(c.x, c.y, c.z).addScaledVector(c.n, lift);
    const P_ = geo.attributes.position;
    for (let i = 0; i < P_.count; i++) {
      const x = P_.getX(i), y = P_.getY(i), z = P_.getZ(i);
      const s = surfaceFront(sdf, cx + x, cy + y, 1.8);
      P_.setXYZ(i, s.x + s.n.x * (z + lift) - center.x, s.y + s.n.y * (z + lift) - center.y, s.z + s.n.z * (z + lift) - center.z);
    }
    geo.computeVertexNormals();
    return center;
  }

  const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  const lerp3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

  // ---------- 组装 ----------
  function build(opts) {
    const o = Object.assign({ cheek: 1, quality: 1, outfit: true }, opts || {});
    const p = Object.assign({}, P, o.P || {});
    const q = o.quality;
    const W = rgb(COLORS.white), T = rgb(COLORS.tan), TD = rgb(COLORS.tanDeep), B = rgb(COLORS.blush);
    const head = headShape(p, o.cheek);
    const ck = head.ck;
    const torso = torsoSDF(p);
    const ovMask = overallMaskFn(p);
    const furry = [], solids = [];

    const root = new THREE.Group(); root.name = 'Hamster';
    const bodyG = new THREE.Group(); bodyG.name = 'Body'; root.add(bodyG);
    const NECK = 0.62;
    const headPivot = new THREE.Group(); headPivot.name = 'Head'; headPivot.position.set(0, NECK, 0); root.add(headPivot);
    const headG = new THREE.Group(); headG.position.set(0, -NECK, 0); headPivot.add(headG);

    const blushPts = [-1, 1].map(s => {
      const bx = s * p.blushX * (0.6 + 0.4 * o.cheek);
      const sp = surfaceFront(head.sdf, bx, p.blushY, 1.8);
      return [sp.x, sp.y, sp.z];
    });

    // 头 + 腮帮子 + 白口鼻
    const headPaint = (x, y, z) => {
      const [dh, db] = head.parts(x, y, z);
      const cut = mix(p.tanFrontY + p.tanBump * Math.exp(-Math.pow(x / p.tanBumpW, 2)), p.tanBackY, smooth(0.22, -0.18, z));
      const tw = smooth(-0.03, 0.022, db - dh) * smooth(cut - 0.018, cut + 0.018, y);
      let c = lerp3(W, T, tw);
      c = lerp3(c, TD, tw * smooth(1.66, 1.92, y) * 0.55);
      for (const bp of blushPts) {
        const d = Math.hypot((x - bp[0]) * 0.85, (y - bp[1]) * 1.15, z - bp[2]);
        c = lerp3(c, B, smooth(p.blushR, p.blushR * 0.15, d) * p.blushA * (1 - tw));
      }
      let m = 1 - 0.55 * smooth(0.25, 0.45, z) * smooth(0.6, 0.2, Math.abs(x));
      if (z > 0.2) {
        const de = Math.hypot(Math.max(Math.abs(Math.abs(x) - p.eyeX) - p.eyeW * 0.3, 0), Math.max(Math.abs(y - p.eyeY) - p.eyeH * 0.6, 0));
        const dm = Math.hypot(Math.max(Math.abs(x) - p.mouthW - 0.02, 0), Math.max(Math.abs(y - (p.mouthTop + p.mouthBot) / 2) - 0.1, 0));
        const oyc = p.mouthTop - 0.06 - p.openH / 2;
        const du = Math.hypot(Math.max(Math.abs(x) - p.openW - 0.02, 0), Math.max(Math.abs(y - oyc) - p.openH / 2 - 0.02, 0));
        m *= 0.3 + 0.7 * smooth(0.03, 0.07, de) * smooth(0.0, 0.04, Math.min(dm, du));
      }
      return [c[0], c[1], c[2], m];
    };
    const headGeo = blobGeometry(head.sdf, head.center, head.rmax, Math.round(240 * q), Math.round(160 * q), headPaint);
    furry.push({ name: 'Head_Cheeks', geometry: headGeo, parent: headG });

    // 后颈填充：背面让后脑勺、腮帮子和身体连成一整团（跟着头动，藏在两者里面，只在凹缝处露出）
    if (p.neckK > 0) {
      const sh = p.neckSink;
      const hp = (x, y, z) => head.sdf(x, y, z) + sh + 0.5 * smooth(0.95, 1.22, y) + 0.5 * smooth(p.neckFront - 0.2, p.neckFront + 0.1, z);
      const tp = (x, y, z) => torso(x, y, z) + sh + 0.5 * smooth(p.neckLow + 0.2, p.neckLow, y) + 0.5 * smooth(p.neckFront - 0.2, p.neckFront + 0.1, z);
      const fill = (x, y, z) => smin(hp(x, y, z), tp(x, y, z), p.neckK);
      const fillGeo = blobGeometry(fill, [0, 0.8, -0.18], 1.05, Math.round(150 * q), Math.round(100 * q), () => [W[0], W[1], W[2], 1]);
      furry.push({ name: 'Neck_Fill', geometry: fillGeo, parent: headG });
    }

    // 身体
    const bodyGeo = blobGeometry(torso, [0, 0.42, 0], 1.0, Math.round(140 * q), Math.round(96 * q), () => [W[0], W[1], W[2], 1]);
    furry.push({ name: 'Body', geometry: bodyGeo, parent: bodyG, body: true });

    // 背带裤：身体外扩的薄壳，下摆略微外张
    const overallGeo = blobGeometry(torso, [0, 0.42, 0], 1.0, Math.round(180 * q), Math.round(120 * q), null,
      (x, y) => p.ovThick + 0.04 * smooth(0.42, 0.2, y));
    const overall = new THREE.Mesh(overallGeo, new THREE.MeshStandardMaterial({ color: COLORS.overall, roughness: 0.85 }));
    overall.name = 'Overalls';
    bodyG.add(overall); solids.push(overall);
    const btnGeo = new THREE.SphereGeometry(1, 20, 12);
    const btnMat = new THREE.MeshStandardMaterial({ color: COLORS.button, roughness: 0.3, metalness: 0.35 });
    const buttons = [];
    for (const s of [-1, 1]) {
      const sp = surfaceFront(torso, s * p.strapX, p.ovTop - 0.045, 1.2);
      const m = new THREE.Mesh(btnGeo, btnMat); m.name = s < 0 ? 'Button_L' : 'Button_R';
      const lift = p.ovThick + 0.04 * smooth(0.42, 0.2, sp.y) + 0.008;
      m.position.set(sp.x + sp.n.x * lift, sp.y + sp.n.y * lift, sp.z + sp.n.z * lift);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), sp.n);
      m.scale.set(0.032, 0.032, 0.014);
      bodyG.add(m); solids.push(m); buttons.push(m);
    }
    overall.visible = o.outfit; buttons.forEach(b => { b.visible = o.outfit; });

    // 胖胖的小手（肩部为枢轴）
    const arms = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.name = s < 0 ? 'Arm_L' : 'Arm_R';
      pivot.position.set(s * (p.armX + (o.outfit ? p.ovThick - 0.02 : 0)), p.armY, p.armZ);
      pivot.rotation.set(-0.25, 0, s * p.armRot);
      const sdf = (x, y, z) => sdEll(x, y, z, 0, -p.armRy * 0.8, 0.02, p.armRx, p.armRy, p.armRz);
      const g = blobGeometry(sdf, [0, -p.armRy * 0.8, 0.02], 0.35, Math.round(48 * q), Math.round(36 * q), () => [W[0], W[1], W[2], 0.8]);
      furry.push({ name: pivot.name + '_Fur', geometry: g, parent: pivot });
      bodyG.add(pivot); arms.push(pivot);
    }

    // 两条短腿 + 脚（髋部为枢轴）
    const feet = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.name = s < 0 ? 'Leg_L' : 'Leg_R';
      pivot.position.set(s * p.legX, 0.26, 0.02);
      const sdf = (x, y, z) => smin(sdEll(x, y, z, 0, -0.1, 0, p.legR, 0.16, p.legR), sdEll(x, y, z, 0, -0.195, 0.07, p.legR * 0.88, 0.068, p.legR * 1.08), 0.08);
      const g = blobGeometry(sdf, [0, -0.12, 0.03], 0.45, Math.round(56 * q), Math.round(40 * q), () => [W[0], W[1], W[2], 0.8]);
      furry.push({ name: pivot.name + '_Fur', geometry: g, parent: pivot });
      bodyG.add(pivot); feet.push(pivot);
    }

    // 圆耳朵
    const ears = [];
    for (const s of [-1, 1]) {
      const pivot = new THREE.Group(); pivot.name = s < 0 ? 'Ear_L' : 'Ear_R';
      pivot.position.set(s * p.earX, p.earY, p.earZ);
      pivot.rotation.set(-0.12, s * 0.25, -s * p.earTilt);
      const r = p.earR;
      const sdf = (x, y, z) => sdEll(x, y, z, 0, r * 0.55, 0, r, r * 0.95, r * p.earThick);
      const g = blobGeometry(sdf, [0, r * 0.55, 0], 0.4, Math.round(56 * q), Math.round(40 * q), (x, y, z) => {
        const w = z > 0 ? smooth(1.0, 0.5, Math.hypot(x / (r * 0.7), (y - r * 0.6) / (r * 0.62))) : 0;
        const c = lerp3(TD, W, w * 0.12);
        return [c[0], c[1], c[2], 0.55];
      });
      const pa = g.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        if (z > 0) pa.setZ(i, z - r * p.earDish * smooth(1.0, 0.35, Math.hypot(x / (r * 0.7), (y - r * 0.6) / (r * 0.62))));
      }
      furry.push({ name: pivot.name + '_Fur', geometry: g, parent: pivot });
      headG.add(pivot); ears.push(pivot);
    }

    // ---------- 五官（贴合脸部曲面） ----------
    const featMat = new THREE.MeshStandardMaterial({ color: COLORS.feature, roughness: 0.92 });
    const eyes = [];
    for (const s of [-1, 1]) {
      const g = new THREE.CapsuleGeometry(p.eyeW, Math.max(0.001, 2 * (p.eyeH - p.eyeW)), 10, 20);
      g.scale(1, 1, p.eyeD / p.eyeW);
      const c = conform(g, head.sdf, s * p.eyeX, p.eyeY, 0.004);
      const m = new THREE.Mesh(g, featMat); m.name = s < 0 ? 'Eye_L' : 'Eye_R';
      m.position.copy(c); headG.add(m); eyes.push(m); solids.push(m);
    }
    // 鼻子：圆角倒三角
    const ns = new THREE.Shape(), w = p.noseW, h = p.noseH;
    ns.moveTo(-w, h * 0.35);
    ns.bezierCurveTo(-w, h * 1.15, w, h * 1.15, w, h * 0.35);
    ns.bezierCurveTo(w, -h * 0.45, w * 0.35, -h, 0, -h);
    ns.bezierCurveTo(-w * 0.35, -h, -w, -h * 0.45, -w, h * 0.35);
    const ng = new THREE.ExtrudeGeometry(ns, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.014, bevelSegments: 5, curveSegments: 16 });
    ng.translate(0, 0, -0.003);
    const nc = conform(ng, head.sdf, 0, p.noseY, 0.004);
    const nose = new THREE.Mesh(ng, featMat); nose.name = 'Nose'; nose.position.copy(nc);
    headG.add(nose); solids.push(nose);

    // 八字小胡子
    const lift = 0.006, rad = p.mouthR;
    const onFace = (x, y) => { const s = surfaceFront(head.sdf, x, y, 1.8); return new THREE.Vector3(s.x + s.n.x * lift, s.y + s.n.y * lift, s.z + s.n.z * lift); };
    const MW = p.mouthW, MT = p.mouthTop, MB = p.mouthBot;
    const half = [[0.0, MB + 0.058], [0.04, MB + 0.02], [0.095, MB], [MW * 0.66, MB + 0.008], [MW * 0.9, MB + 0.04], [MW, MT - 0.03], [MW - 0.012, MT + 0.002], [MW - 0.04, MT - 0.004]];
    const mustache = new THREE.Group(); mustache.name = 'Mustache';
    const capGeo = new THREE.SphereGeometry(rad, 14, 10);
    for (const s of [-1, 1]) {
      const pts = half.map(([x, y]) => onFace(s * x, y));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, rad, 12, false), featMat);
      tube.name = 'Mustache_' + (s < 0 ? 'L' : 'R');
      mustache.add(tube); solids.push(tube);
      for (const e of [pts[0], pts[pts.length - 1]]) {
        const cap = new THREE.Mesh(capGeo, featMat); cap.position.copy(e); cap.name = 'Mustache_Cap';
        mustache.add(cap); solids.push(cap);
      }
    }
    headG.add(mustache);

    // U 形张嘴：酒红描边 + 粉色口腔
    const mouthOpen = new THREE.Group(); mouthOpen.name = 'Mouth_Open';
    const oy = MT - 0.06, OW = p.openW, OH = p.openH, cyB = oy - OH + OW;
    // 粗描边：沿 U 形一圈的管子
    const ring = [];
    for (let i = 0; i <= 8; i++) ring.push([-OW, oy - (oy - cyB) * i / 8]);
    for (let i = 1; i < 24; i++) { const a = Math.PI + Math.PI * i / 24; ring.push([OW * Math.cos(a), cyB + OW * Math.sin(a)]); }
    for (let i = 0; i <= 8; i++) ring.push([OW, cyB + (oy - cyB) * i / 8]);
    for (let i = 1; i < 8; i++) ring.push([OW - 2 * OW * i / 8, oy + 0.012 * Math.sin(Math.PI * i / 8)]);
    const om = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ring.map(([x, y]) => onFace(x, y)), true), 160, 0.017, 10, true), featMat);
    om.name = 'Mouth_Outline';
    // 粉色口腔：细分网格贴合曲面
    const fill = new THREE.PlaneGeometry(2 * OW, OH + 0.02, 20, 32);
    fill.translate(0, oy - OH / 2 + 0.01, 0);
    const fp = fill.attributes.position, fi = fill.index.array, keepF = [];
    const inside = (x, y) => y > oy + 0.012 ? false : (y >= cyB ? Math.abs(x) <= OW : Math.hypot(x, y - cyB) <= OW);
    for (let i = 0; i < fi.length; i += 3) {
      let x = 0, y = 0;
      for (let k = 0; k < 3; k++) { x += fp.getX(fi[i + k]); y += fp.getY(fi[i + k]); }
      if (inside(x / 3, y / 3)) keepF.push(fi[i], fi[i + 1], fi[i + 2]);
    }
    fill.setIndex(keepF);
    for (let i = 0; i < fp.count; i++) {
      const s2 = surfaceFront(head.sdf, fp.getX(i), fp.getY(i), 1.8);
      fp.setXYZ(i, s2.x + s2.n.x * 0.01, s2.y + s2.n.y * 0.01, s2.z + s2.n.z * 0.01);
    }
    fill.computeVertexNormals();
    const tongueMat = new THREE.MeshStandardMaterial({ color: COLORS.tongue, roughness: 0.6 });
    const im = new THREE.Mesh(fill, tongueMat); im.name = 'Mouth_Tongue';
    mouthOpen.add(om, im); solids.push(om, im);
    mouthOpen.visible = false;
    headG.add(mouthOpen);

    for (const f of furry) f.parent.userData.furName = f.name;
    bakeAO(root, head, torso, furry, overall, arms, feet, ears, p);

    return {
      root, body: bodyG, head: headPivot, headInner: headG, arms, feet, ears, eyes, nose,
      mustache, mouthOpen, overall, buttons, furry, solids, cheek: ck, params: p, outfit: o.outfit,
      dispose() { root.traverse(m => { if (m.isMesh) m.geometry.dispose(); }); }
    };
  }

  // ---------- 距离场烘焙柔和阴影（写入顶点色） ----------
  function bakeAO(root, head, torso, furry, overall, arms, feet, ears, p) {
    root.updateMatrixWorld(true);
    const ctr = (obj, x, y, z) => obj.localToWorld(new THREE.Vector3(x, y, z));
    const A = arms.map(a => ctr(a, 0, -p.armRy * 0.8, 0.02)), F = feet.map(f => ctr(f, 0, -0.12, 0.03)), E = ears.map(e => ctr(e, 0, p.earR * 0.55, 0));
    const world = (x, y, z) => {
      let d = Math.min(head.sdf(x, y, z), torso(x, y, z), y + 0.18);
      for (const c of A) d = Math.min(d, sdEll(x, y, z, c.x, c.y, c.z, p.armRx, p.armRy, p.armRz));
      for (const c of F) d = Math.min(d, sdEll(x, y, z, c.x, c.y, c.z, p.legR, 0.15, p.legR));
      for (const c of E) d = Math.min(d, sdEll(x, y, z, c.x, c.y, c.z, p.earR, p.earR * 0.95, p.earR * 0.5));
      return d;
    };
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const bake = (geo, obj, floor) => {
      const P_ = geo.attributes.basePos || geo.attributes.position, N = geo.attributes.normal, C = geo.attributes.color;
      const M = obj.matrixWorld;
      for (let i = 0; i < P_.count; i++) {
        v.fromBufferAttribute(P_, i).applyMatrix4(M);
        n.fromBufferAttribute(N, i).transformDirection(M);
        let occ = 0, w = 1;
        for (let k = 1; k <= 5; k++) {
          const h = 0.025 + 0.05 * k;
          occ += (h - world(v.x + n.x * h, v.y + n.y * h, v.z + n.z * h)) * w;
          w *= 0.7;
        }
        const ao = clamp(1 - occ * 1.5, 0, 1);
        const f = mix(floor, 1, Math.pow(ao, 0.8));
        C.setXYZ(i, C.getX(i) * f, C.getY(i) * f, C.getZ(i) * f);
      }
      C.needsUpdate = true;
    };
    for (const f of furry) bake(f.geometry, f.parent, 0.5);
    bake(overall.geometry, overall.parent, 0.45);
  }

  // ---------- 导出：标准 PBR 材质的静止模型 ----------
  // 腮帮子变形（和网页里着色器的公式一致），导出成两个形变目标：
  // CheekLift = 蹦跳时腮帮子往上甩 0.14（图 2），CheekPuff = 走路时腮帮子鼓起 6%（图 4 再配 CheekLift 0.57）
  const CHEEK_LIFT = 0.14, CHEEK_PUFF = 0.06;
  const cheekWeight = x => smooth(0.3, 0.85, Math.abs(x));
  function addCheekMorphs(g, mesh) {
    const pa = g.attributes.position, n = pa.count;
    const lift = new Float32Array(n * 3), puff = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = pa.getX(i), w = cheekWeight(x);
      lift[i * 3 + 1] = CHEEK_LIFT * w;
      puff[i * 3] = x * CHEEK_PUFF * w;
    }
    g.morphAttributes.position = [new THREE.BufferAttribute(lift, 3), new THREE.BufferAttribute(puff, 3)];
    g.morphTargetsRelative = true;
    mesh.updateMorphTargets();
    mesh.morphTargetDictionary = { CheekLift: 0, CheekPuff: 1 };
    mesh.morphTargetInfluences = [0, 0];
  }

  function exportGroup(opts) {
    const model = build(opts);
    const lin = hex => new THREE.Color(hex).convertSRGBToLinear();
    const toLin = c => c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    const furMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }); furMat.name = 'Fur';
    for (const f of model.furry) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', f.geometry.attributes.position.clone());
      g.setAttribute('normal', f.geometry.attributes.normal.clone());
      g.setAttribute('color', new THREE.BufferAttribute(f.geometry.attributes.color.array.slice().map(toLin), 3));
      let index = Array.from(f.geometry.index.array);
      if (f.body && model.outfit) {
        // 穿背带裤时，身体被裤子盖住的部分不导出
        const mask = overallMaskFn(model.params), pa = f.geometry.attributes.position, keep = [];
        for (let i = 0; i < index.length; i += 3) {
          let x = 0, y = 0, z = 0;
          for (let k = 0; k < 3; k++) { x += pa.getX(index[i + k]); y += pa.getY(index[i + k]); z += pa.getZ(index[i + k]); }
          if (!mask(x / 3, y / 3, z / 3)) keep.push(index[i], index[i + 1], index[i + 2]);
        }
        index = keep;
      }
      g.setIndex(index);
      const m = new THREE.Mesh(g, furMat); m.name = f.name;
      if (f.name === 'Head_Cheeks' || f.name === 'Neck_Fill') addCheekMorphs(g, m);
      f.parent.add(m);
    }
    if (model.outfit) {
      const ov = new THREE.Color(COLORS.overall), mask = overallMaskFn(model.params);
      const src = model.overall.geometry, bp = src.attributes.basePos, idx = src.index.array, keep = [];
      for (let i = 0; i < idx.length; i += 3) {
        let x = 0, y = 0, z = 0;
        for (let k = 0; k < 3; k++) { x += bp.getX(idx[i + k]); y += bp.getY(idx[i + k]); z += bp.getZ(idx[i + k]); }
        if (mask(x / 3, y / 3, z / 3)) keep.push(idx[i], idx[i + 1], idx[i + 2]);
      }
      const oc = src.attributes.color.array.slice();
      for (let i = 0; i < oc.length; i += 3) { oc[i] = toLin(oc[i] * ov.r); oc[i + 1] = toLin(oc[i + 1] * ov.g); oc[i + 2] = toLin(oc[i + 2] * ov.b); }
      const og = new THREE.BufferGeometry();
      og.setAttribute('position', src.attributes.position.clone()); og.setAttribute('normal', src.attributes.normal.clone());
      og.setAttribute('color', new THREE.BufferAttribute(oc, 3));
      og.setIndex(keep);
      model.overall.geometry = og;
      const ovMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }); ovMat.name = 'Overalls';
      model.overall.material = ovMat;
    } else {
      model.overall.parent.remove(model.overall);
      model.buttons.forEach(b => b.parent.remove(b));
    }
    const seen = new Map();
    model.root.traverse(o => {
      if (!o.isMesh || o.material === furMat || o.material.name === 'Overalls') return;
      const s = o.material;
      if (!seen.has(s)) {
        const m = new THREE.MeshStandardMaterial({ color: lin(s.color.getHex()), roughness: s.roughness != null ? s.roughness : 0.5, metalness: s.metalness || 0 });
        m.name = o.name.split('_')[0];
        seen.set(s, m);
      }
      o.material = seen.get(s);
    });
    return model.root;
  }

  // ---------- 着色器 ----------
  const FUR_VERT = /* glsl */`
    attribute float fur;
    uniform float uLen, uShells, uShell, uDroop, uRimK, uCheekOn;
    uniform vec2 uCheek;
    varying vec3 vBase, vN, vW, vCol;
    varying float vH, vFur, vRim;
    void main(){
      float h = uShell > 0.5 ? (float(gl_InstanceID) + 1.0) / uShells : 0.0;
      // 软腮帮子：蹦跳时往上甩（x = 抬起），走路时鼓起来（y = 鼓度），只作用在脸两侧
      vec3 P0 = position;
      float cw = uCheekOn * smoothstep(0.3, 0.85, abs(P0.x));
      P0.x *= 1.0 + uCheek.y * cw;
      P0.y += uCheek.x * cw;
      // 轮廓处的毛絮更长：羊毛毡边缘那圈柔柔的毛光
      vec3 wn = normalize(mat3(modelMatrix) * normal);
      vec3 wp = (modelMatrix * vec4(P0, 1.0)).xyz;
      float rim = pow(1.0 - abs(dot(wn, normalize(cameraPosition - wp))), 3.0);
      vRim = rim;
      float L = uLen * fur * h * (1.0 + uRimK * rim);
      vec3 p = P0 + normal * L;
      vec4 w = modelMatrix * vec4(p, 1.0);
      w.y -= uDroop * L * h;
      vW = w.xyz;
      vN = normalize(mat3(modelMatrix) * normal);
      vBase = position; vCol = color; vH = h; vFur = fur;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`;
  const FABRIC_VERT = FUR_VERT.replace('attribute float fur;', 'attribute float fur;\n    attribute vec3 basePos;').replace('vBase = position;', 'vBase = basePos;');
  const LIGHTING = /* glsl */`
    uniform vec3 uLight, uSky, uGround, uSheen;
    vec3 softLight(vec3 albedo, vec3 N, vec3 V){
      float ndl = dot(N, uLight);
      float diff = smoothstep(-0.5, 0.9, ndl);
      // 屋顶/背后的柔光：背面也是亮白色，跟照片里室内灯光一样
      float back = smoothstep(-0.4, 1.0, dot(N, normalize(vec3(-0.25, 0.75, -0.6))));
      diff = max(diff, back * 0.78);
      float up = N.y * 0.5 + 0.5;
      vec3 c = albedo * mix(uGround, uSky, clamp(diff * 0.8 + up * 0.2, 0.0, 1.0));
      float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
      c += uSheen * fres * 0.16 * (0.4 + 0.6 * diff);
      return c;
    }`;
  const maskGLSL = p => `
    bool overall(vec3 q){
      float top = mix(${p.ovBackTop.toFixed(4)}, ${p.ovTop.toFixed(4)}, smoothstep(-0.12, 0.12, q.z));
      bool shorts = q.y < top && q.y > ${p.ovHem.toFixed(4)};
      bool strap = abs(abs(q.x) - ${p.strapX.toFixed(4)}) < ${p.strapW.toFixed(4)} && q.y >= top && q.y < 1.2;
      return shorts || strap;
    }`;
  const FUR_FRAG = (p = P) => /* glsl */`
    uniform float uDensity, uBody, uOutfit;
    varying vec3 vBase, vN, vW, vCol;
    varying float vH, vFur, vRim;
    ${LIGHTING}
    float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
    float vnoise(vec3 x){
      vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
    }
    ${maskGLSL(p)}
    void main(){
      float n = vnoise(vBase * uDensity) * 0.65 + vnoise(vBase * uDensity * 2.3 + 11.0) * 0.35;
      float a = 1.0;
      if (vH > 0.0) {
        if (uBody > 0.5 && uOutfit > 0.5 && overall(vBase)) discard;
        float th = vH * mix(0.75, 0.5, vRim);
        a = smoothstep(th, th + 0.3, n) * (1.0 - vH * vH) * vFur * mix(0.85, 0.7, vRim);
        if (a < 0.015) discard;
      }
      vec3 N = normalize(vN);
      vec3 V = normalize(cameraPosition - vW);
      if (dot(N, V) < 0.0) N = -N;
      vec3 c = softLight(vCol, N, V);
      float grain = vnoise(vBase * uDensity * 1.9 + 3.7) * 0.6 + vnoise(vBase * uDensity * 0.45) * 0.4;
      c *= mix(0.97, 1.03, vH) * (0.94 + 0.1 * grain);
      gl_FragColor = vec4(c, a);
      #include <encodings_fragment>
    }`;
  const FABRIC_FRAG = (p = P) => /* glsl */`
    uniform vec3 uColor;
    varying vec3 vBase, vN, vW, vCol;
    varying float vH, vFur;
    ${LIGHTING}
    ${maskGLSL(p)}
    void main(){
      if (!overall(vBase)) discard;
      vec3 N = normalize(vN);
      vec3 V = normalize(cameraPosition - vW);
      float felt = 0.97 + 0.03 * sin(vBase.x * 400.0 + sin(vBase.y * 300.0) * 2.0);
      vec3 c = softLight(uColor * vCol, N, V) * felt;
      gl_FragColor = vec4(c, 1.0);
      #include <encodings_fragment>
    }`;

  return { COLORS, P, build, exportGroup, overallMaskFn, FUR_VERT, FABRIC_VERT, FUR_FRAG, FABRIC_FRAG };
});
