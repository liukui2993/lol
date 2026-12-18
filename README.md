# 英雄联盟 · 单机 5v5 高精 3D 峡谷复刻版 (v2.0)

基于 **TypeScript + Three.js (WebGL2 + UnrealBloomPass + GLSL Shader) + glTF 2.0 (.glb) + Electron** 构建的单机 5v5 MOBA 游戏：

- **21 个高精度二进制 `.glb` 3D 模型**（`public/models/champions/*.glb` 与 `public/models/structures/*.glb`）：16 位英雄专属装甲/武器/发型/披风/尾巴多部件 PBR 模型 + 防御塔/水晶/主水晶/炼狱亚龙/纳什男爵，由 `GLTFLoader` 加载，并原生支持 `AnimationMixer`（将你自己的外部 `.glb` 放进同名路径即可无缝替换！）。
- **16 位全位置英雄 × 64 个主动技能 + 16 个被动**：
  - 上单：**盖伦、德莱厄斯、墨菲特**
  - 打野：**盲僧、阿木木**
  - 中单：**阿狸、拉克丝、亚索（真实风墙拦弹道 + Q3 旋风接大）、劫（影分身同步 Q/E + 换位 + 死亡印记）**
  - 射手：**伊泽瑞尔、艾希、金克丝（Q 机枪/火箭筒切换 + 夹子 + 全图火箭）、薇恩（三环真伤 + 翻滚隐身 + 钉墙）**
  - 辅助：**布里茨、索拉卡、锤石（钩锁二段 + 灯笼 + 五边形幽冥牢笼）**
- **深度画质优化**：2048×2048 手绘 PBR 贴图（漫反射 + 法线凹凸 + 粗糙度）、自定义 **GLSL 流动河道水体着色器**、**UnrealBloomPass 辉光后处理 + ACES Filmic 色调映射**（左上角可一键切换高画质 Bloom / 流畅模式）、基地发光方尖碑、动态火炬光源、飘动萤火虫与 3×3 羽化战争迷雾。
- **空间分层音效与语音播报**：基于 Web Audio API 的立体声声像衰减、分层剑刃/风啸/爆炸/激光/防塔告警/金币音效、峡谷微风环境底噪与击杀语音播报。
- **一键打包 Windows `.exe` 桌面单机版**：内置完整 Electron + `electron-builder` 配置与自定义 256×256 图标。

## 在 Windows `F:\lol` 本地开发、运行与打包 `.exe`

```powershell
# 1. 拉取最新代码
git clone https://github.com/liukui2993/lol.git F:\lol
cd F:\lol

# 2. 安装依赖
npm install

# 3. 浏览器开发调试（VS Code 打开 F:\lol）
npm run dev

# 4. 直接以桌面端 Electron 窗口启动（支持 F11 全屏）
npm run electron:start

# 5. 一键编译打包 Windows 可执行 .exe（推荐：直接双击根目录 build-exe.bat！）
#    或者在终端运行：
.\build-exe.bat
#    或 PowerShell 脚本（支持 -PortableOnly 仅打单文件绿色版）：
.\build-exe.ps1 -PortableOnly

#    也可以直接通过 npm 命令打包：
npm run build:exe
```

> 提示：如需重新生成全部 21 个 `.glb` 3D 模型或替换图标，可运行 `npm run generate:models` 与 `npm run generate:icon`。

## 经典 LOL 操作键位

| 按键 | 功能 |
|---|---|
| **右键** | 移动 / 选中并普攻敌方英雄、小兵、野怪或防御塔 |
| **A + 左键** | 显示普攻射程圈并执行攻击移动（走 A） |
| **Q / W / E / R** | 向鼠标方向施放英雄技能（支持亚索 Q3/风墙、劫 W2 换位、锤石 Q2 飞锁等） |
| **Ctrl + Q/W/E/R** | 快捷升级对应技能（也可点击技能上方金色 `+` 按钮） |
| **D / F** | 召唤师技能（闪现 / 点燃或治疗） |
| **4** | 在鼠标位置放置侦查守卫（插眼开视野） |
| **B / S** | 回城泉水（4 秒）/ 立即停止 |
| **P / Tab** | 打开装备商店 / 按住查看 5v5 实时战绩板 |
| **Y / Space / F11** | 锁定/自由视角 · 视角回中 · 桌面端全屏切换 |
