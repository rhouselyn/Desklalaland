# 鼠标尾影接口

设置页中通过第三个「鼠标尾影」入口导入图片、GIF 或视频。转换在本地完成，素材与设置保存在 desklalaland 的本地数据目录（沿用 Preview 路径兼容已有素材）。桌面尾影将最多 192 个静态落点合成到一个鼠标穿透窗口，仅更新尾影所在的局部矩形；独立于壁纸的鼠标采样与绘制最高约 60 fps；暂停或全屏时释放窗口和帧缓存。

桌面与设置预览实时统计合成耗时和采样/动画回调间隔。持续超出帧预算约 500ms 后，从 60、45、30、24、20、15 fps 中选择可持续的绘制档位；连续约 3 秒有余量后逐档恢复。计时器采样与用户设置的每秒出现次数不随绘制降帧，出生帧、位置插值、阻力和淡出始终按实际经过的时间推进，不补绘积压帧。空闲不以低耗时假装恢复性能；预览尺寸与间距也按实际像素换算。合成缓存仅清理当前可见矩形，避免曾经的大范围尾影扩大后续每帧的清屏成本。

```js
// 在设置页上下文中：保存到素材库并选中，启用开关独立控制。
await DesklandTrails.importMedia(file, {
  background: 'auto', // auto | keep | white | black
  tolerance: 42,
  start: 0,          // 秒，GIF / 视频截取起点
  duration: 3,       // 最多 6 秒
  fps: 15           // 采样帧率 1–30，最多 90 帧
});

// 只转换，不保存：返回 name / width / height / cols / delays / png。
const atlas = await DesklandTrails.convert(file, {background: 'keep'});
```

输入为 `File` 或 `Blob`；Blob 应提供正确的 MIME 类型。支持浏览器可解码的 PNG、JPEG、WebP、GIF，以及 MP4 / WebM / MOV 中可解码的视频编码。GIF 使用 ImageDecoder 保留透明度和逐帧时长；视频通过逐帧定位采样。单文件不超过 40 MB，输出帧最长边 192 像素。超过 90 帧时截取前 90 帧；长视频通过 start 选择片段。动画 WebP 当前按静态图片导入。

自动去背景只移除与边界连通的相近纯色像素，保留内部同色细节；已有透明通道时保留透明度。复杂背景需要预先提供透明素材。去白 / 去黑可用于已有透明边框但仍需去除指定背景的素材。

运行参数为 `enabled`（默认 0）、`asset`、`rate`（每秒出现 1–60 次）、`size`（24–256 实际像素）、`opacity`（5–100%）、`speed`（25–400%，快进与慢放）、`life`（200–3000 毫秒）、`spacing`（0–100 实际像素）。停止移动后不再生成，已生成的对象保持出生时的单帧并淡出。GIF 和视频按连续移动的时间线选择新落点的帧，旧落点不再各自播放动画。所有图片中心对齐鼠标坐标并始终穿透。`follow`（默认 0）开启速度跟随后，每张图片只在出现时继承鼠标方向和部分速度，之后按指数阻力独立滑行、逐渐减速并淡出。后续鼠标移动、转弯或离开预览区域不会牵引旧图片。透明帧和缩放图像预先缓存；落点对象和合成图层循环复用，每帧仅向桌面合成器提交一次，移动时不反复创建窗口和位图。帧图为最多 10 列的 PNG 图集，`delays` 是每帧毫秒数。

内置「惊鸿一瞥」（特写）、「捧腹大笑」（动图）、「奶蛋」（圆鸟）三份素材来自本次提供的图片和 GIF；两张静态图片用 ImageGen 去除背景，GIF 保留原有透明帧。原始附件不打包。未改变素材权利归属。

静态素材使用内置 ImageGen 编辑模式，随后由同一导入接口缩小为透明 PNG 图集：

- `prototype/trails/bird-close.png`，最终提示词：Remove only the plain white and gray background from this exact yellow bird close-up. Preserve the original bird, expression, pose, face, eye, feathers and framing, do not redesign. No background, no shadow. Clean true transparent alpha edges.
- `prototype/trails/bird-round.png`，最终提示词：Remove background and floor shadow. Keep this same round yellow bird and face unchanged. Clean transparent cutout without the brown fringe. No additions.
