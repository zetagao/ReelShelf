const fs = require('fs'),
  lucide = require('lucide')
const names =
  'ArrowLeftRight PanelsTopLeft Library Clapperboard Copy HardDrive Search Plus Settings Settings2 Keyboard CircleHelp ChevronDown ChevronRight ChevronLeft ChevronsLeft ChevronsRight PanelLeft PanelRight LayoutGrid List ListFilter ArrowDownWideNarrow ArrowUpWideNarrow RotateCw RefreshCw Check CheckCheck Folder FolderOpen FolderPlus FolderTree FolderInput FolderMinus Film FileVideo FileWarning Monitor Laptop Video Clock Clock3 History Heart Star Bookmark Play Pause SkipBack SkipForward StepBack StepForward Rewind FastForward Volume2 VolumeX Repeat Repeat1 Maximize Minimize Expand Shrink PictureInPicture2 Crosshair Gauge SlidersHorizontal Ellipsis EllipsisVertical X CircleX CheckSquare Square SquareCheck Columns2 Rows3 Minus Trash2 Pencil Tag Tags Eye EyeOff AlertCircle CircleAlert TriangleAlert Link Link2 Unlink ExternalLink MousePointer2 ScanLine Focus Calendar CloudOff Info CircleCheck CircleCheckBig LoaderCircle Database Folders Layers PanelTop ZoomIn ZoomOut ArrowUpRight ArrowLeft ArrowRight GripVertical ChartPie ChartNoAxesColumn AudioLines Captions Scissors ScanSearch Wand2 FolderSearch Files FolderHeart ListVideo Projector RectangleHorizontal Diamond Dot Aperture MonitorPlay ArrowDown ArrowUp Disc3 MousePointerClick FolderSync SquareDashed PlaySquare Save Filter CirclePlay Command CornerDownLeft ArrowDownToLine ListChecks Shuffle SortAsc CheckCircle PanelLeftClose PanelRightClose Move Scan Usb Maximize2 Minimize2'.split(
    ' '
  )
let icons = {}
for (const n of names) {
  if (!lucide[n]) throw Error(n)
  icons[n] = lucide[n]
    .map(
      ([tag, attrs]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(attrs)
          .map(([k, v]) => k + '="' + v + '"')
          .join(' ') +
        '/>'
    )
    .join('')
}
fs.writeFileSync('app/icons.js', 'const icons=' + JSON.stringify(icons) + '\n')
fs.copyFileSync('node_modules/lucide/LICENSE', 'app/Lucide-LICENSE.txt')
