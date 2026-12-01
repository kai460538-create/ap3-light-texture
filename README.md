# AP3 · 光照与纹理场景 —— 光影展厅

| 项目 | 内容 |
| --- | --- |
| 课程 | 计算机图形学应用实践 |
| 任务 | AP3 光照与纹理场景（10 分） |
| 学生 | 杨开（2406100426，软件 242 班） |
| 技术 | 原生 WebGL2 + GLSL ES 3.00，无任何第三方图形库 |

一个 12×12、高 5 的室内展厅：方向光从后墙高处的窗户射入，台灯在左侧提供暖黄色点光，地面接收两种光源的阴影；展品包括镀铬镜面球、抛光金环、木箱和半透明玻璃球。

## 一、运行方式

项目支持三种打开方式，无需安装任何依赖：

1. **直接双击 `index.html`**：`file://` 下浏览器会拦截本地纹理读取，程序检测到该协议后自动注入内嵌的 base64 资源（`js/assets/assets-data.js`），双击即可运行。
2. **本地服务器**：在项目目录执行 `python -m http.server 8123`，浏览器访问 `http://127.0.0.1:8123`，此模式加载原始图片文件。
3. **公网 URL**：部署在 GitHub Pages，点击链接即可运行：
   - 演示地址：https://kai460538-create.github.io/ap3-light-texture/
   - 源码仓库：https://github.com/kai460538-create/ap3-light-texture

要求浏览器支持 WebGL2（Chrome、Edge、Firefox 近年版本均可）。

## 二、目录结构

```
AP3/
├── index.html              # 入口页，按顺序加载全部脚本
├── Common/                 # MV.js / initShaders.js（矩阵与着色器工具）
├── js/
│   ├── core/               # 上下文、VAO 网格、几何注册表、资源加载
│   ├── geometry/           # 球/盒/圆柱/锥台/圆环等几何生成、切线计算
│   ├── scene/              # 相机、光源、材质、物体、场景容器
│   ├── render/
│   │   ├── shaders/        # phong / pick / outline / sky / depth 等着色器
│   │   ├── renderer.js     # 渲染管线总装（六段 pass）
│   │   ├── shadow-map.js   # 方向光阴影贴图
│   │   ├── point-shadow.js # 点光 6 面 3×2 图集
│   │   ├── picker.js       # 颜色编码拾取
│   │   └── ...
│   ├── ui/                 # HUD 状态窗与声明式参数面板
│   ├── config/             # 全局配置与场景声明（全部物体/材质/光源都在这里）
│   └── assets/              # 内嵌 base64 资源
├── textures/               # 7 张位图纹理与高度/法线图
├── env/                    # cubemap 六面图
├── screenshots/            # 正式截图
└── tools/                  # 资源生成、截图、打包等 Python/Node 脚本
```

## 三、实现要点

### 1. 手写 Phong 着色器与三分量开关

顶点着色器输出世界坐标、法线和 UV；片元着色器手写 Phong 模型，环境光、漫反射、镜面反射三个分量各自带独立 uniform 开关，可只开其中任意一个：

- 环境光采用半球模型（上方冷天光、下方暖地面反弹），比单个常数环境光更有体积感；
- 漫反射项为 \(k_d(\mathbf{N}\cdot\mathbf{L})\)；
- 镜面项为 \(k_s(\mathbf{R}\cdot\mathbf{V})^n\)，反射向量 \(\mathbf{R}=\operatorname{reflect}(-\mathbf{L},\mathbf{N})\)；
- 曝光、高光指数、环境光强度等参数全部经面板实时调节。

### 2. 位图纹理与 UV 数据流

地面、墙面、木箱、展台、灯罩共使用 7 张位图纹理，通过 `gl.texImage2D` 上传，顶点携带 UV 坐标，片元着色器按 UV 采样得到表面颜色。数据流为：

```
顶点 UV 属性 → 插值得到片元 UV → 采样纹理 → 与 Phong 光照项相乘 → 片元颜色
```

UV 展开示意与数据流图见 `screenshots/uv_layout.png`、`screenshots/texture_dataflow.png`。

### 3. 立方体环境贴图（cubemap）

环境贴图为 512² 的六面立方图，由脚本程序化生成，模拟室内柔光箱照明。高反射物体按视线方向求反射向量后采样 cubemap，并叠加菲涅尔项（掠射角反射更强）。镀铬镜面球反射率为 1.0，金环、地面等按各自材质的反射率部分反射。

### 4. 阴影贴图：两遍渲染

**方向光阴影（P6）**：

- 第一遍：以光源位置架设正交相机，把场景深度渲染进 2048² 的深度纹理（FBO）；
- 第二遍：主渲染时把片元变换到光源空间，与深度纹理比较，深度更大即处于阴影中；
- PCF 多点采样柔化影缘，柔和度、深度偏移、法线偏移、贴图尺寸均可在面板调节；按 V 键可把深度图叠在左下角观察。

**点光立方阴影（选做 E2）**：点光在六个方向各渲染一次深度，拼成 3×2 图集，主 pass 中按“片元到灯泡”的方向算出面号与面内 UV，采样比较距离后得到点光阴影。

开口灯罩在方向光阴影图里的投影天然带空洞（开口处没有三角形覆盖），我用一个只进阴影 pass、不进主 pass 的辅助圆盘（`shadowOnly`）把投影补实，它不参与点光阴影，不挡灯向下的光。

### 5. 颜色编码拾取与高亮

每个物体用唯一 ID 编码成颜色，单击时把场景以 ID 色渲染进离屏 RGBA 缓冲，只 `readPixels` 鼠标下的一个像素还原物体编号。选中物体立即描边高亮，面板同步切换为该物体的材质参数，调参直接作用在选中物体上。

### 6. 自适应画质

- 启动时检测渲染器，若为 SwiftShader 等软件渲染，直接进入流畅档（渲染缓冲 65%、硬阴影）；
- 运行时按帧时间自动调档：低于约 30 fps 降档、稳定高于约 50 fps 升档，每档至少停留 2 秒防抖；
- 面板可关闭自动调节或手动选档，也可用 URL 参数 `quality=high|balanced|low` 固定。

### 7. 选做 E3：着色模型对比

除 Phong 外实现了 Blinn-Phong（半程向量 \(\mathbf{H}=\operatorname{normalize}(\mathbf{L}+\mathbf{V})\)）与 Toon 卡通着色（\(\mathbf{N}\cdot\mathbf{L}\) 阶梯量化、硬阈值高光），用 scissor 切左右两个视口同屏对比，两边各算一次投影宽高比，画面不变形。

## 四、交互说明

| 操作 | 效果 |
| --- | --- |
| 左键拖动 | 环绕视角 |
| 左键单击 | 拾取物体并高亮 |
| 中键拖动 | 平移视角 |
| 滚轮 | 缩放 |
| 1 / 2 / 3 | 切换环境光 / 漫反射 / 镜面分量 |
| 0 | 三分量全开 |
| N | 表面细节轮换：关闭 → 法线 → 凹凸 |
| S / P | 方向光阴影 / 点光阴影开关 |
| V | 阴影深度图可视化 |
| B / T / C | 着色模型分屏对比 |
| 空格 | 暂停 / 继续自动旋转 |
| R / Esc / H | 重置视角 / 取消选中 / 帮助 |

常用 URL 参数：`cam=方位角,仰角,距离`、`target=x,y,z`、`comp=ambient,diffuse,specular`、`surface=off|normal|bump`、`shadow=0`、`pshadow=0`、`quality=high|balanced|low`、`ui=scene`（隐藏界面只留场景）。

## 五、截图索引

| 内容 | 文件 |
| --- | --- |
| 全场景主视图 | `screenshots/hero_full.png` |
| 三分量四种组合（2×2） | `screenshots/light_components_2x2.png` |
| UV 展开 / 纹理数据流 | `screenshots/uv_layout.png`、`screenshots/texture_dataflow.png` |
| 方向光阴影开 / 关 | `screenshots/shadow_on.png`、`screenshots/shadow_off.png` |
| 阴影深度图叠层 | `screenshots/depth_map.png` |
| 点光阴影开 / 关 | `screenshots/point_shadow_on.png`、`screenshots/point_shadow_off.png` |
| 拾取描边 | `screenshots/pick_ring.png`、`screenshots/pick_wood.png`、`screenshots/pick_mirror.png` |
| 环境反射开 / 关 | `screenshots/env_on.png`、`screenshots/env_off.png` |
| E1 法线 / 凹凸 | `screenshots/e1_off.png`、`screenshots/e1_normal.png`、`screenshots/e1_bump.png` |
| E3 分屏对比 | `screenshots/e3_blinntoon.png`、`screenshots/e3_phongblinn.png` |
| 台灯近景 / 面板全貌 | `screenshots/lamp_close.png`、`screenshots/panel_full.png` |

## 六、参考与出处

- `Common/MV.js`、`Common/initShaders.js` 基于教材配套示例代码（Edward Angel《Interactive Computer Graphics》课程资源），在 AP2 项目基础上扩展，矩阵为列主序；
- 阴影贴图原理参考教材第 8 章及 WebGL 官方阴影示例思路，具体代码全部自行编写；
- 全部纹理与 cubemap 由 `tools/gen_assets.py` 程序化生成，不涉及外部版权素材；
- 除上述工具文件外，场景、着色器、渲染管线、拾取与界面代码均为独立完成。
