import {
  IconAdjustmentsHorizontal, IconArrowBackUp, IconArrowForwardUp, IconArrowLeft, IconArrowsHorizontal, IconArrowsJoin, IconArrowsMove, IconArrowsSplit,
  IconArrowUpRight, IconBandage, IconBrush, IconCheck, IconChecks, IconChevronDown, IconChevronLeft, IconChevronRight, IconCopy, IconCrop, IconDots, IconDownload, IconEraser,
  IconEyeOff, IconFileZip, IconFlipHorizontal, IconFlipVertical, IconFocus2, IconFolderOpen, IconFolderPlus, IconFolders, IconFolderSymlink, IconDeviceDesktop, IconGauge, IconHighlight,
  IconLasso, IconLayoutGrid, IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconLine, IconMenu2, IconMinus, IconMoon, IconOval, IconPaint, IconPalette, IconPencil, IconPhoto, IconPhotoPlus, IconPlus, IconPointer, IconRefresh, IconRestore,
  IconRotate, IconRotateClockwise, IconRuler2, IconScissors, IconSettings, IconSparkles, IconSquare, IconSticker, IconSun, IconTextPlus, IconTextSize, IconTrash,
  IconVector, IconWand, IconX, IconZoomScan,
} from '@tabler/icons-vue'
import { h, type Component, type FunctionalComponent } from 'vue'

// Every icon of the page, by what it stands for: the same thing looks the same everywhere. There is always a
// word next to it, or an aria-label on its button, so screen readers skip it. How large and thick is in assets/css/main.css.
// modules/icons.ts makes them components.

const icon = (from: Component): FunctionalComponent => () => h(from, { 'aria-hidden': 'true' })

export const BackIcon = icon(IconArrowLeft)
export const PreviousIcon = icon(IconChevronLeft)
export const NextIcon = icon(IconChevronRight)
export const DownIcon = icon(IconChevronDown)
export const MoreIcon = icon(IconDots)
export const CloseIcon = icon(IconX)
export const DoneIcon = icon(IconCheck)
export const AllIcon = icon(IconChecks)
export const AddIcon = icon(IconPlus)
export const LessIcon = icon(IconMinus)
export const DownloadIcon = icon(IconDownload)
export const CopyIcon = icon(IconCopy)
export const MoveToIcon = icon(IconFolderSymlink)
export const RemoveIcon = icon(IconTrash)
export const AgainIcon = icon(IconRefresh)
export const UndoIcon = icon(IconArrowBackUp)
export const RedoIcon = icon(IconArrowForwardUp)
export const RestoreIcon = icon(IconRestore)

export const StickerIcon = icon(IconSticker)
export const PhotoIcon = icon(IconPhoto)
export const SheetIcon = icon(IconLayoutGrid)
export const DropIcon = icon(IconPhotoPlus)
export const NewProjectIcon = icon(IconFolderPlus)
export const BackupIcon = icon(IconFileZip)
export const OpenIcon = icon(IconFolderOpen)
export const CutLineIcon = icon(IconVector)
export const ProjectsIcon = icon(IconFolders)
export const MenuIcon = icon(IconMenu2)
export const FoldIcon = icon(IconLayoutSidebarLeftCollapse)
export const UnfoldIcon = icon(IconLayoutSidebarLeftExpand)
export const AppIcon = icon(IconSettings)
export const ColoursIcon = icon(IconPalette)
export const SunIcon = icon(IconSun)
export const MoonIcon = icon(IconMoon)
export const DeviceIcon = icon(IconDeviceDesktop)
export const SettingsIcon = icon(IconAdjustmentsHorizontal)
export const SpeedIcon = icon(IconGauge)

export const SizeIcon = icon(IconRuler2)
export const CropIcon = icon(IconCrop)
export const LightIcon = icon(IconSun)
export const TextIcon = icon(IconTextSize)
export const TouchIcon = icon(IconBandage)
export const CutoutIcon = icon(IconEraser)
export const SplitIcon = icon(IconScissors)

export const HandIcon = icon(IconArrowsMove)
export const GripIcon = icon(IconArrowsHorizontal)
export const TurnLeftIcon = icon(IconRotate)
export const TurnRightIcon = icon(IconRotateClockwise)
export const MirrorIcon = icon(IconFlipHorizontal)
export const UpsideDownIcon = icon(IconFlipVertical)
export const AutoIcon = icon(IconSparkles)

export const SmartIcon = icon(IconWand)
export const BrushIcon = icon(IconBrush)
export const EraseIcon = icon(IconEraser)
export const AroundIcon = icon(IconLasso)
export const FindIcon = icon(IconFocus2)
export const LikeIcon = icon(IconZoomScan)
export const FillIcon = icon(IconPaint)
export const JoinIcon = icon(IconArrowsJoin)
export const ApartIcon = icon(IconArrowsSplit)

export const AddTextIcon = icon(IconTextPlus)
export const SelectIcon = icon(IconPointer)
export const PenIcon = icon(IconPencil)
export const MarkerIcon = icon(IconHighlight)
export const ArrowIcon = icon(IconArrowUpRight)
export const LineIcon = icon(IconLine)
export const BoxIcon = icon(IconSquare)
export const OvalIcon = icon(IconOval)
export const HideIcon = icon(IconEyeOff)

export const VIEW_ICONS = { sticker: StickerIcon, photo: PhotoIcon }
