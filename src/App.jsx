import { useRef, useState, useEffect, useCallback } from "react";

const MECHS = [
  { id: "strider", name: "오리온", weaponType: "dual_blaster", color: "#4F9DDE", style: "어썰트 (균형)",
    hp: 100, speed: 2.6, fireRate: 220, bulletDamage: 10, passiveText: "재장전 속도 20% 단축", hasSkill: false },
  { id: "talon", name: "헤르메스", weaponType: "twin_blade", color: "#E3556B", style: "어쌔신 (스피드)",
    hp: 80, speed: 3.4, fireRate: 170, bulletDamage: 7, passiveText: null, hasSkill: true,
    skillName: "돌진 베기", skillCooldown: 6000 },
  { id: "aegis", name: "아틀라스", weaponType: "orb_emitter", color: "#4FBE8C", style: "서포터 (수비)",
    hp: 95, speed: 2.4, fireRate: 300, bulletDamage: 14, passiveText: null, hasSkill: true,
    skillName: "에너지 장벽", skillCooldown: 8000 },
  { id: "bulwark", name: "콜로서스", weaponType: "heavy_cannon", color: "#C98A3E", style: "탱크 (생존)",
    hp: 140, speed: 2.0, fireRate: 380, bulletDamage: 20, passiveText: "체력 20%↑ 및 서서히 자동 회복", hasSkill: false },
];

const ENEMY_TYPES = {
  drone: { hp: 16, speed: 1.05, color: "#E3556B", weight: 0.42 },
  turret: { hp: 24, speed: 0, color: "#C98A3E", weight: 0.28 },
  scout: { hp: 12, speed: 1.7, color: "#B47FE0", weight: 0.3 },
};

const DIFFICULTIES = [
  { id: "easy", label: "하", desc: "가볍게 즐기기", enemyHpMul: 0.55, enemySpeedMul: 0.75, spawnMul: 1.7, dmgMul: 0.55, bossHpMul: 0.6 },
  { id: "normal", label: "중", desc: "표준 난이도", enemyHpMul: 0.75, enemySpeedMul: 0.85, spawnMul: 1.3, dmgMul: 0.75, bossHpMul: 0.8 },
  { id: "hard", label: "상", desc: "도전적인 전투", enemyHpMul: 1.05, enemySpeedMul: 1.0, spawnMul: 0.95, dmgMul: 1.0, bossHpMul: 1.05 },
];

const UI = {
  bg: "#14171B",
  panel: "#1B1F24",
  panelBorder: "#333A42",
  amber: "#E8A93E",
  amberDim: "#8C6A2A",
  red: "#E1483F",
  text: "#E7EAEE",
  textMuted: "#7C858F",
};

const ARENA_W = 360;
const ARENA_H = 640;
const STAGE_DURATION = 60;
const MAX_CONCURRENT = 6;
const BASE_BOSS_HP = 280;
const AIM_DEADZONE = 6;

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function rand(min, max) { return min + Math.random() * (max - min); }
function clipAngular(size) {
  return `polygon(${size}px 0, 100% 0, 100% calc(100% - ${size}px), calc(100% - ${size}px) 100%, 0 100%, 0 ${size}px)`;
}

function buildCityscape() {
  const buildings = [];
  let x = 0;
  while (x < ARENA_W) {
    const w = rand(24, 52), h = rand(60, 220);
    const cols = Math.max(1, Math.floor(w / 10));
    const rows = Math.max(1, Math.floor(h / 14));
    const windows = [];
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) if (Math.random() < 0.55) windows.push({ c, r });
    buildings.push({ x, w, h, cols, rows, windows, hue: Math.random() < 0.5 ? "#5FE0E8" : "#E36BC9" });
    x += w + rand(2, 8);
  }
  return buildings;
}

export default function MicroMech() {
  const [screen, setScreen] = useState("select");
  const [selectedMech, setSelectedMech] = useState(MECHS[0]);
  const [difficulty, setDifficulty] = useState(DIFFICULTIES[1]);
  const [hud, setHud] = useState({
    hp: 100, maxHp: 100, stageIndex: 1, stageLabel: "STAGE 1", timeLeft: STAGE_DURATION,
    skillReady: true, status: "playing", shieldActive: false, bossHp: 0, bossMaxHp: 0, phase: "stage",
  });

  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const stateRef = useRef(null);
  const joystickRef = useRef({
    move: { active: false, id: null, baseX: 0, baseY: 0, curX: 0, curY: 0 },
    aim: { active: false, id: null, baseX: 0, baseY: 0, curX: 0, curY: 0 },
  });
  const mouseZoneRef = useRef(null);

  const goDifficulty = (mech) => { setSelectedMech(mech); setScreen("difficulty"); };

  const startGame = (diff) => {
    setDifficulty(diff);
    stateRef.current = {
      mech: selectedMech, diff,
      player: { x: ARENA_W / 2, y: ARENA_H / 2, hp: selectedMech.hp, maxHp: selectedMech.hp,
        facingX: 0, facingY: -1, lastFire: 0, dashUntil: 0, dashVX: 0, dashVY: 0, blasterToggle: false },
      enemies: [], bullets: [], enemyBullets: [],
      lastSpawn: 0, skillCooldownUntil: 0, shieldUntil: 0,
      stageIndex: 1, phase: "stage", stageStart: performance.now(),
      transitionUntil: 0, boss: null,
      status: "playing",
      buildings: buildCityscape(),
      lights: Array.from({ length: 6 }, () => ({ x: rand(0, ARENA_W), y: rand(0, ARENA_H * 0.4), speed: rand(0.15, 0.4) })),
      particles: [],
    };
    setScreen("playing");
  };

  const spawnEnemy = useCallback((now) => {
    const s = stateRef.current;
    if (!s || s.phase !== "stage") return;
    if (s.enemies.length >= MAX_CONCURRENT) return;
    const diff = s.diff;
    const stageMul = 1 + (s.stageIndex - 1) * 0.2;
    const roll = Math.random();
    let type = "drone", acc = 0;
    for (const [k, v] of Object.entries(ENEMY_TYPES)) { acc += v.weight; if (roll <= acc) { type = k; break; } }
    const def = ENEMY_TYPES[type];
    const edge = Math.floor(Math.random() * 4);
    let x, y;
    if (edge === 0) { x = rand(20, ARENA_W - 20); y = type === "turret" ? rand(40, 70) : -20; }
    else if (edge === 2) { x = rand(20, ARENA_W - 20); y = type === "turret" ? ARENA_H - rand(40, 70) : ARENA_H + 20; }
    else if (edge === 1) { x = type === "turret" ? ARENA_W - rand(40, 70) : ARENA_W + 20; y = rand(20, ARENA_H - 20); }
    else { x = type === "turret" ? rand(40, 70) : -20; y = rand(20, ARENA_H - 20); }
    s.enemies.push({
      id: `${now}-${Math.random()}`, type, x, y,
      hp: def.hp * diff.enemyHpMul * stageMul, maxHp: def.hp * diff.enemyHpMul * stageMul,
      speed: def.speed * diff.enemySpeedMul * (1 + (s.stageIndex - 1) * 0.08),
      lastShot: now, shotInterval: type === "turret" ? rand(1200, 1800) : rand(1600, 2200),
      angle: 0, weavePhase: Math.random() * Math.PI * 2,
    });
  }, []);

  const spawnBoss = (now) => {
    const s = stateRef.current;
    s.boss = { x: ARENA_W / 2, y: 120, vx: 0.6,
      hp: BASE_BOSS_HP * s.diff.bossHpMul, maxHp: BASE_BOSS_HP * s.diff.bossHpMul,
      lastRing: now, lastShell: now, ringInterval: 2600, shellInterval: 1500 };
  };

  const fireSkill = () => {
    const s = stateRef.current;
    if (!s || s.status !== "playing") return;
    const mech = s.mech;
    if (!mech.hasSkill) return;
    const now = performance.now();
    if (now < s.skillCooldownUntil) return;
    s.skillCooldownUntil = now + mech.skillCooldown;
    if (mech.id === "talon") {
      const p = s.player;
      const mag = Math.hypot(p.facingX, p.facingY) || 1;
      p.dashVX = (p.facingX / mag) * 9; p.dashVY = (p.facingY / mag) * 9; p.dashUntil = now + 260;
    } else if (mech.id === "aegis") { s.shieldUntil = now + 3000; }
  };

  useEffect(() => {
    if (screen !== "playing") return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");

    const loop = (now) => {
      const s = stateRef.current;
      if (!s) return;
      const diff = s.diff;

      if (s.status === "playing") {
        const p = updatePlayer(s, s.mech, now);

        if (s.phase === "stage") {
          if (now - s.lastSpawn > 850 * diff.spawnMul) { spawnEnemy(now); s.lastSpawn = now; }
          const elapsed = (now - s.stageStart) / 1000;
          if (elapsed >= STAGE_DURATION) {
            s.enemies = []; s.enemyBullets = [];
            if (s.stageIndex >= 3) { s.phase = "bossintro"; s.transitionUntil = now + 1600; }
            else { s.phase = "stageclear"; s.transitionUntil = now + 1400; }
          }
        } else if (s.phase === "stageclear") {
          if (now >= s.transitionUntil) { s.stageIndex += 1; s.stageStart = now; s.phase = "stage"; }
        } else if (s.phase === "bossintro") {
          if (now >= s.transitionUntil) { spawnBoss(now); s.phase = "boss"; }
        } else if (s.phase === "boss" && s.boss) {
          const boss = s.boss;
          boss.x += boss.vx;
          if (boss.x < 70 || boss.x > ARENA_W - 70) boss.vx *= -1;
          if (now - boss.lastRing > boss.ringInterval) {
            const count = 12;
            for (let i = 0; i < count; i++) {
              const a = (i / count) * Math.PI * 2;
              s.enemyBullets.push({ x: boss.x, y: boss.y, vx: Math.cos(a) * 2.6, vy: Math.sin(a) * 2.6, color: "#B47FE0" });
            }
            boss.lastRing = now;
          }
          if (now - boss.lastShell > boss.shellInterval) {
            const d = dist(boss.x, boss.y, p.x, p.y) || 1;
            s.enemyBullets.push({ x: boss.x, y: boss.y, vx: ((p.x - boss.x) / d) * 3.6, vy: ((p.y - boss.y) / d) * 3.6, color: "#F2A65A" });
            boss.lastShell = now;
          }
        }

        s.bullets.forEach((b) => { b.x += b.vx; b.y += b.vy; });
        s.bullets = s.bullets.filter((b) => b.x > -20 && b.x < ARENA_W + 20 && b.y > -20 && b.y < ARENA_H + 20);
        s.enemyBullets.forEach((b) => { b.x += b.vx; b.y += b.vy; });
        s.enemyBullets = s.enemyBullets.filter((b) => b.x > -20 && b.x < ARENA_W + 20 && b.y > -20 && b.y < ARENA_H + 20);

        s.enemies.forEach((e) => {
          if (e.type === "drone") {
            const d = dist(e.x, e.y, p.x, p.y) || 1;
            e.x += ((p.x - e.x) / d) * e.speed; e.y += ((p.y - e.y) / d) * e.speed;
            e.angle = Math.atan2(p.y - e.y, p.x - e.x);
          } else if (e.type === "scout") {
            const d = dist(e.x, e.y, p.x, p.y) || 1;
            const perpX = -(p.y - e.y) / d, perpY = (p.x - e.x) / d;
            const weave = Math.sin(now / 260 + e.weavePhase) * 1.6;
            e.x += ((p.x - e.x) / d) * e.speed + perpX * weave;
            e.y += ((p.y - e.y) / d) * e.speed + perpY * weave;
            e.angle = Math.atan2(p.y - e.y, p.x - e.x);
            if (d < 90 && now - e.lastShot > e.shotInterval) {
              s.enemyBullets.push({ x: e.x, y: e.y, vx: ((p.x - e.x) / d) * 4.2, vy: ((p.y - e.y) / d) * 4.2, color: ENEMY_TYPES.scout.color });
              e.lastShot = now;
            }
          } else if (e.type === "turret") {
            e.angle = Math.atan2(p.y - e.y, p.x - e.x);
            if (now - e.lastShot > e.shotInterval) {
              const d = dist(e.x, e.y, p.x, p.y) || 1;
              s.enemyBullets.push({ x: e.x, y: e.y, vx: ((p.x - e.x) / d) * 3.4, vy: ((p.y - e.y) / d) * 3.4, color: ENEMY_TYPES.turret.color });
              e.lastShot = now;
            }
          }
        });

        // ---- 수동 조준 사격 (오른쪽 스틱을 밀고 있을 때만 발사) ----
        const aim = joystickRef.current.aim;
        if (aim.active) {
          const dx = aim.curX - aim.baseX, dy = aim.curY - aim.baseY;
          const mag = Math.hypot(dx, dy);
          if (mag > AIM_DEADZONE) {
            const dirX = dx / mag, dirY = dy / mag;
            p.facingX = dirX; p.facingY = dirY;
            const fireRate = s.mech.id === "strider" ? s.mech.fireRate * 0.8 : s.mech.fireRate;
            if (now - p.lastFire > fireRate) { p.lastFire = now; fireWeapon(s, s.mech, p, dirX, dirY); }
          }
        }

        s.bullets.forEach((b) => {
          if (b.hit) return;
          s.enemies.forEach((e) => { if (!b.hit && dist(b.x, b.y, e.x, e.y) < 14) { e.hp -= b.dmg; b.hit = true; } });
          if (!b.hit && s.boss && dist(b.x, b.y, s.boss.x, s.boss.y) < 30) { s.boss.hp -= b.dmg; b.hit = true; }
        });
        s.bullets = s.bullets.filter((b) => !b.hit);
        s.enemies = s.enemies.filter((e) => e.hp > 0);

        const shieldOn = now < s.shieldUntil;
        s.enemies.forEach((e) => {
          if (e.type === "drone" && dist(e.x, e.y, p.x, p.y) < 20) {
            if (!shieldOn) p.hp -= 0.4 * diff.dmgMul;
            const d = dist(e.x, e.y, p.x, p.y) || 1;
            e.x -= ((p.x - e.x) / d) * 1.5; e.y -= ((p.y - e.y) / d) * 1.5;
          }
        });
        s.enemyBullets.forEach((b) => {
          if (b.hit) return;
          if (dist(b.x, b.y, p.x, p.y) < 14) { if (!shieldOn) p.hp -= 8 * diff.dmgMul; b.hit = true; }
        });
        s.enemyBullets = s.enemyBullets.filter((b) => !b.hit);

        if (s.mech.id === "bulwark") p.hp = Math.min(p.maxHp, p.hp + 0.03);

        if (p.hp <= 0) { s.status = "gameover"; }
        else if (s.phase === "boss" && s.boss && s.boss.hp <= 0) {
          s.status = "victory";
          s.particles = Array.from({ length: 60 }, () => ({
            x: ARENA_W / 2, y: ARENA_H * 0.4, vx: rand(-4, 4), vy: rand(-6, -1), life: rand(40, 90),
            color: ["#FFD866", "#4FBE8C", "#E3556B", "#5FE0E8", "#E36BC9"][Math.floor(Math.random() * 5)],
          }));
        }

        const cdRemain = Math.max(0, s.skillCooldownUntil - now);
        const elapsed = (now - s.stageStart) / 1000;
        setHud({
          hp: Math.max(0, Math.round(p.hp)), maxHp: p.maxHp,
          stageIndex: s.stageIndex, stageLabel: s.phase === "boss" || s.phase === "bossintro" ? "BOSS" : `STAGE ${s.stageIndex} / 3`,
          timeLeft: Math.max(0, Math.ceil(STAGE_DURATION - elapsed)),
          skillReady: cdRemain <= 0, status: s.status, shieldActive: shieldOn,
          bossHp: s.boss ? Math.max(0, Math.round(s.boss.hp)) : 0,
          bossMaxHp: s.boss ? s.boss.maxHp : 0, phase: s.phase,
        });
      } else if (s.status === "victory") {
        s.particles.forEach((pt) => { pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.12; pt.life -= 1; });
        s.particles = s.particles.filter((pt) => pt.life > 0);
        if (s.particles.length < 40 && Math.random() < 0.3) {
          s.particles.push({ x: rand(0, ARENA_W), y: -10, vx: rand(-1, 1), vy: rand(1, 2), life: rand(50, 100),
            color: ["#FFD866", "#4FBE8C", "#E3556B", "#5FE0E8", "#E36BC9"][Math.floor(Math.random() * 5)] });
        }
      }

      draw(ctx, s, now);
      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [screen, spawnEnemy]);

  function fireWeapon(s, mech, p, dirX, dirY) {
    if (mech.weaponType === "dual_blaster") {
      const side = p.blasterToggle ? 1 : -1; p.blasterToggle = !p.blasterToggle;
      const perpX = -dirY * 5 * side, perpY = dirX * 5 * side;
      s.bullets.push({ x: p.x + perpX, y: p.y + perpY, vx: dirX * 11, vy: dirY * 11, dmg: mech.bulletDamage, kind: "blaster", color: mech.color });
    } else if (mech.weaponType === "twin_blade") {
      s.bullets.push({ x: p.x, y: p.y, vx: dirX * 12.5, vy: dirY * 12.5, dmg: mech.bulletDamage, kind: "blade" });
    } else if (mech.weaponType === "orb_emitter") {
      s.bullets.push({ x: p.x, y: p.y, vx: dirX * 8.5, vy: dirY * 8.5, dmg: mech.bulletDamage, kind: "orb" });
    } else if (mech.weaponType === "heavy_cannon") {
      s.bullets.push({ x: p.x, y: p.y, vx: dirX * 9.5, vy: dirY * 9.5, dmg: mech.bulletDamage, kind: "shell" });
    }
  }

  function updatePlayer(s, mech, now) {
    const p = s.player;
    if (now < p.dashUntil) {
      p.x += p.dashVX; p.y += p.dashVY;
      s.enemies.forEach((e) => { if (dist(p.x, p.y, e.x, e.y) < 22) e.hp -= 4; });
    } else {
      const mv = joystickRef.current.move;
      if (mv.active) {
        const dx = mv.curX - mv.baseX, dy = mv.curY - mv.baseY;
        const mag = Math.hypot(dx, dy);
        const clamped = Math.min(mag, 40) / 40;
        if (mag > 4) {
          const nx = dx / mag, ny = dy / mag;
          p.x += nx * mech.speed * clamped * 2; p.y += ny * mech.speed * clamped * 2;
          const aim = joystickRef.current.aim;
          if (!aim.active) { p.facingX = nx; p.facingY = ny; }
        }
      }
    }
    p.x = Math.max(18, Math.min(ARENA_W - 18, p.x));
    p.y = Math.max(18, Math.min(ARENA_H - 18, p.y));
    return p;
  }

  function drawCityBackground(ctx, s, now) {
    const grad = ctx.createLinearGradient(0, 0, 0, ARENA_H);
    grad.addColorStop(0, "#0B0E1A"); grad.addColorStop(0.55, "#141A2E"); grad.addColorStop(1, "#1B1030");
    ctx.fillStyle = grad; ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    ctx.fillStyle = "rgba(120,200,255,0.5)";
    s.lights.forEach((l) => { l.x += l.speed; if (l.x > ARENA_W) l.x = 0; ctx.beginPath(); ctx.arc(l.x, l.y, 1.4, 0, Math.PI * 2); ctx.fill(); });
    const horizon = ARENA_H * 0.42;
    s.buildings.forEach((b) => {
      const top = horizon - b.h;
      ctx.fillStyle = "#10142477"; ctx.fillRect(b.x, top, b.w, b.h);
      ctx.strokeStyle = b.hue + "33"; ctx.strokeRect(b.x, top, b.w, b.h);
      const cw = b.w / b.cols, rh = b.h / b.rows;
      ctx.fillStyle = b.hue;
      b.windows.forEach((win) => {
        ctx.globalAlpha = 0.35 + 0.25 * Math.sin(now / 900 + win.c + win.r);
        ctx.fillRect(b.x + win.c * cw + 1, top + win.r * rh + 1, cw - 2, rh - 3);
      });
      ctx.globalAlpha = 1;
    });
    ctx.strokeStyle = "rgba(95, 224, 232, 0.18)"; ctx.lineWidth = 1;
    const vanishX = ARENA_W / 2;
    for (let i = -6; i <= 6; i++) { ctx.beginPath(); ctx.moveTo(vanishX + i * 14, horizon); ctx.lineTo(vanishX + i * 90, ARENA_H); ctx.stroke(); }
    for (let j = 0; j < 6; j++) { const t = j / 6; const y = horizon + (ARENA_H - horizon) * (t * t); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ARENA_W, y); ctx.stroke(); }
    ctx.fillStyle = "rgba(255,255,255,0.015)";
    for (let y = 0; y < ARENA_H; y += 3) ctx.fillRect(0, y, ARENA_W, 1);
  }

  function drawRobot(ctx, x, y, angle, color, weaponType, scale = 1) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = "#2A2F3D";
    ctx.fillRect(-9 * scale, 8 * scale, 6 * scale, 10 * scale);
    ctx.fillRect(3 * scale, 8 * scale, 6 * scale, 10 * scale);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-11 * scale, 6 * scale); ctx.lineTo(-9 * scale, -8 * scale);
    ctx.lineTo(9 * scale, -8 * scale); ctx.lineTo(11 * scale, 6 * scale);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath(); ctx.arc(0, -1 * scale, 2.4 * scale, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#E7ECF5";
    ctx.beginPath(); ctx.roundRect(-5 * scale, -16 * scale, 10 * scale, 8 * scale, 2 * scale); ctx.fill();
    ctx.fillStyle = color; ctx.fillRect(-3.5 * scale, -13.5 * scale, 7 * scale, 2.4 * scale);
    ctx.rotate(angle); ctx.fillStyle = "#C9CFDB";
    if (weaponType === "dual_blaster") { ctx.fillRect(6 * scale, -4 * scale, 12 * scale, 3 * scale); ctx.fillRect(6 * scale, 1 * scale, 12 * scale, 3 * scale); }
    else if (weaponType === "twin_blade") { ctx.fillStyle = "#F0E6EA"; ctx.beginPath(); ctx.moveTo(6*scale,-2*scale); ctx.lineTo(18*scale,-1*scale); ctx.lineTo(6*scale,2*scale); ctx.closePath(); ctx.fill(); }
    else if (weaponType === "orb_emitter") { ctx.beginPath(); ctx.arc(10*scale,0,4*scale,0,Math.PI*2); ctx.fill(); ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.stroke(); }
    else if (weaponType === "heavy_cannon") { ctx.fillRect(4*scale,-3.5*scale,16*scale,7*scale); ctx.fillStyle="#2A2F3D"; ctx.fillRect(18*scale,-2*scale,3*scale,4*scale); }
    ctx.restore();
  }

  function drawEnemy(ctx, e, now) {
    ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.angle || 0);
    const def = ENEMY_TYPES[e.type];
    if (e.type === "drone") {
      ctx.strokeStyle = def.color; ctx.lineWidth = 1.4;
      for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + now / 220; ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(Math.cos(a)*10, Math.sin(a)*10); ctx.stroke(); }
      ctx.fillStyle = def.color; ctx.beginPath(); ctx.arc(0,0,7,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = "#1B1F2A"; ctx.beginPath(); ctx.arc(0,0,3,0,Math.PI*2); ctx.fill();
    } else if (e.type === "turret") {
      ctx.fillStyle = "#2A2F3D"; ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a=(i/6)*Math.PI*2; const px=Math.cos(a)*11, py=Math.sin(a)*11; i===0?ctx.moveTo(px,py):ctx.lineTo(px,py); }
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = def.color; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = def.color; ctx.fillRect(0,-2.5,15,5);
      ctx.beginPath(); ctx.arc(0,0,4,0,Math.PI*2); ctx.fill();
    } else if (e.type === "scout") {
      ctx.fillStyle = def.color; ctx.beginPath();
      ctx.moveTo(11,0); ctx.lineTo(-7,-7); ctx.lineTo(-3,0); ctx.lineTo(-7,7); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.restore();
    const w = 26;
    ctx.fillStyle = "rgba(0,0,0,0.45)"; ctx.fillRect(e.x - w/2, e.y - 20, w, 4);
    ctx.fillStyle = def.color; ctx.fillRect(e.x - w/2, e.y - 20, w * (e.hp / e.maxHp), 4);
  }

  function drawBoss(ctx, boss, now) {
    ctx.save(); ctx.translate(boss.x, boss.y);
    ctx.fillStyle = "#2A2F3D";
    ctx.beginPath(); ctx.ellipse(0, 0, 56, 22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#B47FE0"; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = "#1B1F2A";
    ctx.beginPath(); ctx.ellipse(0, -4, 30, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(180,127,224,0.85)";
    ctx.beginPath(); ctx.arc(0, -4, 8 + Math.sin(now / 200) * 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#C98A3E";
    ctx.beginPath(); ctx.arc(-30, 8, 6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(30, 8, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(95,224,232,0.7)";
    ctx.beginPath(); ctx.ellipse(-46, 0, 4, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(46, 0, 4, 8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function draw(ctx, s, now) {
    ctx.clearRect(0, 0, ARENA_W, ARENA_H);
    if (!s) { ctx.fillStyle = "#0B0E1A"; ctx.fillRect(0, 0, ARENA_W, ARENA_H); return; }
    drawCityBackground(ctx, s, now);

    if (s.status === "victory") {
      s.particles.forEach((pt) => { ctx.fillStyle = pt.color; ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / 40)); ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4); ctx.globalAlpha = 1; });
      drawRobot(ctx, ARENA_W / 2, ARENA_H * 0.62, -Math.PI / 2, s.mech.color, s.mech.weaponType, 2.2);
      ctx.save(); ctx.textAlign = "center";
      ctx.fillStyle = UI.amber; ctx.font = "bold 34px 'IBM Plex Mono', monospace";
      ctx.shadowColor = UI.amber; ctx.shadowBlur = 18;
      ctx.fillText("VICTORY", ARENA_W / 2, ARENA_H * 0.28);
      ctx.shadowBlur = 0;
      ctx.font = "13px 'IBM Plex Sans KR', sans-serif"; ctx.fillStyle = "#E7ECF5";
      ctx.fillText("거대 우주선 격파 완료", ARENA_W / 2, ARENA_H * 0.28 + 26);
      ctx.restore();
      return;
    }

    const p = s.player;
    const shieldOn = now < s.shieldUntil;

    if (s.phase === "bossintro") {
      ctx.save(); ctx.textAlign = "center"; ctx.fillStyle = UI.red; ctx.font = "bold 20px 'IBM Plex Mono', monospace";
      ctx.globalAlpha = 0.5 + 0.5 * Math.sin(now / 100);
      ctx.fillText("! BOSS INCOMING !", ARENA_W / 2, ARENA_H / 2);
      ctx.restore(); return;
    }
    if (s.phase === "stageclear") {
      ctx.save(); ctx.textAlign = "center"; ctx.fillStyle = UI.amber; ctx.font = "bold 20px 'IBM Plex Mono', monospace";
      ctx.fillText(`STAGE ${s.stageIndex} CLEAR`, ARENA_W / 2, ARENA_H / 2);
      ctx.restore(); return;
    }

    s.enemyBullets.forEach((b) => { ctx.fillStyle = b.color || "#F2637A"; ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, Math.PI*2); ctx.fill(); });
    s.bullets.forEach((b) => {
      if (b.kind === "orb") { ctx.fillStyle = "rgba(79,190,140,0.9)"; ctx.beginPath(); ctx.arc(b.x,b.y,6,0,Math.PI*2); ctx.fill(); ctx.strokeStyle="#B6F0D6"; ctx.stroke(); }
      else if (b.kind === "shell") { ctx.fillStyle = "#F2A65A"; ctx.beginPath(); ctx.arc(b.x,b.y,5,0,Math.PI*2); ctx.fill(); }
      else if (b.kind === "blade") { ctx.save(); ctx.translate(b.x,b.y); ctx.rotate(now/60); ctx.fillStyle="#F0E6EA"; ctx.fillRect(-5,-1.5,10,3); ctx.restore(); }
      else { ctx.fillStyle = b.color || UI.amber; ctx.beginPath(); ctx.arc(b.x,b.y,3.2,0,Math.PI*2); ctx.fill(); }
    });

    s.enemies.forEach((e) => drawEnemy(ctx, e, now));
    if (s.boss) drawBoss(ctx, s.boss, now);
    if (shieldOn) { ctx.beginPath(); ctx.arc(p.x,p.y,26,0,Math.PI*2); ctx.strokeStyle="#4FBE8C"; ctx.lineWidth=3; ctx.stroke(); }

    const angle = Math.atan2(p.facingY, p.facingX);
    drawRobot(ctx, p.x, p.y, angle, s.mech.color, s.mech.weaponType, 1.15);

    // 조준선 (에임 스틱 활성 시)
    const aim = joystickRef.current.aim;
    if (aim.active) {
      const dx = aim.curX - aim.baseX, dy = aim.curY - aim.baseY;
      const mag = Math.hypot(dx, dy);
      if (mag > AIM_DEADZONE) {
        const nx = dx / mag, ny = dy / mag;
        ctx.strokeStyle = "rgba(232,169,62,0.5)"; ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(p.x + nx * 20, p.y + ny * 20); ctx.lineTo(p.x + nx * 200, p.y + ny * 200); ctx.stroke();
        ctx.setLineDash([]);
      }
      // 조준 레티클
      ctx.strokeStyle = UI.amber; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(aim.baseX, aim.baseY, 38, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(aim.baseX - 46, aim.baseY); ctx.lineTo(aim.baseX - 34, aim.baseY); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(aim.baseX + 34, aim.baseY); ctx.lineTo(aim.baseX + 46, aim.baseY); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(aim.baseX, aim.baseY - 46); ctx.lineTo(aim.baseX, aim.baseY - 34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(aim.baseX, aim.baseY + 34); ctx.lineTo(aim.baseX, aim.baseY + 46); ctx.stroke();
      const cl = Math.min(mag, 38);
      const kx = aim.baseX + (dx / (mag || 1)) * cl, ky = aim.baseY + (dy / (mag || 1)) * cl;
      ctx.fillStyle = UI.amber;
      ctx.beginPath(); ctx.arc(kx, ky, 9, 0, Math.PI * 2); ctx.fill();
    }

    const mv = joystickRef.current.move;
    if (mv.active) {
      ctx.beginPath(); ctx.arc(mv.baseX, mv.baseY, 40, 0, Math.PI * 2); ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.lineWidth = 2; ctx.stroke();
      const dx = mv.curX - mv.baseX, dy = mv.curY - mv.baseY; const mag = Math.hypot(dx, dy) || 1; const cl = Math.min(mag, 40);
      ctx.beginPath(); ctx.arc(mv.baseX + (dx / mag) * cl, mv.baseY + (dy / mag) * cl, 18, 0, Math.PI * 2); ctx.fillStyle = "rgba(255,255,255,0.5)"; ctx.fill();
    }
  }

  const getPos = (touch, canvas) => {
    const rect = canvas.getBoundingClientRect();
    return { x: ((touch.clientX - rect.left) / rect.width) * ARENA_W, y: ((touch.clientY - rect.top) / rect.height) * ARENA_H };
  };

  const handleTouchStart = (e) => {
    const canvas = canvasRef.current;
    for (const t of e.changedTouches) {
      const pos = getPos(t, canvas);
      const js = joystickRef.current;
      if (pos.x < ARENA_W * 0.5 && !js.move.active) {
        js.move = { active: true, id: t.identifier, baseX: pos.x, baseY: pos.y, curX: pos.x, curY: pos.y };
      } else if (pos.x >= ARENA_W * 0.5 && !js.aim.active) {
        js.aim = { active: true, id: t.identifier, baseX: pos.x, baseY: pos.y, curX: pos.x, curY: pos.y };
      }
    }
  };
  const handleTouchMove = (e) => {
    const canvas = canvasRef.current;
    for (const t of e.changedTouches) {
      const pos = getPos(t, canvas);
      const js = joystickRef.current;
      if (js.move.active && js.move.id === t.identifier) { js.move.curX = pos.x; js.move.curY = pos.y; }
      if (js.aim.active && js.aim.id === t.identifier) { js.aim.curX = pos.x; js.aim.curY = pos.y; }
    }
  };
  const handleTouchEnd = (e) => {
    for (const t of e.changedTouches) {
      const js = joystickRef.current;
      if (js.move.active && js.move.id === t.identifier) js.move.active = false;
      if (js.aim.active && js.aim.id === t.identifier) js.aim.active = false;
    }
  };

  // 마우스(데스크톱 미리보기용) - 한 번에 한 스틱만 조작 가능
  const handleMouseDown = (e) => {
    const canvas = canvasRef.current;
    const pos = getPos({ clientX: e.clientX, clientY: e.clientY }, canvas);
    const js = joystickRef.current;
    const zone = pos.x < ARENA_W * 0.5 ? "move" : "aim";
    mouseZoneRef.current = zone;
    js[zone] = { active: true, id: "mouse", baseX: pos.x, baseY: pos.y, curX: pos.x, curY: pos.y };
  };
  const handleMouseMove = (e) => {
    const zone = mouseZoneRef.current;
    if (!zone) return;
    const canvas = canvasRef.current;
    const pos = getPos({ clientX: e.clientX, clientY: e.clientY }, canvas);
    const js = joystickRef.current;
    js[zone].curX = pos.x; js[zone].curY = pos.y;
  };
  const handleMouseUp = () => {
    const zone = mouseZoneRef.current;
    if (zone) joystickRef.current[zone].active = false;
    mouseZoneRef.current = null;
  };

  const restart = () => setScreen("select");

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-4" style={{ background: UI.bg, fontFamily: "'IBM Plex Sans KR', system-ui, sans-serif" }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;600;700&family=IBM+Plex+Mono:wght@500;700&display=swap');`}</style>

      {screen === "select" && (
        <div className="w-full max-w-sm">
          <div className="text-center mb-6">
            <h1 className="text-xl font-bold tracking-[0.15em]" style={{ color: UI.amber, fontFamily: "'IBM Plex Mono', monospace" }}>MICRO MECH</h1>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {MECHS.map((m) => (
              <button key={m.id} onClick={() => goDifficulty(m)} className="p-4 text-left active:scale-95 transition-transform relative"
                style={{ background: UI.panel, border: `1px solid ${UI.panelBorder}`, clipPath: clipAngular(10) }}>
                <div className="absolute top-1.5 right-2 text-[9px] font-mono" style={{ color: UI.amberDim }}>#{m.id.slice(0,2).toUpperCase()}</div>
                <div className="mb-2 flex justify-center"><MiniPreview color={m.color} weaponType={m.weaponType} /></div>
                <div className="text-sm font-bold font-mono" style={{ color: UI.text }}>{m.name}</div>
                <div className="text-[10px] mb-2 font-mono" style={{ color: m.color }}>{m.style}</div>
                <div className="text-[10px] leading-relaxed" style={{ color: UI.textMuted }}>{m.passiveText ? `PASSIVE: ${m.passiveText}` : `SKILL: ${m.skillName}`}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {screen === "difficulty" && (
        <div className="w-full max-w-sm">
          <div className="text-center mb-6">
            <div className="text-[11px] tracking-[0.3em] uppercase mb-1 font-mono" style={{ color: selectedMech.color }}>{selectedMech.name} // 준비 완료</div>
            <h1 className="text-xl font-bold" style={{ color: UI.text, fontFamily: "'IBM Plex Mono', monospace" }}>난이도 선택</h1>
          </div>
          <div className="space-y-3">
            {DIFFICULTIES.map((d) => (
              <button key={d.id} onClick={() => startGame(d)} className="w-full flex items-center justify-between px-5 py-4 active:scale-95 transition-transform"
                style={{ background: UI.panel, border: `1px solid ${UI.panelBorder}`, clipPath: clipAngular(10) }}>
                <div className="text-left">
                  <div className="text-base font-bold font-mono" style={{ color: UI.text }}>LEVEL {d.label}</div>
                  <div className="text-[11px]" style={{ color: UI.textMuted }}>{d.desc}</div>
                </div>
                <div className="text-[11px] font-mono" style={{ color: UI.amber }}>▶</div>
              </button>
            ))}
          </div>
          <button onClick={() => setScreen("select")} className="mt-5 text-[11px] w-full text-center font-mono" style={{ color: UI.textMuted }}>← 메카 재선택</button>
        </div>
      )}

      {screen === "playing" && (
        <div className="relative" style={{ width: ARENA_W, maxWidth: "100%" }}>
          {/* 코너 브라켓 프레임 */}
          {["top-0 left-0", "top-0 right-0", "bottom-0 left-0", "bottom-0 right-0"].map((pos, i) => (
            <div key={i} className={`absolute ${pos} w-4 h-4 z-10 pointer-events-none`} style={{
              borderTop: pos.includes("top") ? `2px solid ${UI.amber}` : "none",
              borderBottom: pos.includes("bottom") ? `2px solid ${UI.amber}` : "none",
              borderLeft: pos.includes("left") ? `2px solid ${UI.amber}` : "none",
              borderRight: pos.includes("right") ? `2px solid ${UI.amber}` : "none",
            }} />
          ))}

          <div className="absolute top-3 left-3 right-3 z-10 font-mono">
            <div className="flex items-center gap-2 mb-1">
              <div className="flex-1 h-2.5" style={{ background: "rgba(255,255,255,0.12)", clipPath: clipAngular(3) }}>
                <div className="h-full transition-all" style={{ width: `${(hud.hp / hud.maxHp) * 100}%`, background: hud.hp / hud.maxHp < 0.3 ? UI.red : selectedMech.color }} />
              </div>
              <div className="text-[10px]" style={{ color: UI.text }}>{hud.hp}/{hud.maxHp}</div>
            </div>
            <div className="flex items-center justify-between text-[10px]" style={{ color: UI.amber }}>
              <span>[ {hud.stageLabel} ]</span>
              {hud.phase === "stage" && <span>T-{hud.timeLeft}s</span>}
            </div>
            {hud.phase === "boss" && hud.bossMaxHp > 0 && (
              <div className="mt-1 h-1.5" style={{ background: "rgba(255,255,255,0.12)", clipPath: clipAngular(2) }}>
                <div className="h-full transition-all" style={{ width: `${(hud.bossHp / hud.bossMaxHp) * 100}%`, background: "#B47FE0" }} />
              </div>
            )}
          </div>

          <canvas ref={canvasRef} width={ARENA_W} height={ARENA_H}
            style={{ width: "100%", height: "auto", display: "block", touchAction: "none", border: `1px solid ${UI.panelBorder}` }}
            onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} onTouchCancel={handleTouchEnd}
            onMouseDown={handleMouseDown} onMouseMove={handleMouseMove} onMouseUp={handleMouseUp} onMouseLeave={handleMouseUp} />

          {selectedMech.hasSkill && hud.status === "playing" && (
            <button onClick={fireSkill} className="absolute bottom-6 right-6 w-14 h-14 flex items-center justify-center text-xl z-10 active:scale-90 transition-transform font-mono"
              style={{ background: hud.skillReady ? selectedMech.color : "rgba(255,255,255,0.12)", border: `2px solid ${UI.amber}`, opacity: hud.skillReady ? 1 : 0.5, clipPath: clipAngular(8) }}>
              {selectedMech.id === "talon" ? "⚡" : "🛡"}
            </button>
          )}

          {hud.status === "gameover" && (
            <div className="absolute inset-0 z-20 flex flex-col items-center justify-center" style={{ background: "rgba(20,23,27,0.95)" }}>
              <div className="text-[11px] tracking-[0.3em] font-mono mb-3" style={{ color: UI.red }}>MISSION FAILED</div>
              <div className="text-[12px] mb-6 font-mono" style={{ color: UI.textMuted }}>{hud.stageLabel}에서 격파됨</div>
              <button onClick={restart} className="px-6 py-3 font-bold text-sm font-mono" style={{ background: selectedMech.color, color: "#14171B", clipPath: clipAngular(8) }}>메카 재선택</button>
            </div>
          )}
          {hud.status === "victory" && (
            <button onClick={restart} className="absolute bottom-6 left-1/2 -translate-x-1/2 px-6 py-3 font-bold text-sm z-20 font-mono" style={{ background: UI.amber, color: "#14171B", clipPath: clipAngular(8) }}>
              메카 재선택
            </button>
          )}
        </div>
      )}

      {screen === "playing" && (
        <div className="fixed bottom-2 left-0 right-0 text-center text-[10px] font-mono z-30 pointer-events-none" style={{ color: UI.textMuted }}>
          좌측 이동 · 우측 조준 후 사격
        </div>
      )}
    </div>
  );
}

function MiniPreview({ color, weaponType }) {
  const ref = useRef(null);
  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    ctx.clearRect(0, 0, 60, 60);
    ctx.save(); ctx.translate(30, 34);
    ctx.fillStyle = "#2A2F3D"; ctx.fillRect(-9,8,6,10); ctx.fillRect(3,8,6,10);
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(-11,6); ctx.lineTo(-9,-8); ctx.lineTo(9,-8); ctx.lineTo(11,6); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#E7ECF5"; ctx.beginPath(); ctx.roundRect(-5,-16,10,8,2); ctx.fill();
    ctx.fillStyle = color; ctx.fillRect(-3.5,-13.5,7,2.4);
    ctx.fillStyle = "#C9CFDB";
    if (weaponType === "dual_blaster") { ctx.fillRect(6,-4,12,3); ctx.fillRect(6,1,12,3); }
    else if (weaponType === "twin_blade") { ctx.fillStyle="#F0E6EA"; ctx.beginPath(); ctx.moveTo(6,-2); ctx.lineTo(18,-1); ctx.lineTo(6,2); ctx.closePath(); ctx.fill(); }
    else if (weaponType === "orb_emitter") { ctx.beginPath(); ctx.arc(10,0,4,0,Math.PI*2); ctx.fill(); }
    else if (weaponType === "heavy_cannon") { ctx.fillRect(4,-3.5,16,7); }
    ctx.restore();
  }, [color, weaponType]);
  return <canvas ref={ref} width={60} height={60} />;
}
