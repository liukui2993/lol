import { AbilitySlot } from '../core/types';
import { GameEngine } from '../core/gameEngine';
import { CHAMPIONS_BY_ID } from '../core/champions';
import { ITEMS, ITEMS_BY_ID } from '../core/items';
import { canLevelAbility } from '../core/combat';
import { isInFountain } from '../core/mapData';

export interface HudCallbacks {
  onLevelAbility: (slot: AbilitySlot) => void;
  onCastAbilityClick: (slot: AbilitySlot) => void;
  onCastSummonerClick: (idx: 0 | 1) => void;
  onRecallClick: () => void;
  onToggleCameraLock: () => void;
  onToggleMute: () => void;
  onToggleBloom: () => void;
  onPlayAgain: () => void;
}

export class GameHud {
  readonly root: HTMLDivElement;
  readonly minimapHost: HTMLDivElement;
  shopOpen = false;
  scoreboardOpen = false;
  showGuide = false;

  private shopFilter: 'recommended' | 'all' | 'ad' | 'ap' | 'tank' | 'boots' = 'recommended';
  private topBarEl: HTMLDivElement;
  private announcerEl: HTMLDivElement;
  private killFeedEl: HTMLDivElement;
  private bottomDockEl: HTMLDivElement;
  private modalHostEl: HTMLDivElement;
  private guideEl: HTMLDivElement;
  private lockBtn: HTMLButtonElement;
  private muteBtn: HTMLButtonElement;
  private bloomBtn: HTMLButtonElement;
  private lastHudStamp = 0;
  private lastModalKey = '';

  constructor(
    parent: HTMLElement,
    private engine: GameEngine,
    private cb: HudCallbacks,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'hud-layer';
    parent.appendChild(this.root);

    // Top-left utility controls
    const topLeft = document.createElement('div');
    topLeft.className = 'hud-top-controls interactive';
    this.lockBtn = document.createElement('button');
    this.lockBtn.className = 'hud-mini-btn';
    this.lockBtn.textContent = '🔒 视角锁定 (Y)';
    this.lockBtn.onclick = () => this.cb.onToggleCameraLock();

    this.muteBtn = document.createElement('button');
    this.muteBtn.className = 'hud-mini-btn';
    this.muteBtn.textContent = '🔊 音效';
    this.muteBtn.onclick = () => this.cb.onToggleMute();

    this.bloomBtn = document.createElement('button');
    this.bloomBtn.className = 'hud-mini-btn';
    this.bloomBtn.textContent = '✨ 高画质 Bloom';
    this.bloomBtn.onclick = () => this.cb.onToggleBloom();

    const guideBtn = document.createElement('button');
    guideBtn.className = 'hud-mini-btn';
    guideBtn.textContent = '❓ 操作说明';
    guideBtn.onclick = () => {
      this.showGuide = !this.showGuide;
      this.guideEl.style.display = this.showGuide ? 'block' : 'none';
    };

    const restartBtn = document.createElement('button');
    restartBtn.className = 'hud-mini-btn';
    restartBtn.textContent = '🔄 重选英雄';
    restartBtn.onclick = () => this.cb.onPlayAgain();

    topLeft.append(this.lockBtn, this.muteBtn, this.bloomBtn, guideBtn, restartBtn);
    this.root.appendChild(topLeft);

    this.guideEl = document.createElement('div');
    this.guideEl.className = 'controls-guide interactive';
    this.guideEl.style.display = 'none';
    this.guideEl.innerHTML = `
      <strong style="color:#fde047;">经典 LOL 操作键位</strong><br/>
      • <b>右键</b>：移动 / 普攻敌方目标<br/>
      • <b>A + 左键</b>：攻击移动（走 A）<br/>
      • <b>Q / W / E / R</b>：向鼠标方向施放技能<br/>
      • <b>Ctrl + Q/W/E/R</b> 或点击 <b>+</b>：升级技能<br/>
      • <b>D / F</b>：闪现 / 点燃或治疗<br/>
      • <b>4</b>：放置侦查守卫（插眼）<br/>
      • <b>B</b>：回城泉水（4 秒）· <b>S</b>：停止<br/>
      • <b>P</b>：打开/关闭装备商店（泉水内购买）<br/>
      • <b>Tab</b>：按住查看 5v5 战绩面板<br/>
      • <b>Y</b>：切换锁/自由视角 · <b>Space</b>：视角回中
    `;
    this.root.appendChild(this.guideEl);

    // Top-right match scoreboard
    this.topBarEl = document.createElement('div');
    this.topBarEl.className = 'hud-top-bar';
    this.root.appendChild(this.topBarEl);

    // Announcer
    this.announcerEl = document.createElement('div');
    this.announcerEl.className = 'hud-announcer';
    this.root.appendChild(this.announcerEl);

    // Kill Feed
    this.killFeedEl = document.createElement('div');
    this.killFeedEl.className = 'hud-killfeed';
    this.root.appendChild(this.killFeedEl);

    // Bottom center dock (stable delegated listeners on mousedown/contextmenu so tick updates never drop clicks)
    this.bottomDockEl = document.createElement('div');
    this.bottomDockEl.className = 'hud-bottom-dock interactive';
    this.bottomDockEl.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      const lvlBtn = target.closest<HTMLElement>('[data-lvl]');
      if (lvlBtn) {
        e.stopPropagation();
        this.cb.onLevelAbility(lvlBtn.dataset.lvl as AbilitySlot);
        return;
      }
      const castBtn = target.closest<HTMLElement>('[data-cast]');
      if (castBtn) {
        e.stopPropagation();
        this.cb.onCastAbilityClick(castBtn.dataset.cast as AbilitySlot);
        return;
      }
      const sumBtn = target.closest<HTMLElement>('[data-sum]');
      if (sumBtn) {
        e.stopPropagation();
        this.cb.onCastSummonerClick(Number(sumBtn.dataset.sum) as 0 | 1);
        return;
      }
      if (target.closest('#recall-btn')) {
        e.stopPropagation();
        this.cb.onRecallClick();
        return;
      }
      if (target.closest('#open-shop-btn')) {
        e.stopPropagation();
        this.toggleShop();
      }
    });
    this.bottomDockEl.addEventListener('contextmenu', (e) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>('[data-sell]');
      if (slot) {
        e.preventDefault();
        e.stopPropagation();
        this.engine.sellItem(this.engine.getPlayer(), Number(slot.dataset.sell));
        this.update(true);
        if (this.shopOpen) this.refreshShopDynamicState();
      }
    });
    this.root.appendChild(this.bottomDockEl);

    // Minimap container
    this.minimapHost = document.createElement('div');
    this.minimapHost.className = 'hud-minimap-wrap interactive';
    this.root.appendChild(this.minimapHost);

    // Modals (Shop / Tab Scoreboard / Victory)
    this.modalHostEl = document.createElement('div');
    this.root.appendChild(this.modalHostEl);
  }

  setCameraLocked(locked: boolean): void {
    this.lockBtn.textContent = locked ? '🔒 视角锁定 (Y)' : '🎥 自由视角 (Y)';
  }

  setMuted(muted: boolean): void {
    this.muteBtn.textContent = muted ? '🔇 静音' : '🔊 音效';
  }

  setBloomEnabled(enabled: boolean): void {
    this.bloomBtn.textContent = enabled ? '✨ 高画质 Bloom' : '⚡ 流畅模式';
  }

  toggleShop(): void {
    this.shopOpen = !this.shopOpen;
    this.renderModal(true);
  }

  setScoreboardOpen(open: boolean): void {
    if (this.scoreboardOpen === open) return;
    this.scoreboardOpen = open;
    this.renderModal(true);
  }

  update(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudStamp < 90) return;
    this.lastHudStamp = now;

    const p = this.engine.getPlayer();
    const def = CHAMPIONS_BY_ID[p.defId];
    const mins = Math.floor(this.engine.time / 60);
    const secs = Math.floor(this.engine.time % 60);
    const clock = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    // Top bar
    this.topBarEl.innerHTML = `
      <span class="score-blue">蓝 ${this.engine.teamKills.blue}</span>
      <span class="score-sep">VS</span>
      <span class="score-red">${this.engine.teamKills.red} 红</span>
      <span class="score-sep">|</span>
      <span title="击杀/死亡/助攻">⚔️ ${p.kills}/${p.deaths}/${p.assists}</span>
      <span title="补刀数">🌾 ${p.cs}</span>
      <span title="小龙">🐉 ${this.engine.teamDragons.blue}:${this.engine.teamDragons.red}</span>
      <span title="推塔">🏰 ${this.engine.teamTurretsDestroyed.blue}:${this.engine.teamTurretsDestroyed.red}</span>
      <span style="color:#fde047;">⏱ ${clock}</span>
    `;

    // Announcer banners
    this.announcerEl.innerHTML = this.engine.announcements
      .slice(-2)
      .map(
        (a) => `
      <div class="announcer-banner">
        <div class="announcer-title" style="color:${a.color};">${a.text}</div>
        ${a.subtext ? `<div class="announcer-sub">${a.subtext}</div>` : ''}
      </div>
    `,
      )
      .join('');

    // Kill feed
    this.killFeedEl.innerHTML = this.engine.killFeed
      .slice(0, 4)
      .map(
        (k) => `
      <div class="kf-row">
        <span class="${k.killerTeam === 'blue' ? 'score-blue' : 'score-red'}">${k.killerName}</span>
        <span style="color:#94a3b8;"> ⚔️ </span>
        <span class="${k.victimTeam === 'blue' ? 'score-blue' : 'score-red'}">${k.victimName}</span>
      </div>
    `,
      )
      .join('');

    // Bottom Dock
    const inFountain = isInFountain(p.pos, p.team) || !p.alive;
    const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.stats.maxHp)) * 100));
    const mpPct = p.stats.maxMana > 0 ? Math.max(0, Math.min(100, (p.mana / p.stats.maxMana) * 100)) : 100;

    const spellIcon = (id: string) => (id === 'flash' ? '⚡' : id === 'ignite' ? '🔥' : '💚');

    this.bottomDockEl.innerHTML = `
      <div class="hud-stats-box">
        <div class="stat-pair"><span>攻击</span><strong>${Math.round(p.stats.ad)}</strong></div>
        <div class="stat-pair"><span>法强</span><strong>${Math.round(p.stats.ap)}</strong></div>
        <div class="stat-pair"><span>护甲</span><strong>${Math.round(p.stats.armor)}</strong></div>
        <div class="stat-pair"><span>魔抗</span><strong>${Math.round(p.stats.mr)}</strong></div>
        <div class="stat-pair"><span>攻速</span><strong>${p.stats.attackSpeed.toFixed(2)}</strong></div>
        <div class="stat-pair"><span>暴击</span><strong>${Math.round(p.stats.critChance * 100)}%</strong></div>
        <div class="stat-pair"><span>急速</span><strong>${Math.round(p.stats.abilityHaste)}</strong></div>
        <div class="stat-pair"><span>移速</span><strong>${Math.round(p.stats.moveSpeed * 45)}</strong></div>
      </div>

      <div class="hud-center-panel">
        <div class="hud-skills-row">
          <div class="hud-portrait" style="background:radial-gradient(circle, ${def.accentColor}, ${def.primaryColor});" title="${def.cnName} · 被动：${def.passiveName} - ${def.passiveDesc}">
            ${def.abilities.R.icon}
            <div class="hud-level-badge">${p.level}</div>
          </div>

          ${(['Q', 'W', 'E', 'R'] as AbilitySlot[])
            .map((slot) => {
              const spec = def.abilities[slot];
              const rank = p.abilityRanks[slot];
              const maxR = slot === 'R' ? 3 : 5;
              const cd = p.abilityCooldowns[slot];
              const mana = rank > 0 ? spec.manaCost[Math.min(rank - 1, spec.manaCost.length - 1)] : 0;
              const canUp = canLevelAbility(p, slot);
              return `
              <div class="ability-btn-wrap">
                ${canUp ? `<button class="ability-levelup-btn" data-lvl="${slot}" title="升级 ${slot} (Ctrl+${slot})">+</button>` : ''}
                <button class="ability-btn ${rank === 0 ? 'unlearned' : ''}" data-cast="${slot}" title="${spec.cnName}：${spec.description}">
                  <span>${spec.icon}</span>
                  <span class="ability-key">${slot}</span>
                  ${mana > 0 ? `<span class="ability-mana">${mana}</span>` : ''}
                  ${cd > 0.05 ? `<div class="ability-cd-overlay">${cd >= 1 ? Math.ceil(cd) : cd.toFixed(1)}</div>` : ''}
                </button>
                <div class="ability-pips">
                  ${Array.from({ length: maxR })
                    .map((_, i) => `<span class="ability-pip ${i < rank ? 'filled' : ''}"></span>`)
                    .join('')}
                </div>
              </div>
            `;
            })
            .join('')}

          <div style="display:flex;gap:5px;margin-left:4px;">
            ${([0, 1] as const)
              .map((idx) => {
                const cd = p.summonerCooldowns[idx];
                const key = idx === 0 ? 'D' : 'F';
                return `
                <button class="ability-btn small" data-sum="${idx}" title="召唤师技能 ${key}">
                  <span>${spellIcon(p.summonerSpells[idx])}</span>
                  <span class="ability-key">${key}</span>
                  ${cd > 0.1 ? `<div class="ability-cd-overlay" style="font-size:12px;">${Math.ceil(cd)}</div>` : ''}
                </button>
              `;
              })
              .join('')}
            <button class="ability-btn small" id="recall-btn" title="回城 (B)">
              <span>🌀</span>
              <span class="ability-key">B</span>
            </button>
          </div>
        </div>

        <div class="hud-bars">
          <div class="bar-track">
            <div class="bar-fill-hp" style="width:${hpPct}%;"></div>
            <div class="bar-text">${Math.ceil(p.hp)} / ${Math.round(p.stats.maxHp)} ${p.effects.shield > 1 ? `(+${Math.round(p.effects.shield)} 盾)` : ''}</div>
          </div>
          <div class="bar-track mana">
            <div class="bar-fill-mp" style="width:${mpPct}%;${p.stats.maxMana === 0 ? 'background:#475569;' : ''}"></div>
            <div class="bar-text">${p.stats.maxMana > 0 ? `${Math.floor(p.mana)} / ${Math.round(p.stats.maxMana)}` : '无蓝耗'}</div>
          </div>
        </div>
      </div>

      <div class="hud-items-box">
        <div class="items-grid">
          ${Array.from({ length: 6 })
            .map((_, idx) => {
              const id = p.items[idx];
              const item = id ? ITEMS_BY_ID[id] : null;
              return `<div class="item-slot" data-sell="${idx}" title="${item ? `${item.cnName}：${item.description}（在泉水右键出售）` : '空装备栏'}">${item ? item.icon : ''}</div>`;
            })
            .join('')}
        </div>
        <button class="shop-bar-btn ${inFountain ? 'in-fountain' : ''}" id="open-shop-btn">
          <span>💰 ${Math.floor(p.gold)}</span>
          <span>商店 (P)</span>
        </button>
      </div>
    `;

    // Only rebuild modal DOM when modal mode changes; update dynamic values in-place while shop is open!
    this.renderModal(false);
    if (this.shopOpen) {
      this.refreshShopDynamicState();
    }
  }

  private refreshShopDynamicState(): void {
    const p = this.engine.getPlayer();
    const inFountain = isInFountain(p.pos, p.team) || !p.alive;
    const goldEl = this.modalHostEl.querySelector<HTMLElement>('#shop-gold-val');
    if (goldEl) goldEl.textContent = `💰 ${Math.floor(p.gold)} 金币`;
    const statusEl = this.modalHostEl.querySelector<HTMLElement>('#shop-fountain-status');
    if (statusEl) {
      statusEl.style.color = inFountain ? '#4ade80' : '#f87171';
      statusEl.textContent = inFountain ? '✔ 处于泉水可购买' : '✖ 请按 B 回城至泉水购买';
    }
    this.modalHostEl.querySelectorAll<HTMLElement>('[data-buy]').forEach((el) => {
      const it = ITEMS_BY_ID[el.dataset.buy!];
      if (!it) return;
      const canBuy = inFountain && p.gold >= it.cost && p.items.length < 6;
      el.classList.toggle('unaffordable', !canBuy);
    });
  }

  private renderModal(force = false): void {
    const p = this.engine.getPlayer();
    const modalKey = this.engine.winner
      ? `winner:${this.engine.winner}`
      : this.shopOpen
        ? `shop:${this.shopFilter}`
        : this.scoreboardOpen
          ? `sb:${Math.floor(this.engine.time)}`
          : !p.alive
            ? `dead:${Math.ceil(p.respawnTimer)}`
            : 'none';

    if (!force && modalKey === this.lastModalKey) return;
    this.lastModalKey = modalKey;

    if (this.engine.winner) {
      const won = this.engine.winner === this.engine.config.playerTeam;
      this.modalHostEl.innerHTML = `
        <div class="modal-backdrop interactive">
          <div class="victory-modal">
            <div style="font-size:42px;font-weight:900;letter-spacing:4px;color:${won ? '#38bdf8' : '#ef4444'};">
              ${won ? 'VICTORY · 胜利！' : 'DEFEAT · 失败'}
            </div>
            <div style="color:#cbd5e1;font-size:15px;">
              蓝方 ${this.engine.teamKills.blue} : ${this.engine.teamKills.red} 红方 · 你的战绩 ${p.kills}/${p.deaths}/${p.assists} (${p.cs} CS)
            </div>
            <button class="cs-start-btn" id="play-again-btn">再来一局</button>
          </div>
        </div>
      `;
      const btn = this.modalHostEl.querySelector<HTMLButtonElement>('#play-again-btn');
      if (btn) btn.onclick = () => this.cb.onPlayAgain();
      return;
    }

    if (this.shopOpen) {
      const def = CHAMPIONS_BY_ID[p.defId];
      const inFountain = isInFountain(p.pos, p.team) || !p.alive;
      const filtered =
        this.shopFilter === 'recommended'
          ? def.recommendedBuild.map((id) => ITEMS_BY_ID[id]).filter(Boolean)
          : this.shopFilter === 'all'
            ? ITEMS
            : ITEMS.filter((it) => it.category === this.shopFilter);

      this.modalHostEl.innerHTML = `
        <div class="modal-backdrop interactive" id="shop-backdrop">
          <div class="shop-modal">
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <div>
                <span style="font-size:18px;font-weight:800;color:#fde047;">装备商店</span>
                <span id="shop-fountain-status" style="margin-left:12px;font-size:13px;color:${inFountain ? '#4ade80' : '#f87171'};">
                  ${inFountain ? '✔ 处于泉水可购买' : '✖ 请按 B 回城至泉水购买'}
                </span>
              </div>
              <div style="display:flex;align-items:center;gap:12px;">
                <span id="shop-gold-val" style="font-size:16px;font-weight:800;color:#fde047;">💰 ${Math.floor(p.gold)} 金币</span>
                <button class="hex-btn" id="close-shop-btn">关闭 (P)</button>
              </div>
            </div>

            <div style="display:flex;gap:8px;">
              ${(
                [
                  ['recommended', '⭐ 推荐出装'],
                  ['all', '全部装备'],
                  ['ad', '物理输出'],
                  ['ap', '法术强度'],
                  ['tank', '防御坦克'],
                  ['boots', '移动鞋子'],
                ] as const
              )
                .map(
                  ([key, label]) =>
                    `<button class="hex-btn ${this.shopFilter === key ? 'active' : ''}" data-filter="${key}">${label}</button>`,
                )
                .join('')}
            </div>

            <div class="shop-items-list">
              ${filtered
                .map((it) => {
                  const canBuy = inFountain && p.gold >= it.cost && p.items.length < 6;
                  return `
                  <div class="shop-item-card ${canBuy ? '' : 'unaffordable'}" data-buy="${it.id}">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <span style="font-weight:700;color:#f8fafc;">${it.icon} ${it.cnName}</span>
                      <span style="font-weight:800;color:#fde047;">${it.cost}g</span>
                    </div>
                    <div style="font-size:11px;color:#cbd5e1;line-height:1.4;">${it.description}</div>
                  </div>
                `;
                })
                .join('')}
            </div>
          </div>
        </div>
      `;

      this.modalHostEl.querySelector<HTMLButtonElement>('#close-shop-btn')!.onclick = () => this.toggleShop();
      this.modalHostEl.querySelector<HTMLDivElement>('#shop-backdrop')!.onclick = (e) => {
        if ((e.target as HTMLElement).id === 'shop-backdrop') this.toggleShop();
      };
      this.modalHostEl.querySelectorAll<HTMLElement>('[data-filter]').forEach((el) => {
        el.onclick = () => {
          this.shopFilter = el.dataset.filter as typeof this.shopFilter;
          this.renderModal(true);
        };
      });
      this.modalHostEl.querySelectorAll<HTMLElement>('[data-buy]').forEach((el) => {
        el.onclick = () => {
          if (this.engine.buyItem(p, el.dataset.buy!)) {
            this.refreshShopDynamicState();
            this.update(true);
          }
        };
      });
      return;
    }

    if (this.scoreboardOpen) {
      const renderTeamRows = (team: 'blue' | 'red') =>
        this.engine.champions
          .filter((c) => c.team === team)
          .map(
            (c) => `
          <tr style="${c.isPlayer ? 'background:rgba(250,204,21,0.12);' : ''}">
            <td style="font-weight:700;color:${team === 'blue' ? '#38bdf8' : '#f87171'};">${c.cnName} ${c.isPlayer ? '(你)' : '(AI)'}</td>
            <td>Lv.${c.level}</td>
            <td>${c.kills}/${c.deaths}/${c.assists}</td>
            <td>${c.cs}</td>
            <td style="color:#fde047;">${Math.floor(c.gold)}g</td>
            <td>${c.items.map((id) => ITEMS_BY_ID[id]?.icon ?? '').join(' ') || '-'}</td>
          </tr>
        `,
          )
          .join('');

      this.modalHostEl.innerHTML = `
        <div class="modal-backdrop">
          <div class="scoreboard-modal">
            <div style="display:flex;justify-content:space-between;margin-bottom:10px;font-weight:800;font-size:16px;">
              <span class="score-blue">蓝方战队 · 击杀 ${this.engine.teamKills.blue} · 推塔 ${this.engine.teamTurretsDestroyed.blue}</span>
              <span class="score-red">红方战队 · 击杀 ${this.engine.teamKills.red} · 推塔 ${this.engine.teamTurretsDestroyed.red}</span>
            </div>
            <table class="sb-table">
              <thead><tr><th>英雄</th><th>等级</th><th>K/D/A</th><th>补刀</th><th>金币</th><th>装备</th></tr></thead>
              <tbody>
                ${renderTeamRows('blue')}
                <tr><td colspan="6" style="background:rgba(200,155,60,0.2);height:3px;padding:0;"></td></tr>
                ${renderTeamRows('red')}
              </tbody>
            </table>
          </div>
        </div>
      `;
      return;
    }

    if (!p.alive) {
      this.modalHostEl.innerHTML = `
        <div class="death-overlay">
          <div style="font-size:20px;font-weight:800;color:#ef4444;">你已被击杀</div>
          <div style="font-size:14px;color:#cbd5e1;margin-top:4px;">复活倒计时：${Math.ceil(p.respawnTimer)} 秒（现在可按 P 逛商店）</div>
        </div>
      `;
      return;
    }

    this.modalHostEl.innerHTML = '';
  }
}
