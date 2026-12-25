# Forma Studio 项目分析

## 1. 项目定位

Forma Studio 是一个基于 Three.js、TypeScript 和 Potto 的 3D 多场景应用。当前包含两个主菜单：

1. **Forma CAD**：轻量级 3D 网格场景编辑器。
2. **Santa Ski**：第三人称 3D 圣诞老人雪山滑雪游戏。

两个页面共享同一个全局导航和 Three.js 依赖，通过 URL 哈希 `#cad`、`#ski` 切换。CAD 页面提供基础几何体编辑、撤销重做、JSON 项目读写和 OBJ/STL 导出；Santa Ski 页面同时支持桌面键盘和手机端圆形方向转盘、跳跃键、横屏全屏、障碍碰撞、礼物收集、跳跃与无尽距离计分。

CAD 部分更接近“3D 场景编辑器”，不是完整的参数化 CAD 或实体建模内核。当前没有草图约束、特征树、布尔运算、B-Rep/NURBS 曲面、倒角或装配约束。

## 2. 项目结构

```text
forma-cad/
├── app.toml                 # Potto 应用清单
├── index.html               # 全局导航、CAD 与游戏页面骨架
├── styles.css               # 全套界面和布局样式
├── src/
│   ├── navigation.ts        # 基于哈希的页面导航
│   ├── main.ts              # Forma CAD 场景、交互和业务逻辑
│   └── game.ts              # Santa Ski 3D 游戏逻辑
├── potto.lock               # Three.js 依赖锁定信息
├── potto.verify.toml        # 端到端行为验证契约
├── tsconfig.json            # TypeScript 配置
├── screenshots/             # 验证截图和辅助画布数据
├── .potto/                  # Potto 缓存、类型声明、快照和验证结果
└── dist/                    # 生成的 macOS、Windows 和 Web 构建
```

## 3. 文件职责

### 3.1 `index.html`

定义应用静态 DOM 骨架：

- 全局导航：Forma 品牌、CAD 工作台和 Santa Ski 菜单。
- 顶部工具栏：新建、打开、保存、撤销、重做、复制、删除、OBJ、STL。
- 左侧建模面板：几何体、变换工具、视图和显示选项。
- 中央 `<canvas id="viewport">`：Three.js WebGL 渲染区域。
- 右侧面板：场景对象列表和属性检查器。
- 底部状态栏：操作状态、对象数、三角面数和 FPS。
- 隐藏的 `<input type="file">`：Web 端打开项目。
- 游戏画布 `<canvas id="ski-canvas">`、开始/暂停/结算覆盖层、HUD、速度表和按键提示。

页面按顺序加载 `navigation.ts`、`game.ts` 和 `main.ts`。

### 3.2 `styles.css`

负责全部界面样式，不参与 WebGL 内部渲染。主要结构是：

- 使用 CSS 变量统一颜色、边框和状态色。
- 定义全局导航、页面容器和 `hidden` 页面切换规则。
- 使用 Grid 将窗口分为顶部栏、工作区和状态栏。
- 将工作区分为左侧工具栏、中央 3D 视口和右侧属性面板。
- 定义按钮、输入框、滑块、对象列表、属性检查器和状态栏样式。
- 定义 Santa Ski 的 HUD、状态标签、速度表、桌面按键条、手机方向转盘、跳跃键、全屏降级和布局编辑器。
- 在宽度小于 1100px 时缩减左右面板宽度。

### 3.3 `src/navigation.ts`

负责双页面路由：

- 读取 `#cad` 或 `#ski`。
- 点击菜单时同步按钮激活态、`aria-current` 和页面显示状态。
- 使用 `history.replaceState` 写入当前菜单哈希。
- 派发 `forma:pagechange` 事件，让游戏在离开页面时暂停并刷新尺寸。

### 3.4 `src/main.ts`

Forma CAD 的核心文件，承担以下职责：

- 初始化和配置 Three.js 场景。
- 定义场景对象和应用状态。
- 创建几何体与标准材质。
- 处理对象选择、变换和属性编辑。
- 处理透视/正交相机、预设视角和聚焦。
- 实现 JSON 序列化、保存和打开。
- 实现基于场景快照的撤销与重做。
- 实现 OBJ 和 STL 导出。
- 绑定按钮、输入框、键盘和 Canvas 事件。
- 运行帧渲染循环并计算 FPS。

### 3.5 `src/game.ts`

Santa Ski 的核心游戏模块，包含：

- 雪山地形高度函数、顶点着色和阴影。
- 远山、松林和起点拱门。
- 由基础几何体拼装的圣诞老人、雪板、雪杖和礼物袋。
- 圆木、雪岩、雪人和护栏四类障碍。
- 礼物收集、障碍碰撞、跳跃、刹车、倒滑和转向。
- 圆形方向转盘、跳跃触控、多指状态、自定义位置和大小、localStorage 持久化。
- 浏览器 Fullscreen API、横屏锁定及页面内全屏降级。
- 跟随相机、动态 FOV、降雪粒子、阴影和游戏 HUD。
- 开始、暂停、摔倒和重新开始状态机。

### 3.6 `app.toml`

Potto 应用清单，声明：

- 页面入口 `index.html`。
- 应用 ID、名称和版本。
- Three.js `0.172.0` 依赖。
- 文件、对话框和事件权限。
- 桌面窗口尺寸、最小尺寸、背景和标题栏模式。

主要权限包括：

- `app_data = true`
- `events = true`
- `fs_read = ["$DATA", "$DIALOG", "$DROPPED"]`
- `fs_write = ["$DATA", "$DIALOG"]`
- `net = []`
- `exec = []`
- `clipboard = "none"`

### 3.7 `potto.lock`

固定依赖版本、模块来源、离线文件路径和 SHA-256 哈希。当前锁定了：

- `three@0.172.0`
- `OrbitControls`
- `TransformControls`

它使项目不依赖 `node_modules`，也能让构建结果稳定复现。

### 3.8 `potto.verify.toml`

定义 13 组声明式端到端契约：

1. 添加几何体。
2. 复制并删除对象。
3. 撤销并重做。
4. 切换变换工具和全局线框。
5. 隐藏网格并切换顶视图。
6. 通过导航切换到 Santa Ski 并自动进入全屏。
7. 开始滑雪。
8. 空格键跳跃。
9. 按住 W 后滑雪功率与蹬雪频率提升。
10. W/A/D/S 前进、转向和刹车。
11. 手机转盘前进、转向、倒滑和跳跃触控。
12. 转盘位置、大小和 localStorage 持久化。
13. 返回 CAD、自动退出全屏并确认原页面正常显示。

每组契约都由 `requires`、`actions` 和 `ensures` 组成，用来验证页面元素状态、对象数量、Canvas 非空以及运行时错误。

### 3.9 `tsconfig.json`

TypeScript 编译配置：

- 目标为 ES2022。
- 使用 ESNext 和 Bundler 模块解析。
- 开启 `strict`。
- 设置 `noEmit`，只做类型检查。
- 包含 `src` 和 `.potto/potto-sys.d.ts`。

### 3.10 `screenshots/`

- `initial.png`：执行验证契约前的界面截图。
- `verify.png`：执行验证契约后的界面截图。
- `santa-ski-start.png`：Santa Ski 开始界面。
- `santa-ski-play.png`：开始滑行与空格跳跃状态。
- `santa-ski-cadence.png`：按住 W 时的蹬雪节奏和肢体动作。
- `santa-ski-run.png`：前进、转向和刹车后的滑行状态。
- `santa-ski-mobile-layout.png`：手机按键布局编辑状态。
- `santa-ski-mobile.png`：390px 手机视口的开始界面。
- `initial.miora`：辅助画布数据，不参与应用运行。

### 3.11 `.potto/`

Potto 自动生成的目录，主要包括：

- `.potto/pkg/`：离线 Three.js 模块。
- `.potto/potto-sys.d.ts`：Potto 系统 API 类型。
- `.potto/snapshots/`：源码快照。
- `.potto/verdict.json`：最近一次验证结果。

现有验证记录显示：30/30 项检查通过，13/13 组行为契约通过。

### 3.12 `dist/`

生成的发布产物：

- `dist/Forma Studio.app`：macOS 应用。
- `dist/Forma Studio.exe`：Windows 应用。
- `dist/forma-studio-web/`：静态 Web 应用。

Web 版本包含编译后的 `main.js`、Potto bridge、Three.js 离线模块，以及注入了 import map 的页面入口。

### 3.13 `.gitignore`

忽略 `.potto/`、`dist/`、`screenshots/` 和 `.DS_Store`。

## 4. 核心数据模型

### 4.1 场景节点

每个运行时对象由一个 `SceneNode` 表示：

```ts
interface SceneNode {
  id: number;
  name: string;
  kind: PrimitiveKind;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}
```

所有节点保存在 `nodes` 数组中。对象的名称、ID 和类型保存在 `SceneNode` 上，而位置、旋转、缩放、材质和可见性直接保存在 Three.js `Mesh` 上。

### 4.2 持久化快照

`SceneSnapshot` 只保存可序列化数据：

```ts
interface SceneSnapshot {
  format: "forma-cad-scene";
  version: 1;
  nodes: NodeSnapshot[];
}
```

每个 `NodeSnapshot` 包含：

- 几何体类型。
- 名称。
- 位置、旋转和缩放。
- 颜色。
- 金属度、粗糙度和透明度。
- 线框状态。
- 可见性。

快照不保存 Three.js `Mesh`、几何体实例、对象 ID 或控制器状态。

## 5. Three.js 场景原理

### 5.1 渲染器

主程序为 Canvas 创建 `WebGLRenderer`，并开启：

- 抗锯齿。
- 设备像素比限制，最多使用 2x。
- 阴影贴图。
- 软阴影。
- ACES Film 色调映射。

### 5.2 场景与相机

应用同时创建两个相机：

- `PerspectiveCamera`：透视投影。
- `OrthographicCamera`：正交投影。

两个相机共享同一套 `OrbitControls`。切换投影时，代码复制另一个相机的位置和旋转，然后把 `OrbitControls` 和 `TransformControls` 的相机引用替换为新相机。

### 5.3 灯光与空间参照

场景包含：

- 半球光，提供基础环境照明。
- 主方向光，产生明暗和阴影。
- 蓝色补光。
- `GridHelper` 参考网格。
- `AxesHelper` 坐标轴。
- 只接收阴影的地面。

### 5.4 几何体和材质

几何体通过 Three.js 基础构造器生成：

- `BoxGeometry`
- `SphereGeometry`
- `CylinderGeometry`
- `ConeGeometry`
- `TorusGeometry`
- `PlaneGeometry`
- `IcosahedronGeometry`
- `TorusKnotGeometry`

每个 Mesh 使用独立的 `MeshStandardMaterial`，所以每个对象可以单独调整颜色和材质参数。

新增对象先按行列排列，再通过 `Box3` 计算包围盒，把位置调整到地面之上。

## 6. 交互实现

### 6.1 选择对象

点击 Canvas 时，应用执行以下步骤：

1. 把鼠标客户端坐标转换成标准化设备坐标。
2. 使用当前相机创建 `Raycaster`。
3. 与所有可见 Mesh 求交。
4. 取得距离相机最近的交点。
5. 通过 `mesh.userData.nodeId` 找到场景节点。

选中对象后：

- `TransformControls` 附着到 Mesh。
- `BoxHelper` 显示包围盒。
- 场景列表高亮对应项。
- 属性检查器填充对象属性。
- 删除和复制按钮变为可用。

### 6.2 移动、旋转和缩放

`TransformControls` 提供三轴手柄。拖动时：

- 禁用 `OrbitControls`，防止同时转动视角。
- 实时刷新包围盒、属性输入框和 HUD。
- 拖动结束后把整个场景状态加入撤销历史。

属性检查器也可以直接修改相同数据，因此手柄拖拽和数值输入最终操作的是同一组 Mesh transform。

### 6.3 视角控制

`OrbitControls` 负责：

- 左键旋转视角。
- 右键平移。
- 滚轮缩放。

预设视角通过计算相对于 `orbit.target` 的方向向量来设置相机位置。聚焦选中对象时，先计算对象世界包围盒的中心和尺寸，再按包围盒大小移动相机和轨道目标点。

## 7. 撤销与重做原理

撤销系统没有使用命令模式或差异补丁，而是使用完整 JSON 快照：

```text
history: string[]
historyIndex: number
```

每次发生可撤销修改后：

1. 调用 `serialize()` 把整个场景转成 JSON 字符串。
2. 移除当前位置之后的重做分支。
3. 追加新快照。
4. 最多保留 80 个快照。

撤销或重做时：

1. 移动 `historyIndex`。
2. 解析目标 JSON。
3. 调用 `disposeAll()` 移除现有 Mesh，并释放 geometry 和 material。
4. 调用 `loadSnapshot()` 重新创建全部对象。

这个方案代码量少、行为直观，但每次撤销都要重建整个场景，不适合非常大的场景。撤销历史只包含几何场景数据，不包含相机、当前工具、网格开关和投影模式。

## 8. 文件保存与打开

项目格式为自定义 JSON：

```json
{
  "format": "forma-cad-scene",
  "version": 1,
  "nodes": []
}
```

打开文件时，程序检查顶层 `format` 和 `nodes`，然后销毁旧场景并根据快照重建对象。

桌面端和 Web 端使用不同实现：

- 桌面端调用 `potto:sys` 的文件对话框和 `fs` API。
- Web 端使用 `<input type="file">`、`FileReader`、`Blob` 和下载链接。

`app.toml` 中的 `fs_read` 和 `fs_write` 权限决定桌面端允许访问哪些路径。

## 9. OBJ 与 STL 导出

### 9.1 OBJ

OBJ 导出过程：

1. 遍历所有可见对象。
2. 更新对象的 `matrixWorld`。
3. 将每个局部顶点变换到世界坐标。
4. 输出 `v` 顶点记录。
5. 输出 `f` 三角面记录。
6. 为下一个对象的顶点索引增加偏移量。

当前 OBJ 只导出顶点和面，不包含法线、UV、材质库或颜色。

### 9.2 STL

STL 导出过程：

1. 遍历所有可见对象。
2. 把三角形三个顶点变换到世界坐标。
3. 用两条边的叉积计算三角形法向量。
4. 输出 ASCII STL 的 `facet normal` 和三个 `vertex`。

OBJ 和 STL 导出的都是三角网格，不是参数化 CAD 实体。

## 10. Santa Ski 游戏原理

### 10.1 地形与场景

游戏不加载外部模型或贴图，而是完全使用 Three.js 几何体和程序化数据构建：

- `terrainHeight(x, z)` 根据下坡距离、两侧山谷坡度和正弦起伏计算雪面高度。
- 地形由 4 个 `PlaneGeometry` 雪道区块组成，逐顶点写入高度、颜色和法线，并在玩家经过后循环到前方。
- 天空使用跟随相机的顶点色球体穹顶，从地平线浅青渐变到高空的冷蓝。
- 远山使用带山脊扰动的低多边形山体，并在山脚、中段和峰顶写入蓝灰到积雪的顶点色。
- 松树、远山、圣诞老人、礼物、雪人、圆木和护栏都由共享基础几何体组合。
- 地形、远山、松树、障碍和礼物均使用对象池循环，因此赛道距离没有上限。
- 降雪使用 `THREE.Points` 和六角枝晶 CanvasTexture 雪晶贴图，粒子区域跟随相机，掉落后循环回到上方。
- 主方向光跟随玩家移动，使阴影范围始终覆盖当前雪道。

### 10.2 操控与物理

- `W`：增加前进速度，最高约 31 个场景单位每秒，同时提高蹬雪功率和动作频率。
- `A / D`：改变前进方向，并根据速度产生转向幅度。
- `S`：先快速刹车，速度降到零后进入低速倒滑。
- `Space`：角色落地时向上施加初速度，重力逐帧减小垂直速度。

角色沿局部 `-Z` 方向前进，根据偏航角计算前向向量。每帧更新 X/Z 位置、跳跃高度、地形高度、雪板倾斜和雪杖摆动。

圣诞老人模型采用连续 `LatheGeometry` 红袍、弯折帽尖、分层白胡须、绿色围巾、独立肩肘关节、手套、雪靴和带白色条纹的雪板。按住 `W` 时：

- 双腿沿雪板交替前后滑行。
- 双臂和雪杖按相反相位摆动。
- 身体随蹬雪节奏上下起伏。
- 围巾、帽尖和雪板随速度与转向产生惯性和倾斜。

连续按住 `W` 会逐渐提升蹬雪功率；重复点按 `W` 会叠加节奏增益，松开后功率、频率和动作幅度平滑回落。

### 10.3 障碍与计分

障碍记录包围尺寸和最低腾空高度。当角色水平进入障碍范围且 `jumpOffset` 低于该障碍的净空阈值时触发摔倒；只有跳得足够高才能越过。

礼物按球形距离检测收集，每个增加 100 分。当前分数由无限滑行距离、礼物分数和跳跃次数组成。

### 10.4 相机与状态机

第三人称相机始终位于圣诞老人后方和目标前方之间，通过指数阻尼平滑跟随。速度提高时 FOV 会小幅增加。

游戏状态包括：

- `ready`：等待开始。
- `playing`：正常滑行。
- `paused`：切换导航或窗口失焦时暂停。
- `crashed`：撞上障碍。

赛道没有终点，也不再计算百分比进度条；HUD 距离会持续增长。

### 10.5 手机端输入与按键布局

手机端使用两个主要触控区域：

- 左侧圆形方向转盘：左右控制转向，向上前进，向下先刹车再倒滑。
- 右侧：跳跃按钮。

转盘使用 Pointer Events 和 `pointerId` 跟踪一根手指，输出归一化的二维向量。横轴在 `0.14` 死区外映射为连续转向值，纵轴映射为前进和倒滑；摇杆帽按照实际位移显示，松手后自动回中。

转盘和跳跃键使用不同 `pointerId`，可以左手控制方向的同时右手跳跃。进入布局模式后可以拖动两个控件，并通过滑块调整大小：转盘为 `96px-168px`，跳跃键为 `56px-112px`。位置按照屏幕归一化坐标保存到：

```text
forma:santa-ski:touch-layout:v2
```

调整后的布局会通过 `localStorage` 持久化，并提供“恢复默认”。

### 10.6 手机全屏

界面不再显示全屏按钮，全屏由页面生命周期自动管理：

1. 点击导航进入 Santa Ski 时，在同一次用户点击中请求 `host.requestFullscreen()`。
2. 全屏成功后调用 `screen.orientation.lock("landscape")` 锁定横屏。
3. 直接打开 `#ski` 链接时浏览器不允许无用户操作自动全屏，此时先启用 `mobile-game-fullscreen` 页面内全屏降级；点击“开始滑行”后自动补发原生全屏请求。
4. 点击游戏内“返回”、切回 CAD 或触发 `pagehide` 时，自动退出 Fullscreen、解除横屏锁定并移除降级样式。

兼容层同时支持标准 `requestFullscreen`、`webkitRequestFullscreen`、`webkitRequestFullScreen`、`webkitCancelFullScreen` 和 Firefox 的旧方向锁定接口。iOS Safari 无法原生全屏时自动使用固定定位的页面内全屏，并通过 `100dvh`、`-webkit-fill-available` 和 `visualViewport` 响应地址栏尺寸变化。

纯 JavaScript 无法绕过浏览器的地址栏限制：只有原生 Fullscreen API 成功时才能隐藏浏览器地址栏，降级模式只能最大化页面内容。

## 11. Potto 的作用

Potto 在这个项目中承担应用声明、依赖管理、系统能力桥接和跨平台构建：

- `app.toml` 描述应用、窗口、依赖和权限。
- `potto.lock` 固定 Three.js 模块和哈希。
- `.potto/pkg/` 提供离线 ESM 模块。
- `potto:sys` 统一桌面原生能力和 Web 降级能力。
- `dist/` 输出 macOS、Windows 和静态 Web 构建。
- `potto.verify.toml` 通过真实浏览器执行交互契约。

因此项目不需要 Vite、npm 或 `node_modules`。

## 12. 核心运行流程

```text
index.html 加载 styles.css
        │
        ├──navigation.ts 根据 #cad / #ski 激活菜单页面
        ├──game.ts 初始化 Santa Ski 场景、角色、障碍和游戏循环
        └──main.ts 初始化 Forma CAD 场景、交互和渲染循环

用户操作
  ├──切换导航
  │    └──更新哈希、按钮激活态和页面显示状态
  ├──CAD 编辑
  │    ├──修改 nodes / Mesh -> 刷新 UI -> 保存历史快照
  │    └──序列化或遍历 Mesh -> Potto fs 或浏览器下载
  └──Santa Ski
       ├──键盘、方向转盘和跳跃键汇总为统一输入
       ├──转盘横轴转向、纵轴前进 / 刹车倒滑
       ├──Fullscreen API + 横屏锁定 / 页面内全屏降级
       ├──每帧检测障碍和礼物
       └──更新 HUD、相机、降雪并渲染 WebGL
```

渲染循环每帧执行：

1. 更新 `OrbitControls`。
2. 更新选中对象的 `BoxHelper`。
3. 使用当前相机渲染场景。
4. 每 500ms 计算一次 FPS。

## 13. 当前设计边界

1. **对象状态不完全独立于 Three.js**：名称、ID 和类型保存在 `SceneNode`，变换、材质和可见性直接保存在 `Mesh` 上，很多操作需要从 Mesh 反向读取状态。
2. **撤销会重建全部对象**：实现简单，但场景较大时代价较高，对象 ID 也会重新分配。
3. **全局线框是破坏式切换**：开启全局线框会直接覆盖所有材质，关闭时统一设为 `false`，不会恢复各对象之前的独立线框设置。
4. **项目文件校验较浅**：目前只检查顶层 `format` 和 `nodes`，没有严格验证每个字段、数值范围或版本迁移。
5. **没有参数化建模内核**：所有对象都是独立 Mesh，不支持草图、特征树、布尔运算、打孔、切割或拓扑编辑。
6. **撤销范围有限**：只记录几何场景数据，不记录相机、视图、网格、投影模式和当前工具。
7. **滑雪采用街机式物理**：使用简化地形高度、包围盒障碍和固定重力，不是完整刚体碰撞或真实滑雪动力学。
8. **跨浏览器全屏存在平台能力差异**：Android Chrome 支持原生全屏与方向锁定；Safari、Firefox 会使用可用的标准或 WebKit/Firefox 旧接口，失败时自动降级为页面内全屏。地址栏只能在原生全屏成功后隐藏。
9. **当前没有手柄映射、震动和音效系统**。

