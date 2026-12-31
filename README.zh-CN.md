# ReelShelf · Mac 本地视频素材库

**记得镜头，不记得文件名？** ReelShelf 把散落在 Mac、U 盘和移动硬盘里的视频放进同一个搜索框。找到那条素材，定位到需要的一帧，再把入选镜头拖进剪辑软件。原片留在原来的目录里。

[**下载 Apple 芯片版**](https://github.com/zetagao/ReelShelf/releases/download/v3.2.0/ReelShelf-3.2.0-arm64.zip) · [版本说明和校验文件](https://github.com/zetagao/ReelShelf/releases/tag/v3.2.0) · [English](README.md)

[![观看 36 秒 ReelShelf 实机宣传片](media/reelshelf.jpg)](https://github.com/zetagao/ReelShelf/releases/download/v3.2.0/ReelShelf-3.2.0.mp4)

[观看 36 秒实机演示](https://github.com/zetagao/ReelShelf/releases/download/v3.2.0/ReelShelf-3.2.0.mp4) · 1080p MP4 · 中英双语字幕

## 从记得的画面开始找

你记得那条日落下的山脊，摄影机却把它命名为 `A004_0281.mov`。在「设置 → 本地画面搜索」选择拍摄目录，分析完成后，试着搜“山脉”“日落”，也可以搜索画面中出现过的文字。鼠标停在缩略图上即可静音预览，左右移动快速浏览。

如果记得拍摄参数，可以组合筛选分辨率、帧率、画幅、时长和星级。把常用条件保存成智能文件夹，下次加入素材时结果自动更新。

![素材库、文件夹、评分与视频参数](media/library-cn.jpg)

## 一眼看完一条素材的关键画面

打开胶片条，选 4、8 或 12 帧。点击画面从这里播放，或将这一帧设为封面。用 **J K L** 倒放、暂停和快放，用 **← →** 逐帧查看，用 **G** 跳转时间码。打开音频波形，可以看见声音从哪里开始。

![胶片条与封面选择](media/filmstrip.jpg)

## 把入选镜头交给剪辑

同一条素材的不同调色、修订稿可以堆叠成版本组，并指定主版本。按剪辑顺序排好播放列表，全屏时按 **⌘F** 筛选，单独保存匹配项，或保留整个队列。右键单条视频可在 Finder 中显示原文件。拖动缩略图可将文件交给支持拖放的剪辑软件。

![带播放列表、波形和检查器的播放室](media/player-cn.jpg)

## 整理磁盘前，先核对副本

完全相同的文件按完整内容摘要分组。相似视频按时长和四帧画面比较，声音和剪辑差异仍需人工核实。存储分析按目录和视频展示容量。扫描和分组只建立索引，**重命名、移动和移到废纸篓会实际修改磁盘文件**。

## 安装与语言切换

1. 本次发布支持 **Apple 芯片、macOS 13 或更高版本**。下载 ZIP 后，可用 `shasum -a 256 ReelShelf-3.2.0-arm64.zip` 与[发布校验值](https://github.com/zetagao/ReelShelf/releases/download/v3.2.0/ReelShelf-3.2.0-arm64.zip.sha256)比对。
2. 解压并拖入「应用程序」。当前构建使用临时签名，未经 Apple 公证，首次打开可能被系统拦截。请先核对来源，也可以使用源码在本机构建。升级前请退出旧版并备份资料库索引。
3. 拖入文件夹，或在「USB 与外接盘」点击扫描。按 **⌘,** 在设置侧栏底部切换「简体中文」与「English」，也可从 **ReelShelf → Language / 语言** 进入。

无需注册账号。索引、缩略图和可选的播放代理均保存在本机。画面分析由用户选择目录后启动，每条视频最多抽取四帧，其中最多两帧用于文字识别，可能漏掉短暂出现的画面。播放兼容性取决于编码和系统，可变帧率素材的逐帧定位可能存在误差。

[完整使用说明](QuickStart.txt) · [从源码构建和测试](README.md#build-and-test) · [版权及第三方许可](COPYRIGHT.txt)

© 2026 zetagao。源码公开供查阅，作者保留所有权利。
