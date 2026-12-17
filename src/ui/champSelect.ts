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
  let selectedChampId = 'garen';
  let selectedRole: Role = 'top';
  let selectedTeam: Team = 'blue';
  let spellF: SummonerSpellId = 'ignite';
  let difficulty: 'normal' | 'hard' = 'normal';

  const draw = () => {
    const champ = CHAMPIONS_BY_ID[selectedChampId];
    root.innerHTML = `
      <div class="cs-screen">
        <div class="cs-header">
          <div>
            <div class="cs-title">LEAGUE OF LEGENDS · 单机 5v5 峡谷复刻版</div>
            <div class="cs-subtitle">选择你的英雄与分路，其余 9 名英雄将由 5v5 AI 自动补齐位置并实时对战</div>
          </div>
          <div style="font-size:12px;color:#94a3b8;text-align:right;">
            右键移动/普攻 · QWER 技能 · DF 召唤师技能 · B 回城 · P 商店 · Y 锁视角 · Tab 战绩板
          </div>
        </div>

        <div class="cs-main">
          <div class="cs-grid-panel">
            <div style="font-weight:700;color:#fde047;letter-spacing:1px;">选择英雄（10 位全位置英雄）</div>
            <div class="cs-champ-grid">
              ${CHAMPIONS.map(
                (c) => `
                <div class="cs-champ-card ${c.id === selectedChampId ? 'selected' : ''}" data-champ="${c.id}">
                  <div class="cs-avatar" style="background:radial-gradient(circle, ${c.accentColor}, ${c.primaryColor});">
                    ${c.abilities.R.icon}
                  </div>
                  <div class="cs-champ-name">${c.cnName}</div>
                  <div class="cs-champ-role">${ROLE_LABELS[c.role]}</div>
                </div>
              `,
              ).join('')}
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
                  基础生命 ${champ.baseStats.maxHp} · 攻击 ${champ.baseStats.ad} · 射程 ${Math.round(champ.baseStats.attackRange * 55)}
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
