# ReelShelf for Mac

**Find the take you remember.** Browse footage across folders and external drives, jump to a frame, and bring a shortlist into your edit. ReelShelf indexes clips where they live. Your footage stays on your Mac or attached storage.

[**Download for Apple silicon**](https://github.com/zetagao/ReelShelf/releases/download/v3.2.1/ReelShelf-3.2.1-arm64.zip) · [Release notes and checksums](https://github.com/zetagao/ReelShelf/releases/tag/v3.2.1) · [简体中文](README.zh-CN.md)

[![Watch the 36-second ReelShelf film](media/reelshelf.jpg)](https://github.com/zetagao/ReelShelf/releases/download/v3.2.0/ReelShelf-3.2.0.mp4)

[Watch the 36-second walkthrough](https://github.com/zetagao/ReelShelf/releases/download/v3.2.0/ReelShelf-3.2.0.mp4) · 1080p MP4 · English and Chinese captions

## Start with the shot

You remember a mountain at sunset, but the camera named the file `A004_0281.mov`. Select the shoot folder in **Settings → Visual Search** and let your Mac index keyframes. Try “mountain” or a word from a sign in the frame. Hover over a thumbnail to preview the clip, then move across it to scrub.

For a more precise search, combine filenames, tags and codecs with filters for frame rate, orientation, resolution, duration and rating. Save a search as a smart folder. Reconnect a drive to pick up where you left off.

![Library with folders, ratings and technical metadata](media/library.jpg)

## Go straight to the moment

Open a filmstrip of 4, 8 or 12 frames. Pick a frame to start playback there, or set it as the poster. Use **J K L** to change playback direction and speed, **← →** to step through frames, and **G** to jump to a timecode. Turn on the waveform to see where the sound comes in.

![Filmstrip and poster controls](media/filmstrip.jpg)

## Keep the selects together

Group versions, choose a primary take and save an ordered playlist. Search it in full screen with **⌘F**. Save matching clips separately or keep the entire sequence. Right-click a clip to reveal the original in Finder. Drag a thumbnail to an editor that accepts file drops.

![ReelShelf player with playlist, waveform and inspector](media/player.jpg)

## Know what is on disk

Compare complete file hashes for identical copies. Use visual matching for alternate encodes and edits. Similarity uses duration and four frames, so check audio and cuts before deleting anything. Storage shows which folders and clips take up space. Scanning and grouping leave originals in place. **Rename, Move and Move to Trash affect the files on disk.**

## Install

1. Download the ZIP for **Apple silicon, macOS 13 or later**. Compare the output of `shasum -a 256 ReelShelf-3.2.1-arm64.zip` with the [published checksum](https://github.com/zetagao/ReelShelf/releases/download/v3.2.1/ReelShelf-3.2.1-arm64.zip.sha256).
2. Unzip and drag ReelShelf to Applications. The build is ad-hoc signed and has not been notarized by Apple. macOS may block first launch. Verify the source before opening. You can also build locally.
3. Drop a folder into the library. For an attached drive, use **External Drives → Scan**. For language, press **⌘,** and choose **English** or **简体中文** in the sidebar. You can also use **ReelShelf → Language / 语言**.

Upgrading from an earlier version? Quit it and back up your index first. [Quick start and file safety](QuickStart.en.txt) · [使用说明](QuickStart.txt)

### Local processing

No account is required. ReelShelf stores its index, thumbnails, optional proxies and analysis results on this Mac. Optional visual analysis uses Apple Vision and samples up to four frames, including up to two for text recognition. It can miss brief events. Playback support depends on the codec and macOS. Frame stepping may be approximate for variable-frame-rate footage.

### Build and test

Use macOS with the Xcode Command Line Tools, Node.js 24 or later and npm. The packaging step compiles the Swift helper and produces a locally signed build in `dist/`.

```sh
npm ci
npm run mac -- arm64
npm test
npm start
```

For desktop tests, install FFmpeg with libx264 and use a graphical Mac session. `npm run locale` exercises live language switching. `npm run ux`, `npm run journey`, `npm run v3` and `npm run smoke:mac` cover the library, playback, native integrations and simulated removable drives. These tests use separate temporary profiles and generated footage.

### Copyright

© 2026 zetagao. All rights reserved. Source published for inspection. See [copyright and third-party notices](COPYRIGHT.txt).
