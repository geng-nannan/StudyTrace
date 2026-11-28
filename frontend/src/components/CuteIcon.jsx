/* Hallmark · genre: playful · theme: Hum · icon-system: StudyTrace
 * pre-emit critique: P5 H4 E5 S5 R4 V4
 */
import {
  Archive, BarChart3, Bell, BookOpen, Bot, Brain, CalendarDays, Camera, Check,
  CheckCircle2, ClipboardList, Clock, Cloud, CloudUpload, Download, Eye, EyeOff,
  FileText, FolderOpen, GraduationCap, HelpCircle, Image, Keyboard, Lightbulb,
  Link2, Map, Monitor, Moon, Network, NotebookPen, PackageOpen, PenLine, Plug,
  Plus, RefreshCw, Search, Settings2, Sparkles, Sun, Target, Trash2, Trophy,
  Upload, WandSparkles, XCircle, Zap, Circle, Compass, Layers, Scale, Wrench,
} from 'lucide-react'

const ICONS = {
  analytics: BarChart3, archive: Archive, bell: Bell, book: BookOpen,
  brain: Brain, calendar: CalendarDays, camera: Camera, check: Check,
  checkCircle: CheckCircle2, clipboard: ClipboardList, clock: Clock,
  cloud: Cloud, download: Download, eye: Eye, eyeOff: EyeOff, file: FileText,
  folder: FolderOpen, graduation: GraduationCap, help: HelpCircle, image: Image,
  insight: Lightbulb, keyboard: Keyboard, link: Link2, map: Map, monitor: Monitor,
  moon: Moon, network: Network, note: NotebookPen, package: PackageOpen,
  pen: PenLine, plug: Plug, plus: Plus, refresh: RefreshCw, robot: Bot, search: Search,
  settings: Settings2, sparkle: Sparkles, sun: Sun, target: Target,
  trash: Trash2, trophy: Trophy, upload: Upload, uploadCloud: CloudUpload,
  wand: WandSparkles, warning: XCircle, zap: Zap,
  circle: Circle, compass: Compass, layers: Layers, scale: Scale, wrench: Wrench,
}

export default function CuteIcon({ name, size = 18, className = '', decorative = true, ...props }) {
  const Icon = ICONS[name] || HelpCircle
  return <Icon aria-hidden={decorative ? true : undefined} focusable="false" size={size} strokeWidth={2.25} className={`cute-icon shrink-0 ${className}`} {...props} />
}
