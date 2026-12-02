# AP3 · 光照与纹理场景

杨开，2406100426，软件 242 班。WebGL2 + GLSL。

场景是一个 12×12 的室内展厅：天空环境有光，后墙高处有一扇窗，模拟有一个方向光从后面照；左侧一盏台灯提供暖黄色点光。展品有镜面球、金环、木箱、玻璃球，地面接收两种光的阴影。

## 运行

直接双击 `index.html` 就行。浏览器在 `file://` 下不允许读本地图片，程序检测到这个协议会改用内嵌的 base64 资源，不用做任何配置。

也可以在项目目录跑 `python -m http.server 8123`，访问 `http://127.0.0.1:8123`，这种方式加载原始图片。

公网地址：https://kai460538-create.github.io/ap3-light-texture/

## 目录

```
Common/        矩阵和着色器工具
js/
  core/        GL 上下文、VAO、资源加载
  geometry/    几何生成
  scene/       相机、光源、材质、物体
  render/      渲染管线、阴影、拾取、各着色器
  ui/          HUD 和参数面板
  config/      场景里所有物体、材质、光源的配置
textures/      位图纹理、法线图、高度图
env/           环境立方图六面
screenshots/   截图
tools/         生成资源和截图的脚本
```

## 实现

**Phong 着色器**：顶点着色器输出世界坐标、法线、UV，片元着色器手写环境、漫反射、镜面三个分量，各自带开关，参数面板实时调。环境光用半球模型，上面偏冷、下面偏暖。

**纹理**：地面、墙、木箱、展台、灯罩共 7 张位图，按 UV 采样。UV 展开图见 `screenshots/uv_layout.png`，数据流图见 `screenshots/texture_dataflow.png`。

**环境反射**：六面立方图由脚本生成，模拟室内柔光箱。反射物体按视线方向求反射向量采样 cubemap，加了菲涅尔项，掠射角反射更强。

**方向光阴影**：两遍渲染。第一遍从光源位置渲染一张深度图，第二遍把每个片元变换到光源空间，和深度图比较，被挡住就压暗。PCF 多点采样柔化边缘，贴图尺寸、偏移、柔和度都能在面板调，按 V 可以把深度图叠在画面上看。

**点光阴影**：以台灯为中心渲染六个方向的深度，拼成 3×2 图集，片元按自己相对灯泡的方向找对应面采样。

灯罩是开口的，在方向光阴影图里投影中间会留一个洞。我加了一个只进阴影 pass、不进主画面的辅助圆盘把投影补实，它不参与点光阴影，不挡灯向下的光。

**拾取**：每个物体分配一个 ID 编码成颜色，单击时把场景用 ID 色画一遍，只读鼠标那一个像素得到物体编号。选中的物体描边，面板跟着切到它的材质参数。

**自适应画质**：启动时如果检测到软件渲染（SwiftShader），直接用低画质档；运行时按帧时间自动调档，太卡就降，帧率富余就升，每档至少停 2 秒。面板里可以手动选档，也可以用 `?quality=` 固定。

**选做部分**：另外实现了 Blinn-Phong 和 Toon 着色，用 scissor 分屏和 Phong 同屏对比。

## 操作

| 操作 | 功能 |
| --- | --- |
| 左键拖动 / 单击 | 环绕 / 拾取 |
| 中键拖动 | 平移 |
| 滚轮 | 缩放 |
| 1 / 2 / 3 | 切换环境、漫反射、镜面分量 |
| N | 法线贴图、凹凸贴图轮换 |
| S / P | 方向光、点光阴影开关 |
| V | 深度图叠层 |
| B / T / C | 分屏对比 |
| 空格 | 暂停自动旋转 |
| R / Esc / H | 重置视角 / 取消选中 / 帮助 |

URL 参数常用的有 `cam=方位角,仰角,距离`、`target=x,y,z`、`comp=ambient,diffuse,specular`、`surface=off|normal|bump`、`shadow=0`、`pshadow=0`、`quality=high|balanced|low`、`ui=scene`。

## 截图

**全场景**

![全场景](screenshots/hero_full.png)

**三分量四种组合**（全开 / 只开环境 / 只开漫反射 / 只开镜面）

![三分量对比](screenshots/light_components_2x2.png)

**纹理 UV 展开与数据流**

<img src="screenshots/uv_layout.png" width="49%"> <img src="screenshots/texture_dataflow.png" width="49%">

**方向光阴影**（开 / 关 / 深度图）

<img src="screenshots/shadow_on.png" width="32%"> <img src="screenshots/shadow_off.png" width="32%"> <img src="screenshots/depth_map.png" width="32%">

**点光阴影**（开 / 关）

<img src="screenshots/point_shadow_on.png" width="49%"> <img src="screenshots/point_shadow_off.png" width="49%">

**拾取描边**（金环 / 木箱 / 镜面球）

<img src="screenshots/pick_ring.png" width="32%"> <img src="screenshots/pick_wood.png" width="32%"> <img src="screenshots/pick_mirror.png" width="32%">

**环境反射**（开 / 关）

<img src="screenshots/env_on.png" width="49%"> <img src="screenshots/env_off.png" width="49%">

**法线贴图与凹凸贴图**（关闭 / 法线 / 凹凸）

<img src="screenshots/e1_off.png" width="32%"> <img src="screenshots/e1_normal.png" width="32%"> <img src="screenshots/e1_bump.png" width="32%">

**分屏对比**（Blinn 与 Toon / Phong 与 Blinn）

<img src="screenshots/e3_blinntoon.png" width="49%"> <img src="screenshots/e3_phongblinn.png" width="49%">

**台灯近景与参数面板**

<img src="screenshots/lamp_close.png" width="49%"> <img src="screenshots/panel_full.png" width="49%">

## 出处

`Common/MV.js` 和 `initShaders.js` 来自教材配套代码，在 AP2 基础上改的。纹理和环境图都是 `tools/gen_assets.py` 生成的，没有用外部素材。其余代码自己写的。
