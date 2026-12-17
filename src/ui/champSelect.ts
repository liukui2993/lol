import { CHAMPIONS, CHAMPIONS_BY_ID } from '../core/champions';
import { MatchConfig, Role, SummonerSpellId, Team } from '../core/types';

const ROLE_LABELS: Record<Role, string> = {
  top: '上单 TOP',
  jungle: '打野 JUG',
  mid: '中单 MID',
  adc: '射手 ADC',
  support: '辅助 SUP',
};

export function renderChampionSelect(root: HTMLElement, onStartMatch: (cfg: MatchConfig) => void): void {
  let selectedChampId = 'yasuo';
  let selectedRole: Role = 'mid';
  let selectedTeam: Team = 'blue';
  let spellF: SummonerSpellId = 'ignite';
  let difficulty: 'normal' | 'hard' = 'normal';
  let roleFilter: 'all' | Role = 'all';

  const draw = () => {
    const champ = CHAMPIONS_BY_ID[selectedChampId];
    const filteredChamps = roleFilter === 'all' ? CHAMPIONS : CHAMPIONS.filter((c) => c.role === roleFilter);

    root.innerHTML = `
      <div class="cs-screen">
        <div class="cs-header">
          <div>
            <div class="cs-title">LEAGUE OF LEGENDS · 3D 高精模型 5v5 单机峡谷</div>
            <div class="cs-subtitle">16 位全位置英雄（高精度 .glb 3D 建模 + Bloom 辉光 + GLSL 流动河道 + 9 AI 自主对战）</div>
          </div>
          <div style="font-size:12px;color:#94a3b8;text-align:right;">
            右键移动/普攻 · A+左键走A · QWER 技能 · DF 召唤师技能 · B 回城 · P 商店 · Y 锁视角 · Tab 战绩
          </div>
        </div>

        <div class="cs-main">
          <div class="cs-grid-panel">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
              <div style="font-weight:700;color:#fde047;letter-spacing:1px;">选择英雄（共 ${CHAMPIONS.length} 位）</div>
              <div class="cs-btn-group">
                ${(
                  [
                    ['all', '全部'],
                    ['top', '上单'],
                    ['jungle', '打野'],
                    ['mid', '中单'],
                    ['adc', '射手'],
                    ['support', '辅助'],
                  ] as const
                )
                  .map(
                    ([r, label]) =>
                      `<button class="hex-btn ${roleFilter === r ? 'active' : ''}" data-rfilter="${r}" style="padding:4px 9px;font-size:12px;">${label}</button>`,
                  )
                  .join('')}
              </div>
            </div>
            <div class="cs-champ-grid" style="grid-template-columns:repeat(4,minmax(0,1fr));max-height:365px;overflow-y:auto;padding-right:4px;">
              ${filteredChamps
                .map(
                  (c) => `
                <div class="cs-champ-card ${c.id === selectedChampId ? 'selected' : ''}" data-champ="${c.id}">
                  <div class="cs-avatar" style="background:radial-gradient(circle, ${c.accentColor}, ${c.primaryColor});">
                    ${c.abilities.R.icon}
                  </div>
                  <div class="cs-champ-name">${c.cnName}</div>
                  <div class="cs-champ-role">${ROLE_LABELS[c.role]}</div>
                </div>
              `,
                )
                .join('')}
            </div>

            <div class="cs-options-row">
              <div class="cs-opt-group">
                <span class="cs-opt-label">你的阵营</span>
                <div class="cs-btn-group">
                  <button class="hex-btn ${selectedTeam === 'blue' ? 'active' : ''}" data-team="blue">蓝方 (左下)</button>
                  <button class="hex-btn ${selectedTeam === 'red' ? 'active' : ''}" data-team="red">红方 (右上)</button>
                </div>
              </div>

              <div class="cs-opt-group">
                <span class="cs-opt-label">召唤师技能 (D 闪现 + F)</span>
                <div class="cs-btn-group">
                  <button class="hex-btn ${spellF === 'ignite' ? 'active' : ''}" data-spell="ignite">🔥 点燃</button>
                  <button class="hex-btn ${spellF === 'heal' ? 'active' : ''}" data-spell="heal">💚 治疗</button>
                </div>
              </div>

              <div class="cs-opt-group">
                <span class="cs-opt-label">电脑 AI 强度</span>
                <div class="cs-btn-group">
                  <button class="hex-btn ${difficulty === 'normal' ? 'active' : ''}" data-diff="normal">标准人机</button>
                  <button class="hex-btn ${difficulty === 'hard' ? 'active' : ''}" data-diff="hard">高阶人机</button>
                </div>
              </div>
            </div>
          </div>

          <div class="cs-detail-panel">
            <div style="display:flex;align-items:center;gap:14px;">
              <div class="cs-avatar" style="width:68px;height:68px;font-size:32px;background:radial-gradient(circle, ${champ.accentColor}, ${champ.primaryColor});">
                ${champ.abilities.R.icon}
              </div>
              <div>
                <div style="font-size:22px;font-weight:800;color:#fde047;">${champ.cnName} · ${champ.title}</div>
                <div style="font-size:13px;color:#94a3b8;">
                  ${ROLE_LABELS[champ.role]} · ${champ.attackType === 'melee' ? '近战' : '远程'} ·
                  生命 ${champ.baseStats.maxHp} · 攻击 ${champ.baseStats.ad} · 射程 ${Math.round(champ.baseStats.attackRange * 55)}
                </div>
              </div>
            </div>

            <div class="cs-ability-list">
              <div class="cs-ability-item">
                <div class="cs-ability-key">P</div>
                <div>
                  <div style="font-weight:700;font-size:13px;color:#38bdf8;">被动 · ${champ.passiveName}</div>
                  <div style="font-size:12px;color:#cbd5e1;">${champ.passiveDesc}</div>
                </div>
              </div>
              ${(['Q', 'W', 'E', 'R'] as const)
                .map((slot) => {
                  const ab = champ.abilities[slot];
                  return `
                  <div class="cs-ability-item">
                    <div class="cs-ability-key">${slot}</div>
                    <div>
                      <div style="font-weight:700;font-size:13px;color:#f8fafc;">${ab.icon} ${ab.cnName} <span style="color:#94a3b8;font-weight:400;font-size:11px;">(CD ${ab.cooldown[0]}s)</span></div>
                      <div style="font-size:12px;color:#cbd5e1;">${ab.description}</div>
                    </div>
                  </div>
                `;
                })
                .join('')}
            </div>

            <button class="cs-start-btn" id="start-match-btn">⚔️ 进入召唤师峡谷 (5v5 开战)</button>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll<HTMLElement>('[data-rfilter]').forEach((el) => {
      el.onclick = () => {
        roleFilter = el.dataset.rfilter as typeof roleFilter;
        draw();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-champ]').forEach((el) => {
      el.onclick = () => {
        selectedChampId = el.dataset.champ!;
        selectedRole = CHAMPIONS_BY_ID[selectedChampId].role;
        draw();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-team]').forEach((el) => {
      el.onclick = () => {
        selectedTeam = el.dataset.team as Team;
        draw();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-spell]').forEach((el) => {
      el.onclick = () => {
        spellF = el.dataset.spell as SummonerSpellId;
        draw();
      };
    });
    root.querySelectorAll<HTMLElement>('[data-diff]').forEach((el) => {
      el.onclick = () => {
        difficulty = el.dataset.diff as 'normal' | 'hard';
        draw();
      };
    });

    const startBtn = root.querySelector<HTMLButtonElement>('#start-match-btn');
    if (startBtn) {
      startBtn.onclick = () => {
        onStartMatch({
          playerChampionId: selectedChampId,
          playerRole: selectedRole,
          playerTeam: selectedTeam,
          summonerSpells: ['flash', spellF],
          botDifficulty: difficulty,
        });
      };
    }
  };

  draw();
}
