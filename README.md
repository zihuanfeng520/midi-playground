# MIDI Playground Web · 音樂方塊彈跳工坊

> **100% 純前端、免後端、免編譯、模型本機自託管** 的方塊彈跳音樂視覺化與音遊工坊。  
> 直接拖放 **MP3 / WAV / OGG / M4A / FLAC / MIDI / OSU / OSZ / 原版 ZIP**，即可在瀏覽器中即時生成炫酷方塊彈跳迷宮與 60fps 影片！

**線上體驗（GitHub Pages）**：<https://zihuanfeng520.github.io/midi-playground/>

![MIDI Playground Web Live Demo](./docs/media/demo.gif)

---

## 畫面預覽 / Screenshots

| 觀賞模式 · 無接縫霓虹隧道與智慧卡點引擎 | 音遊模式 · WebGL 著色器與特效控制面板 |
| :---: | :---: |
| ![觀賞模式主介面](./docs/media/hero.png) | ![特效主題與音遊模式](./docs/media/feature-visuals.png) |

---

## 核心特色

### 1. 三大可切換音訊卡點引擎（全部打包自託管，免外部 CDN）
| 引擎 | 技術原理 | 最適合場景 |
| --- | --- | --- |
| **SuperFlux + 節拍網格（預設 · 純 JS）** | 64 梅爾對數頻帶＋Böck (2013) 抗顫音最大濾波＋Ellis 動態規劃節拍追蹤與 1/8・1/16 網格吸附，支援 **律動節奏線（Groove）** 與 **純主旋律線（Mainline）** | 流行歌、電音、動漫翻唱，0 KB 載入、秒速即時重算 |
| **Essentia.js WASM（C++ 工業級 MIR）** | 本機打包 `essentia-wasm.web.wasm`，按需執行 C++ `RhythmExtractor2013` 與 `SuperFluxExtractor` | 精準 BPM 追蹤與多特徵拍點辨識 |
| **Spotify Basic Pitch AI（神經網路轉 MIDI）** | 本機打包 TensorFlow.js 與官方 Basic Pitch 模型（916 KB），辨識 88 鍵真實音高並附帶 **Skyline 主旋律提純** 與 **一鍵下載 `.mid`** | 鋼琴、純音樂、吉他、人聲主旋律轉譜 |

### 2. 全面相容常見音訊與原版／音遊譜面包
- 直接拖放 **`.mp3` / `.wav` / `.ogg` / `.m4a` / `.flac`** 自動分析卡點與 BPM。
- 原生支援 **`.osz`（osu! 譜面包）**：純前端零依賴解壓，自動載入原曲並顯示多難度切換選單。
- 原生支援 **原版 `midi-playground` `.zip` 歌曲包**（自動讀取 `metadata.json`、`*-mainlines.mid` 與音軌）及獨立 `.mid` / `.osu`（內建高速 PCM 合成器即時發聲）。
- 支援 **`.lrc` 同步歌詞匯入**（支援 UTF-8 / GB18030 / Big5、雙語同時間軸與歌詞偏移微調）：在播放進度條上方以極簡不喧賓奪主的**單行上翻滾動**呈現當前歌詞，拖入時不中斷音樂播放。
- 內建 **3 首程式合成示範曲**，打開網頁即可直接播放體驗。

### 3. 完整復刻並升級原版視覺與物理引擎
- **無接縫霓虹發光隧道**：離屏剪影外描邊技術，徹底消除走廊轉角矩形重疊縫隙。
- **前瞻軌道預覽線＋幽靈落點方塊**：清晰預判下一次撞擊牆面與時機。
- **曲終全景拉遠總覽**：樂曲播畢鏡頭平滑拉遠，展示整首歌雕刻出的完整霓虹迷宮。
- **PLL 鎖相單調音訊時鐘**：消除 Windows WASAPI `AudioContext.currentTime` 緩衝階梯抖動，鎖定高幀率絲滑移動。
- **9 種 WebGL 即時後處理著色器**：Bloom、Chromatic Aberration、RGB Split、Vignette、Barrel Blur、Pixelate、Art Film、ASCII、None（支援節拍脈衝聯動）。
- **12 款舞台配色主題**（含綠幕走廊／綠幕背景供創作者去背）、**4 種鏡頭跟隨模式＋`Tab` 自由鏡頭**、**固定 RNG 種子 / 不限音符上限 / 起跑倒數可調**。
- **內建 60fps WebM 影片錄製匯出**：直接錄製畫布與 Web Audio 音軌並下載 `.webm`。

---

## 快捷鍵一覽

| 按鍵 | 功能 |
| --- | --- |
| `Space` | 觀賞模式：播放 / 暫停；音遊模式：打擊節拍 |
| `Z` / `X` / 字母鍵 / 方向鍵 / 滑鼠點擊 | 音遊模式：打擊節拍 |
| `R` | 重新開始目前曲目 |
| `Tab` | 切換自由鏡頭（`WASD` 移動、`Shift` 加速、滾輪縮放） |
| `H` | 切換純淨無介面全螢幕模式（Zen Mode） |

---

## 部署至 GitHub Pages

本專案採用純靜態 HTML/CSS/JS，無需任何 `npm build` 流程：
1. 將檔案推送至 `main` 分支根目錄。
2. 前往 Repository 的 **Settings → Pages → Build and deployment**。
3. Source 選擇 **Deploy from a branch**，分支選擇 `main`、資料夾選擇 `/ (root)`，儲存後約 1–2 分鐘即可透過 GitHub Pages 訪問。

---

## 致謝與授權

- 靈感與核心迷宮演算法參考：[quasar098/midi-playground](https://github.com/quasar098/midi-playground)（GPL-3.0）
- 內建開源元件：[Essentia.js](https://mtg.github.io/essentia.js/)（AGPLv3）、[Spotify Basic Pitch](https://github.com/spotify/basic-pitch)（Apache-2.0）、[TensorFlow.js](https://www.tensorflow.org/js)（Apache-2.0）、[Lucide Icons](https://lucide.dev/)（ISC）
